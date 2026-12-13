import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import {
  type AgentInfo,
  AhpClient,
  type AhpConnectOptions,
  AhpConnectionError,
  type AhpEndpoint,
  type LocalAgentHost,
  type SessionSummary,
  newSessionResource,
  parseRootAgentsChanged,
  toAhpEndpoint,
} from '../ahp';
import {
  AHP_SETTINGS,
  type AhpSettingProblem,
  type SettingGetter,
  manualEndpointUrl,
  readAhpSettings,
} from '../config';
import type { ConversationController } from '../conversation';

// The secret-storage key of the `manual` mode connection token. Released versions keep it.
export const CONNECTION_TOKEN_SECRET_KEY = 'agentIntercom.ahp.connectionToken';

// True while connected to an agent host.
export const CONNECTED_CONTEXT_KEY = 'agentIntercom.connected';

// Sessions are created with this config so that the agent works in the folder itself. In a Git
// repository the Claude agent otherwise creates a worktree beside the folder.
const SESSION_CONFIG = { isolation: 'folder' } as const;

export interface ConnectionUi {
  showError(message: string): void;
  showInfo<T extends string>(message: string, ...actions: T[]): PromiseLike<T | undefined>;
  pick<T extends vscode.QuickPickItem>(
    items: readonly T[],
    options: { readonly title: string; readonly placeHolder?: string },
  ): PromiseLike<T | undefined>;
  input(options: vscode.InputBoxOptions): PromiseLike<string | undefined>;
}

export interface ConnectionLog {
  info(message: string): void;
  error(message: string): void;
}

export interface TokenStore {
  get(): PromiseLike<string | undefined>;
  store(token: string): PromiseLike<void>;
  delete(): PromiseLike<void>;
}

export interface ConnectionManagerOptions {
  readonly controller: ConversationController;
  readonly ui: ConnectionUi;
  readonly log: ConnectionLog;
  readonly tokens: TokenStore;
  readonly getSetting: SettingGetter;
  readonly discoverLocalHosts: () => Promise<readonly LocalAgentHost[]>;
  readonly setContext?: (key: string, value: unknown) => void;
  readonly connect?: (options: AhpConnectOptions) => Promise<AhpClient>;
  readonly clientInfo?: { readonly name: string; readonly version?: string };
}

export interface AttachedChannel {
  readonly resource: string;
  readonly provider: string;
  readonly defaultChat?: string;
}

interface Connection {
  readonly client: AhpClient;
  agents: readonly AgentInfo[];
}

interface ConnectTarget {
  readonly endpoint: AhpEndpoint;
  readonly connectionToken?: string;
}

function redact(text: string, token: string | undefined): string {
  return token ? text.split(token).join('***') : text;
}

function settingProblemMessage(problem: AhpSettingProblem): string {
  switch (problem.kind) {
    case 'invalidValue':
      return vscode.l10n.t(
        'The setting {0} has an invalid value. The default value is used instead.',
        problem.setting,
      );
    case 'invalidUrl':
      return vscode.l10n.t('The setting {0} is not a valid URL.', problem.setting);
    case 'unsupportedScheme':
      return vscode.l10n.t('The setting {0} must start with ws:// or wss://.', problem.setting);
    case 'urlContainsPort':
      return vscode.l10n.t(
        'The setting {0} contains a port. Set the port in {1} instead.',
        problem.setting,
        AHP_SETTINGS.port,
      );
    case 'urlContainsToken':
      return vscode.l10n.t(
        'The setting {0} contains a connection token. Set the token with Set Connection Token instead.',
        problem.setting,
      );
    case 'invalidPort':
      return vscode.l10n.t('The setting {0} must be an integer from 1 to 65535.', problem.setting);
  }
}

function describeEndpoint(host: LocalAgentHost): string {
  if (host.endpoint.type !== 'tcp') {
    return host.endpoint.path;
  }
  const { host: name, port } = host.endpoint;
  return name.includes(':') ? `[${name}]:${port}` : `${name}:${port}`;
}

// Shows a `file:` URI as a path and any other URI as it is.
function displayDirectory(uri: string): string {
  try {
    const parsed = vscode.Uri.parse(uri, true);
    return parsed.scheme === 'file' ? parsed.fsPath : uri;
  } catch {
    return uri;
  }
}

const URI_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

// Reads the working directories entered as paths or URIs separated by semicolons. Returns
// undefined when an entry is neither an absolute path nor a URI.
export function parseWorkingDirectories(value: string): string[] | undefined {
  const entries = value
    .split(';')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const uris: string[] = [];
  for (const entry of entries) {
    if (URI_PATTERN.test(entry)) {
      try {
        uris.push(vscode.Uri.parse(entry, true).toString());
      } catch {
        return undefined;
      }
    } else if (path.posix.isAbsolute(entry) || path.win32.isAbsolute(entry)) {
      uris.push(vscode.Uri.file(entry).toString());
    } else {
      return undefined;
    }
  }
  return uris.length > 0 ? uris : undefined;
}

// Connects to an agent host and creates, resumes, and leaves channels. Operations run one at a
// time in the order they were requested.
export class ConnectionManager {
  private connection: Connection | undefined;
  private attached: AttachedChannel | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  constructor(private readonly options: ConnectionManagerOptions) {}

  get isConnected(): boolean {
    return this.connection !== undefined;
  }

  get channel(): AttachedChannel | undefined {
    return this.attached;
  }

  connect(): Promise<void> {
    return this.run(async () => {
      if (this.connection) {
        void this.options.ui.showInfo(vscode.l10n.t('Already connected to the agent host.'));
        return;
      }
      await this.openConnection();
    });
  }

  createChannel(): Promise<void> {
    return this.run(() => this.createChannelNow());
  }

  resumeChannel(): Promise<void> {
    return this.run(() => this.resumeChannelNow());
  }

  // Closes the connection and leaves the ready state, turning voice off, without an error.
  disconnect(): Promise<void> {
    return this.run(async () => {
      const connection = this.connection;
      if (!connection) {
        return;
      }
      this.clearConnection();
      connection.client.close();
      this.options.controller.disconnect();
      this.options.log.info('Disconnected from the agent host.');
    });
  }

  // Connects in the selected connection mode, completes the handshake, subscribes to the root as
  // Connect does, and closes the connection without creating a channel. An open connection is left
  // as it is.
  testConnection(): Promise<void> {
    return this.run(async () => {
      const target = await this.resolveTarget();
      if (!target || this.disposed) {
        return;
      }
      let client: AhpClient | undefined;
      try {
        client = await this.openClient(target);
        if (this.disposed) {
          client.close();
          return;
        }
        await client.subscribeRoot();
      } catch (error) {
        client?.close();
        if (this.disposed) {
          return;
        }
        const failure = describeConnectionFailure(error, target.connectionToken);
        this.options.log.error(`The AHP connection test failed: ${failure.log}`);
        this.options.ui.showError(
          vscode.l10n.t('The AHP connection test failed: {0}', failure.reason),
        );
        return;
      }
      client.close();
      if (this.disposed) {
        return;
      }
      this.options.log.info('The AHP connection test passed.');
      void this.options.ui.showInfo(
        vscode.l10n.t('The AHP connection test passed. The agent host is reachable.'),
      );
    });
  }

  async setConnectionToken(): Promise<void> {
    const token = await this.options.ui.input({
      title: vscode.l10n.t('Set Connection Token'),
      prompt: vscode.l10n.t(
        'Enter the connection token of the agent host for the manual connection mode.',
      ),
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) =>
        value.trim() === '' ? vscode.l10n.t('Enter a connection token.') : undefined,
    });
    if (token === undefined || token.trim() === '') {
      return;
    }
    try {
      await this.options.tokens.store(token.trim());
    } catch (error) {
      this.reportTokenFailure(
        vscode.l10n.t('Could not save the connection token: {0}', (error as Error).message),
      );
      return;
    }
    void this.options.ui.showInfo(vscode.l10n.t('The connection token was saved.'));
  }

  async clearConnectionToken(): Promise<void> {
    try {
      await this.options.tokens.delete();
    } catch (error) {
      this.reportTokenFailure(
        vscode.l10n.t('Could not clear the connection token: {0}', (error as Error).message),
      );
      return;
    }
    void this.options.ui.showInfo(vscode.l10n.t('The connection token was cleared.'));
  }

  private reportTokenFailure(message: string): void {
    this.options.log.error(message);
    this.options.ui.showError(message);
  }

  dispose(): void {
    this.disposed = true;
    const connection = this.connection;
    this.clearConnection();
    connection?.client.close();
  }

  private run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      this.options.log.error(`An agent host operation failed: ${message}`);
      this.options.ui.showError(vscode.l10n.t('The agent host operation failed: {0}', message));
    });
    return result.catch(() => undefined as T);
  }

  private async createChannelNow(): Promise<void> {
    if (this.refuseWhileAttached()) {
      return;
    }
    const connection = this.connection ?? (await this.openConnection());
    if (!connection) {
      return;
    }
    if (connection.agents.length === 0) {
      this.options.ui.showError(vscode.l10n.t('No agent is available on the agent host.'));
      return;
    }
    const agent = await this.options.ui.pick(
      connection.agents.map((info) => ({
        label: info.displayName,
        description: info.provider,
        ...(info.description && { detail: info.description }),
        info,
      })),
      { title: vscode.l10n.t('Create Channel'), placeHolder: vscode.l10n.t('Select an agent') },
    );
    if (!agent || !this.isCurrent(connection)) {
      return;
    }
    const workingDirectories = await this.askWorkingDirectories(
      connection.client.initializeResult.defaultDirectory,
    );
    if (!workingDirectories || !this.isCurrent(connection)) {
      return;
    }
    const resource = newSessionResource(randomUUID());
    let defaultChat: string | undefined;
    try {
      await connection.client.createSession({
        channel: resource,
        provider: agent.info.provider,
        workingDirectories,
        config: SESSION_CONFIG,
      });
    } catch (error) {
      this.reportRequestFailure(
        connection,
        vscode.l10n.t('Could not create the channel: {0}', (error as Error).message),
      );
      return;
    }
    // The channel stays on the agent host, so the user can resume it.
    try {
      ({ defaultChat } = await connection.client.subscribeSession(resource));
    } catch (error) {
      this.reportRequestFailure(
        connection,
        vscode.l10n.t(
          'The channel was created but could not be opened: {0}. Run Resume Channel to open it.',
          (error as Error).message,
        ),
      );
      return;
    }
    this.attach(connection, {
      resource,
      provider: agent.info.provider,
      ...(defaultChat && { defaultChat }),
    });
  }

  private async resumeChannelNow(): Promise<void> {
    if (this.refuseWhileAttached()) {
      return;
    }
    const connection = this.connection ?? (await this.openConnection());
    if (!connection) {
      return;
    }
    let sessions: SessionSummary[];
    try {
      sessions = await connection.client.listSessions();
    } catch (error) {
      this.reportRequestFailure(
        connection,
        vscode.l10n.t('Could not list the channels: {0}', (error as Error).message),
      );
      return;
    }
    if (!this.isCurrent(connection)) {
      return;
    }
    if (sessions.length === 0) {
      // The notification stays open until the user closes it, so other commands do not wait for
      // it. Its button queues Create Channel as a new operation.
      const create = vscode.l10n.t('Create Channel');
      void this.options.ui
        .showInfo(vscode.l10n.t('There is no channel to resume.'), create)
        .then((action) => {
          if (action === create) {
            void this.createChannel();
          }
        });
      return;
    }
    const agentNames = new Map(
      connection.agents.map((agent) => [agent.provider, agent.displayName]),
    );
    const picked = await this.options.ui.pick(
      sessions.map((session) => {
        const modified = session.modifiedAt ? new Date(session.modifiedAt) : undefined;
        const details = [
          ...(modified && !Number.isNaN(modified.getTime()) ? [modified.toLocaleString()] : []),
          ...(session.workingDirectories ?? []).map(displayDirectory),
        ];
        return {
          label: session.title || session.resource,
          description: agentNames.get(session.provider) ?? session.provider,
          ...(details.length > 0 && { detail: details.join(' · ') }),
          session,
        };
      }),
      { title: vscode.l10n.t('Resume Channel'), placeHolder: vscode.l10n.t('Select a channel') },
    );
    if (!picked || !this.isCurrent(connection)) {
      return;
    }
    let defaultChat: string | undefined;
    let provider: string;
    try {
      ({ defaultChat, provider } = await connection.client.subscribeSession(
        picked.session.resource,
      ));
    } catch (error) {
      this.reportRequestFailure(
        connection,
        vscode.l10n.t('Could not resume the channel: {0}', (error as Error).message),
      );
      return;
    }
    this.attach(connection, {
      resource: picked.session.resource,
      provider,
      ...(defaultChat && { defaultChat }),
    });
  }

  private refuseWhileAttached(): boolean {
    if (this.attached) {
      this.options.ui.showError(
        vscode.l10n.t('A channel is already attached. Disconnect before using another channel.'),
      );
      return true;
    }
    return false;
  }

  private async askWorkingDirectories(
    defaultDirectory: string | undefined,
  ): Promise<string[] | undefined> {
    const defaultValue = defaultDirectory ? displayDirectory(defaultDirectory) : '';
    const value = await this.options.ui.input({
      title: vscode.l10n.t('Create Channel'),
      prompt: vscode.l10n.t(
        'Working directories of the agent, as absolute paths or URIs separated by semicolons (;).',
      ),
      value: defaultValue,
      ignoreFocusOut: true,
      // The default directory is used as it is, even when it does not read as input.
      validateInput: (input) =>
        (defaultDirectory && input.trim() === defaultValue) || parseWorkingDirectories(input)
          ? undefined
          : vscode.l10n.t('Enter one or more absolute paths or URIs separated by semicolons (;).'),
    });
    if (value === undefined) {
      return undefined;
    }
    if (defaultDirectory && value.trim() === defaultValue) {
      return [defaultDirectory];
    }
    return parseWorkingDirectories(value);
  }

  private attach(connection: Connection, channel: AttachedChannel): void {
    if (!this.isCurrent(connection) || !this.options.controller.channelAttached()) {
      return;
    }
    this.attached = channel;
    this.options.log.info(`Attached to channel ${channel.resource}.`);
    void this.options.ui.showInfo(vscode.l10n.t('The channel is ready.'));
  }

  // Shows a request failure unless the connection closed meanwhile, which shows its own error.
  private reportRequestFailure(connection: Connection, message: string): void {
    if (!this.isCurrent(connection)) {
      return;
    }
    this.options.log.error(message);
    this.options.ui.showError(message);
  }

  private isCurrent(connection: Connection): boolean {
    return this.connection === connection;
  }

  private async openConnection(): Promise<Connection | undefined> {
    const target = await this.resolveTarget();
    if (!target || this.disposed) {
      return undefined;
    }
    let client: AhpClient;
    try {
      client = await this.openClient(target);
    } catch (error) {
      this.reportConnectionFailure(error, target.connectionToken);
      return undefined;
    }
    if (this.disposed) {
      client.close();
      return undefined;
    }
    // Listens before subscribing: an action that comes with the snapshot is delivered before
    // `subscribeRoot` returns. The root sends no action before the subscription, so every action
    // received is newer than the snapshot.
    let changedAgents: readonly AgentInfo[] | undefined;
    const early = client.onNotification(({ method, params }) => {
      changedAgents = parseRootAgentsChanged(method, params) ?? changedAgents;
    });
    let agents: readonly AgentInfo[];
    try {
      ({ agents } = await client.subscribeRoot());
    } catch (error) {
      client.close();
      this.reportConnectionFailure(error, target.connectionToken);
      return undefined;
    }
    early.dispose();
    if (this.disposed) {
      client.close();
      return undefined;
    }
    const connection: Connection = { client, agents: changedAgents ?? agents };
    this.connection = connection;
    client.onNotification(({ method, params }) => {
      const changed = parseRootAgentsChanged(method, params);
      if (changed) {
        connection.agents = changed;
      }
    });
    client.onClose((info) => {
      if (info.initiatedByClient || !this.isCurrent(connection)) {
        return;
      }
      this.clearConnection();
      this.options.controller.connectionLost();
      this.options.log.error('The connection to the agent host was lost.');
      this.options.ui.showError(
        vscode.l10n.t('The connection to the agent host was lost. Connect again to continue.'),
      );
    });
    this.options.setContext?.(CONNECTED_CONTEXT_KEY, true);
    this.options.log.info('Connected to the agent host.');
    void this.options.ui.showInfo(vscode.l10n.t('Connected to the agent host.'));
    return connection;
  }

  // Connects and completes the initialize handshake.
  private openClient(target: ConnectTarget): Promise<AhpClient> {
    const connect = this.options.connect ?? ((options) => AhpClient.connect(options));
    return connect({
      endpoint: target.endpoint,
      ...(target.connectionToken && { connectionToken: target.connectionToken }),
      ...(this.options.clientInfo && { clientInfo: this.options.clientInfo }),
    });
  }

  private clearConnection(): void {
    const wasConnected = this.connection !== undefined;
    this.connection = undefined;
    this.attached = undefined;
    if (wasConnected) {
      this.options.setContext?.(CONNECTED_CONTEXT_KEY, false);
    }
  }

  private async resolveTarget(): Promise<ConnectTarget | undefined> {
    const { settings, problems } = readAhpSettings(this.options.getSetting);
    for (const problem of problems) {
      const message = settingProblemMessage(problem);
      this.options.log.error(message);
      this.options.ui.showError(message);
    }
    if (!settings) {
      return undefined;
    }
    if (settings.mode === 'manual') {
      const connectionToken = await this.options.tokens.get();
      return {
        endpoint: { type: 'url', url: manualEndpointUrl(settings) },
        ...(connectionToken && { connectionToken }),
      };
    }
    const hosts = await this.options.discoverLocalHosts();
    if (hosts.length === 0) {
      this.options.log.error(
        `No local agent host was found. Set ${AHP_SETTINGS.connectionMode} to manual to connect to an agent host elsewhere.`,
      );
      this.options.ui.showError(
        vscode.l10n.t(
          'No local agent host was found. Set {0} to manual to connect to an agent host elsewhere.',
          AHP_SETTINGS.connectionMode,
        ),
      );
      return undefined;
    }
    let host = hosts[0]!;
    if (hosts.length > 1) {
      const picked = await this.options.ui.pick(
        hosts.map((entry) => ({
          label: `${entry.type} (PID ${entry.pid})`,
          description: describeEndpoint(entry),
          detail: entry.userDataPath,
          entry,
        })),
        {
          title: vscode.l10n.t('Connect to Agent Host'),
          placeHolder: vscode.l10n.t('Select a local agent host'),
        },
      );
      if (!picked) {
        return undefined;
      }
      host = picked.entry;
    }
    return {
      endpoint: toAhpEndpoint(host.endpoint),
      ...(host.connectionToken && { connectionToken: host.connectionToken }),
    };
  }

  private reportConnectionFailure(error: unknown, token: string | undefined): void {
    const failure = describeConnectionFailure(error, token);
    if (failure.standalone) {
      this.options.log.error(failure.log);
      this.options.ui.showError(failure.reason);
      return;
    }
    this.options.log.error(`Could not connect to the agent host: ${failure.log}`);
    this.options.ui.showError(
      vscode.l10n.t('Could not connect to the agent host: {0}', failure.reason),
    );
  }
}

interface ConnectionFailure {
  // The reason shown to the user, without the connection token.
  readonly reason: string;
  // The reason written to the log, in English and without the connection token.
  readonly log: string;
  // True when the reason reads as a message on its own.
  readonly standalone: boolean;
}

function describeConnectionFailure(error: unknown, token: string | undefined): ConnectionFailure {
  if (error instanceof AhpConnectionError && error.kind === 'tokenRejected' && !token) {
    return {
      reason: vscode.l10n.t(
        'The agent host requires a connection token. In the manual mode, set it with Set Connection Token.',
      ),
      log: 'The agent host requires a connection token, and none was sent.',
      standalone: true,
    };
  }
  if (error instanceof AhpConnectionError && error.kind === 'tokenRejected') {
    return {
      reason: vscode.l10n.t('The agent host rejected the connection token.'),
      log: 'The agent host rejected the connection token.',
      standalone: true,
    };
  }
  const reason = redact(error instanceof Error ? error.message : String(error), token);
  return { reason, log: reason, standalone: false };
}

// The UI of a VS Code window.
export const windowConnectionUi: ConnectionUi = {
  showError: (message) => void vscode.window.showErrorMessage(message),
  showInfo: (message, ...actions) => vscode.window.showInformationMessage(message, ...actions),
  pick: (items, options) =>
    vscode.window.showQuickPick(items, {
      title: options.title,
      ...(options.placeHolder && { placeHolder: options.placeHolder }),
      matchOnDescription: true,
      matchOnDetail: true,
    }),
  input: (options) => vscode.window.showInputBox(options),
};

export function secretTokenStore(secrets: vscode.SecretStorage): TokenStore {
  return {
    get: () => secrets.get(CONNECTION_TOKEN_SECRET_KEY),
    store: (token) => secrets.store(CONNECTION_TOKEN_SECRET_KEY, token),
    delete: () => secrets.delete(CONNECTION_TOKEN_SECRET_KEY),
  };
}
