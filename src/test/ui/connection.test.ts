import * as assert from 'assert';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import { AhpClient, discoverLocalAgentHosts, entryFileName } from '../../ahp';
import { AHP_SETTINGS } from '../../config';
import { type ConversationChange, ConversationController } from '../../conversation';
import {
  type ConnectionUi,
  ConnectionManager,
  CONNECTED_CONTEXT_KEY,
  type TokenStore,
  parseWorkingDirectories,
} from '../../ui';
import { FAKE_ROOT_STATE, FakeAhpServer, type FakeAhpServerOptions } from '../ahp/fakeAhpServer';

type PickAnswer = (items: readonly vscode.QuickPickItem[]) => vscode.QuickPickItem | undefined;
type InputAnswer = (options: vscode.InputBoxOptions) => string | undefined;

class FakeUi implements ConnectionUi {
  readonly errors: string[] = [];
  readonly infos: string[] = [];
  readonly pickAnswers: PickAnswer[] = [];
  readonly inputAnswers: InputAnswer[] = [];
  // A promise answers when it settles, like a notification the user closes later.
  readonly infoAnswers: (string | undefined | Promise<string | undefined>)[] = [];
  readonly picked: (readonly vscode.QuickPickItem[])[] = [];
  readonly inputs: vscode.InputBoxOptions[] = [];

  showError(message: string): void {
    this.errors.push(message);
  }

  async showInfo<T extends string>(message: string, ...actions: T[]): Promise<T | undefined> {
    this.infos.push(message);
    return actions.length > 0 ? (this.infoAnswers.shift() as T | undefined) : undefined;
  }

  async pick<T extends vscode.QuickPickItem>(items: readonly T[]): Promise<T | undefined> {
    this.picked.push(items);
    const answer = this.pickAnswers.shift();
    assert.ok(answer, 'unexpected QuickPick');
    return answer(items) as T | undefined;
  }

  async input(options: vscode.InputBoxOptions): Promise<string | undefined> {
    this.inputs.push(options);
    const answer = this.inputAnswers.shift();
    assert.ok(answer, 'unexpected input box');
    return answer(options);
  }
}

class MemoryTokens implements TokenStore {
  value: string | undefined;
  async get() {
    return this.value;
  }
  async store(token: string) {
    this.value = token;
  }
  async delete() {
    this.value = undefined;
  }
}

// Resolves once `condition` holds, polling for up to two seconds.
async function until(condition: () => boolean): Promise<void> {
  for (let elapsed = 0; !condition(); elapsed += 10) {
    assert.ok(elapsed < 2000, 'condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const LOCAL_TOKEN = 'local-secret-token';
const MANUAL_TOKEN = 'manual-secret-token';

interface Harness {
  readonly manager: ConnectionManager;
  readonly controller: ConversationController;
  readonly ui: FakeUi;
  readonly logs: string[];
  readonly tokens: MemoryTokens;
  readonly settings: Record<string, unknown>;
  readonly context: Map<string, unknown>;
  readonly changes: ConversationChange[];
}

suite('Connection manager', () => {
  let servers: FakeAhpServer[];
  let userDataPath: string;
  let managers: ConnectionManager[];

  setup(async () => {
    servers = [];
    managers = [];
    userDataPath = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-intercom-connection-'));
  });

  teardown(async () => {
    for (const manager of managers) {
      manager.dispose();
    }
    await Promise.all(servers.map((server) => server.stop()));
    await fs.rm(userDataPath, { recursive: true, force: true });
  });

  async function startServer(options: FakeAhpServerOptions = {}): Promise<FakeAhpServer> {
    const server = await FakeAhpServer.start(options);
    servers.push(server);
    return server;
  }

  async function register(
    port: number,
    instanceId: string,
    token?: string,
    host = '127.0.0.1',
  ): Promise<void> {
    const dir = path.join(userDataPath, 'agent-host', 'local-endpoint', 'entries');
    await fs.mkdir(dir, { recursive: true });
    const entry = {
      schemaVersion: 2,
      type: 'editor',
      pid: process.pid,
      instanceId,
      endpoint: { type: 'tcp', host, port },
      ...(token && { connectionToken: token }),
    };
    await fs.writeFile(
      path.join(dir, entryFileName('editor', process.pid, instanceId)),
      JSON.stringify(entry),
    );
  }

  function harness(
    settings: Record<string, unknown> = {},
    connect: typeof AhpClient.connect = (options) =>
      AhpClient.connect({ ...options, handshakeTimeoutMs: 2000 }),
  ): Harness {
    const controller = new ConversationController();
    const changes: ConversationChange[] = [];
    controller.onDidChange((change) => changes.push(change));
    const ui = new FakeUi();
    const logs: string[] = [];
    const tokens = new MemoryTokens();
    const context = new Map<string, unknown>();
    const manager = new ConnectionManager({
      controller,
      ui,
      log: { info: (message) => logs.push(message), error: (message) => logs.push(message) },
      tokens,
      getSetting: (key) => settings[key],
      discoverLocalHosts: () => discoverLocalAgentHosts([userDataPath]),
      setContext: (key, value) => context.set(key, value),
      connect,
    });
    managers.push(manager);
    return { manager, controller, ui, logs, tokens, settings, context, changes };
  }

  function manualSettings(server: FakeAhpServer): Record<string, unknown> {
    return {
      [AHP_SETTINGS.connectionMode]: 'manual',
      [AHP_SETTINGS.url]: 'ws://127.0.0.1/',
      [AHP_SETTINGS.port]: server.port,
    };
  }

  function receivedMethod(server: FakeAhpServer, method: string) {
    return server.received.filter((message) => message.method === method);
  }

  function assertNoToken(h: Harness, token: string): void {
    for (const text of [...h.ui.errors, ...h.ui.infos, ...h.logs]) {
      assert.ok(!text.includes(token), `token found in: ${text}`);
    }
  }

  // Picks the item whose label is `label`.
  const pickLabel =
    (label: string): PickAnswer =>
    (items) =>
      items.find((item) => item.label === label);
  // Keeps the value the input box offers.
  const keepValue: InputAnswer = (options) => options.value;

  suite('local mode', () => {
    test('connects to the only live entry with its token without asking', async () => {
      const server = await startServer({ token: LOCAL_TOKEN });
      await register(server.port, 'one', LOCAL_TOKEN);
      const h = harness();
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, true);
      assert.strictEqual(h.ui.picked.length, 0);
      assert.deepStrictEqual(h.ui.errors, []);
      assert.deepStrictEqual(h.ui.infos, ['Connected to the agent host.']);
      assert.strictEqual(h.context.get(CONNECTED_CONTEXT_KEY), true);
      assert.ok(server.upgradeUrls[0]?.includes(`tkn=${LOCAL_TOKEN}`));
      assert.strictEqual(receivedMethod(server, 'subscribe').length, 1);
    });

    test('asks which entry to use when several are live', async () => {
      const first = await startServer();
      const second = await startServer();
      await register(first.port, 'first');
      await register(second.port, 'second');
      const h = harness();
      h.ui.pickAnswers.push((items) =>
        items.find((item) => item.description?.endsWith(`:${second.port}`)),
      );
      await h.manager.connect();
      assert.strictEqual(h.ui.picked[0]?.length, 2);
      assert.strictEqual(h.manager.isConnected, true);
      assert.strictEqual(first.connections.length, 0);
      assert.strictEqual(second.connections.length, 1);
    });

    test('shows an IPv6 host in brackets', async () => {
      await register(8080, 'first', undefined, '::1');
      await register(8081, 'second');
      const h = harness();
      h.ui.pickAnswers.push(() => undefined);
      await h.manager.connect();
      assert.deepStrictEqual(h.ui.picked[0]?.map((item) => item.description).sort(), [
        '127.0.0.1:8081',
        '[::1]:8080',
      ]);
    });

    test('does not connect when the choice is cancelled', async () => {
      const first = await startServer();
      const second = await startServer();
      await register(first.port, 'first');
      await register(second.port, 'second');
      const h = harness();
      h.ui.pickAnswers.push(() => undefined);
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.deepStrictEqual(h.ui.errors, []);
    });

    test('reports that no local agent host was found', async () => {
      const h = harness();
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /No local agent host was found/);
      assert.ok(h.ui.errors[0]!.includes(AHP_SETTINGS.connectionMode));
      assert.deepStrictEqual(h.logs, [
        `No local agent host was found. Set ${AHP_SETTINGS.connectionMode} to manual to connect to an agent host elsewhere.`,
      ]);
    });

    test('does not report an invalid AHP port setting', async () => {
      const server = await startServer();
      await register(server.port, 'one');
      const h = harness({ [AHP_SETTINGS.connectionMode]: 'local', [AHP_SETTINGS.port]: 70000 });
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, true);
      assert.deepStrictEqual(h.ui.errors, []);
    });

    test('shows and logs no connection token when the token is rejected', async () => {
      const server = await startServer({ token: 'another-token' });
      await register(server.port, 'one', LOCAL_TOKEN);
      const h = harness();
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.deepStrictEqual(h.ui.errors, ['The agent host rejected the connection token.']);
      assertNoToken(h, LOCAL_TOKEN);
    });

    test('shows and logs no connection token when the host is unreachable', async () => {
      const server = await startServer();
      const { port } = server;
      await server.stop();
      servers = servers.filter((entry) => entry !== server);
      await register(port, 'one', LOCAL_TOKEN);
      const h = harness();
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /^Could not connect to the agent host: ./);
      assert.ok(h.logs.some((line) => line.startsWith('Could not connect to the agent host')));
      assertNoToken(h, LOCAL_TOKEN);
    });
  });

  suite('manual mode', () => {
    test('connects with the URL, the port, and the stored token', async () => {
      const server = await startServer({ token: MANUAL_TOKEN });
      const h = harness(manualSettings(server));
      h.tokens.value = MANUAL_TOKEN;
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, true);
      assert.deepStrictEqual(h.ui.errors, []);
      assert.ok(server.upgradeUrls[0]?.includes(`tkn=${MANUAL_TOKEN}`));
      assertNoToken(h, MANUAL_TOKEN);
    });

    test('connects without a token when none is stored', async () => {
      const server = await startServer();
      const h = harness(manualSettings(server));
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, true);
      assert.ok(!server.upgradeUrls[0]?.includes('tkn='));
    });

    test('refuses an invalid AHP port with an error naming the setting', async () => {
      const server = await startServer();
      const h = harness({ ...manualSettings(server), [AHP_SETTINGS.port]: 70000 });
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.deepStrictEqual(h.ui.errors, [
        `The setting ${AHP_SETTINGS.port} must be an integer from 1 to 65535.`,
      ]);
      assert.strictEqual(server.connections.length, 0);
    });

    test('refuses an unsupported URL scheme without showing the URL', async () => {
      const server = await startServer();
      const h = harness({ ...manualSettings(server), [AHP_SETTINGS.url]: 'http://host/?tkn=abc' });
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.deepStrictEqual(h.ui.errors, [
        `The setting ${AHP_SETTINGS.url} must start with ws:// or wss://.`,
      ]);
    });

    test('refuses a URL that contains a port', async () => {
      const server = await startServer();
      const h = harness({ ...manualSettings(server), [AHP_SETTINGS.url]: 'ws://host:8080/ahp' });
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      const expected = [
        `The setting ${AHP_SETTINGS.url} contains a port. Set the port in ${AHP_SETTINGS.port} instead.`,
      ];
      assert.deepStrictEqual(h.ui.errors, expected);
      assert.deepStrictEqual(h.logs, expected);
    });

    test('says a connection token is required when none was sent', async () => {
      const server = await startServer({ token: MANUAL_TOKEN });
      const h = harness(manualSettings(server));
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.deepStrictEqual(h.ui.errors, [
        'The agent host requires a connection token. In the manual mode, set it with Set Connection Token.',
      ]);
    });

    test('says the connection token was rejected', async () => {
      const server = await startServer({ token: MANUAL_TOKEN });
      const h = harness(manualSettings(server));
      h.tokens.value = 'wrong-token';
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, false);
      assert.deepStrictEqual(h.ui.errors, ['The agent host rejected the connection token.']);
      assertNoToken(h, 'wrong-token');
    });

    test('shows the reason when the server is unreachable, without entering the ready state', async () => {
      const server = await startServer();
      const settings = manualSettings(server);
      await server.stop();
      servers = [];
      const h = harness(settings);
      await h.manager.createChannel();
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.controller.isReady, false);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /^Could not connect to the agent host: \S/);
    });

    test('shows the reason when the handshake fails, without entering the ready state', async () => {
      const server = await startServer({
        handlers: {
          initialize: () => ({ error: { code: -32000, message: 'unsupported version' } }),
        },
      });
      const h = harness(manualSettings(server));
      await h.manager.createChannel();
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.controller.isReady, false);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /initialize handshake failed: unsupported version/);
    });
  });

  suite('connection test', () => {
    test('reports success in the local mode without creating a channel or staying connected', async () => {
      const server = await startServer({ token: LOCAL_TOKEN });
      await register(server.port, 'one', LOCAL_TOKEN);
      const h = harness();
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.errors, []);
      assert.deepStrictEqual(h.ui.infos, [
        'The AHP connection test passed. The agent host is reachable.',
      ]);
      assert.deepStrictEqual(h.logs, ['The AHP connection test passed.']);
      assert.strictEqual(receivedMethod(server, 'initialize').length, 1);
      assert.strictEqual(receivedMethod(server, 'createSession').length, 0);
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.controller.isReady, false);
      assert.strictEqual(h.context.has(CONNECTED_CONTEXT_KEY), false);
      await until(() => server.connections.every((socket) => socket.readyState === socket.CLOSED));
      assertNoToken(h, LOCAL_TOKEN);
    });

    test('reports success in the manual mode with the stored token', async () => {
      const server = await startServer({ token: MANUAL_TOKEN });
      const h = harness(manualSettings(server));
      h.tokens.value = MANUAL_TOKEN;
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.errors, []);
      assert.deepStrictEqual(h.ui.infos, [
        'The AHP connection test passed. The agent host is reachable.',
      ]);
      assert.ok(server.upgradeUrls[0]?.includes(`tkn=${MANUAL_TOKEN}`));
      assert.strictEqual(h.manager.isConnected, false);
      assertNoToken(h, MANUAL_TOKEN);
    });

    test('leaves an open connection and its channel as they are', async () => {
      const server = await startServer();
      const h = harness(manualSettings(server));
      h.ui.pickAnswers.push(pickLabel('First'));
      await h.manager.resumeChannel();
      assert.strictEqual(h.controller.isReady, true);
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.errors, []);
      assert.strictEqual(server.connections.length, 2);
      assert.strictEqual(h.manager.isConnected, true);
      assert.strictEqual(h.manager.channel?.resource, 'ahp-session:/1');
      assert.strictEqual(h.controller.isReady, true);
      assert.strictEqual(server.connections[0]?.readyState, server.connections[0]?.OPEN);
      await until(() => server.connections[1]?.readyState === server.connections[1]?.CLOSED);
    });

    test('reports the reason when the server is unreachable', async () => {
      const server = await startServer();
      const settings = manualSettings(server);
      await server.stop();
      servers = [];
      const h = harness(settings);
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.infos, []);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /^The AHP connection test failed: \S/);
      assert.ok(h.logs.some((line) => line.startsWith('The AHP connection test failed: ')));
      assert.strictEqual(h.manager.isConnected, false);
    });

    test('reports the reason when the handshake fails', async () => {
      const server = await startServer({
        handlers: {
          initialize: () => ({ error: { code: -32000, message: 'unsupported version' } }),
        },
      });
      const h = harness(manualSettings(server));
      await h.manager.testConnection();
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(
        h.ui.errors[0]!,
        /^The AHP connection test failed: .*initialize handshake failed: unsupported version/,
      );
    });

    test('reports the reason when the root subscription fails', async () => {
      const server = await startServer({
        handlers: { subscribe: () => ({ error: { code: -32000, message: 'root unavailable' } }) },
      });
      const h = harness(manualSettings(server));
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.infos, []);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /^The AHP connection test failed: .*root unavailable/);
      assert.ok(h.logs.some((line) => line.startsWith('The AHP connection test failed: ')));
      assert.strictEqual(h.manager.isConnected, false);
      await until(() => server.connections.every((socket) => socket.readyState === socket.CLOSED));
    });

    test('says the connection token was rejected without showing or logging it', async () => {
      const server = await startServer({ token: 'another-token' });
      await register(server.port, 'one', LOCAL_TOKEN);
      const h = harness();
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.errors, [
        'The AHP connection test failed: The agent host rejected the connection token.',
      ]);
      assertNoToken(h, LOCAL_TOKEN);
    });

    test('says a connection token is required when none was sent', async () => {
      const server = await startServer({ token: MANUAL_TOKEN });
      const h = harness(manualSettings(server));
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.errors, [
        'The AHP connection test failed: The agent host requires a connection token. In the manual mode, set it with Set Connection Token.',
      ]);
    });

    test('shows and logs no connection token when the local host is unreachable', async () => {
      const server = await startServer();
      const { port } = server;
      await server.stop();
      servers = servers.filter((entry) => entry !== server);
      await register(port, 'one', LOCAL_TOKEN);
      const h = harness();
      await h.manager.testConnection();
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /^The AHP connection test failed: ./);
      assertNoToken(h, LOCAL_TOKEN);
    });

    test('reports that no local agent host was found', async () => {
      const h = harness();
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.infos, []);
      assert.strictEqual(h.ui.errors.length, 1);
      assert.match(h.ui.errors[0]!, /No local agent host was found/);
      assert.ok(h.logs.some((line) => line.startsWith('No local agent host was found.')));
    });

    test('reports an invalid setting in the manual mode without connecting', async () => {
      const server = await startServer();
      const h = harness({ ...manualSettings(server), [AHP_SETTINGS.port]: 70000 });
      await h.manager.testConnection();
      assert.deepStrictEqual(h.ui.infos, []);
      assert.deepStrictEqual(h.ui.errors, [
        `The setting ${AHP_SETTINGS.port} must be an integer from 1 to 65535.`,
      ]);
      assert.strictEqual(server.connections.length, 0);
    });
  });

  test('closes a connection that opens after the manager was disposed', async () => {
    const server = await startServer();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let opened: AhpClient | undefined;
    const h = harness(manualSettings(server), async (options) => {
      opened = await AhpClient.connect({ ...options, handshakeTimeoutMs: 2000 });
      await gate;
      return opened;
    });
    const connecting = h.manager.connect();
    await until(() => opened !== undefined);
    h.manager.dispose();
    release();
    await connecting;
    assert.strictEqual(h.manager.isConnected, false);
    assert.strictEqual(opened?.isOpen, false);
    assert.notStrictEqual(h.context.get(CONNECTED_CONTEXT_KEY), true);
    assert.deepStrictEqual(h.ui.infos, []);
  });

  test('stops the AHP connection test without subscribing when the manager was disposed', async () => {
    const server = await startServer({
      handlers: { subscribe: () => ({ error: { code: -32000, message: 'root unavailable' } }) },
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let opened: AhpClient | undefined;
    const h = harness(manualSettings(server), async (options) => {
      opened = await AhpClient.connect({ ...options, handshakeTimeoutMs: 2000 });
      await gate;
      return opened;
    });
    const testing = h.manager.testConnection();
    await until(() => opened !== undefined);
    h.manager.dispose();
    release();
    await testing;
    assert.strictEqual(opened?.isOpen, false);
    assert.strictEqual(receivedMethod(server, 'subscribe').length, 0);
    assert.deepStrictEqual(h.ui.errors, []);
    assert.deepStrictEqual(h.ui.infos, []);
    assert.deepStrictEqual(h.logs, []);
  });

  suite('connection tokens', () => {
    test('stores the entered token and sends it on manual connections', async () => {
      const server = await startServer({ token: MANUAL_TOKEN });
      const h = harness(manualSettings(server));
      h.ui.inputAnswers.push((options) => {
        assert.strictEqual(options.password, true);
        return ` ${MANUAL_TOKEN} `;
      });
      await h.manager.setConnectionToken();
      assert.strictEqual(h.tokens.value, MANUAL_TOKEN);
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, true);
      assert.ok(server.upgradeUrls[0]?.includes(`tkn=${MANUAL_TOKEN}`));
      assertNoToken(h, MANUAL_TOKEN);
      assert.ok(!JSON.stringify(h.settings).includes(MANUAL_TOKEN));
    });

    test('keeps the stored token when entry is cancelled', async () => {
      const h = harness();
      h.tokens.value = MANUAL_TOKEN;
      h.ui.inputAnswers.push(() => undefined);
      await h.manager.setConnectionToken();
      assert.strictEqual(h.tokens.value, MANUAL_TOKEN);
    });

    test('rejects an empty token in the input box', async () => {
      const h = harness();
      h.ui.inputAnswers.push((options) => {
        assert.ok(options.validateInput?.('  '));
        assert.strictEqual(options.validateInput?.('x'), undefined);
        return undefined;
      });
      await h.manager.setConnectionToken();
      assert.strictEqual(h.tokens.value, undefined);
    });

    test('shows and logs a failure to save or clear the token', async () => {
      const h = harness();
      h.tokens.store = () => Promise.reject(new Error('no keyring'));
      h.tokens.delete = () => Promise.reject(new Error('no keyring'));
      h.ui.inputAnswers.push(() => 'token');
      await h.manager.setConnectionToken();
      await h.manager.clearConnectionToken();
      const expected = [
        'Could not save the connection token: no keyring',
        'Could not clear the connection token: no keyring',
      ];
      assert.deepStrictEqual(h.ui.errors, expected);
      assert.deepStrictEqual(h.logs, expected);
      assert.deepStrictEqual(h.ui.infos, []);
    });

    test('sends no token after it is cleared', async () => {
      const server = await startServer();
      const h = harness(manualSettings(server));
      h.tokens.value = MANUAL_TOKEN;
      await h.manager.clearConnectionToken();
      assert.strictEqual(h.tokens.value, undefined);
      await h.manager.connect();
      assert.strictEqual(h.manager.isConnected, true);
      assert.ok(!server.upgradeUrls[0]?.includes('tkn='));
    });
  });

  suite('channels', () => {
    async function connected(options: FakeAhpServerOptions = {}) {
      const server = await startServer(options);
      const h = harness(manualSettings(server));
      return { server, h };
    }

    test('creates a channel in the default directory without waiting for session/ready', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push(keepValue);
      await h.manager.createChannel();
      assert.deepStrictEqual(h.ui.errors, []);
      const [create] = receivedMethod(server, 'createSession');
      const params = create?.params as Record<string, unknown>;
      assert.match(params.channel as string, /^ahp-session:\/[0-9a-f-]{36}$/);
      assert.deepStrictEqual(
        { ...params, channel: undefined },
        {
          channel: undefined,
          provider: 'claude',
          workingDirectories: ['file:///home/user'],
          config: { isolation: 'folder' },
        },
      );
      assert.strictEqual(h.ui.inputs[0]?.value, '/home/user');
      assert.strictEqual(h.controller.isReady, true);
      assert.deepStrictEqual(h.manager.channel, {
        resource: params.channel,
        provider: 'claude',
        defaultChat: `ahp-chat:/${(params.channel as string).slice('ahp-session:/'.length)}`,
      });
      const subscribed = receivedMethod(server, 'subscribe').map(
        (message) => (message.params as { channel: string }).channel,
      );
      assert.deepStrictEqual(subscribed, ['ahp-root://', params.channel]);
    });

    test('creates a channel with exactly the custom directories', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push(() => '/work/a; /work/b ;');
      await h.manager.createChannel();
      const [create] = receivedMethod(server, 'createSession');
      assert.deepStrictEqual(
        (create?.params as { workingDirectories: string[] }).workingDirectories,
        ['file:///work/a', 'file:///work/b'],
      );
      assert.strictEqual(h.controller.isReady, true);
    });

    test('accepts a default directory that is not valid input', async () => {
      const { server, h } = await connected({
        handlers: {
          initialize: () => ({
            result: { protocolVersion: '1.2.0', defaultDirectory: 'vscode-vfs:/a;b' },
          }),
        },
      });
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push((options) => {
        assert.strictEqual(options.validateInput?.(` ${options.value ?? ''} `), undefined);
        return options.value;
      });
      await h.manager.createChannel();
      assert.deepStrictEqual(h.ui.errors, []);
      const [create] = receivedMethod(server, 'createSession');
      assert.deepStrictEqual(
        (create?.params as { workingDirectories: string[] }).workingDirectories,
        ['vscode-vfs:/a;b'],
      );
    });

    test('asks for a directory when the server reports no default directory', async () => {
      const { server, h } = await connected({
        handlers: { initialize: () => ({ result: { protocolVersion: '1.2.0' } }) },
      });
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push((options) => {
        assert.strictEqual(options.value, '');
        assert.ok(options.validateInput?.(''));
        return 'file:///srv/project';
      });
      await h.manager.createChannel();
      const [create] = receivedMethod(server, 'createSession');
      assert.deepStrictEqual(
        (create?.params as { workingDirectories: string[] }).workingDirectories,
        ['file:///srv/project'],
      );
    });

    test('tells the user when no agent is available and creates no channel', async () => {
      const { server, h } = await connected({
        handlers: {
          subscribe: (params) => ({
            result: {
              snapshot: {
                resource: (params as { channel: string }).channel,
                state: { agents: [] },
              },
            },
          }),
        },
      });
      await h.manager.createChannel();
      assert.deepStrictEqual(h.ui.errors, ['No agent is available on the agent host.']);
      assert.strictEqual(receivedMethod(server, 'createSession').length, 0);
      assert.strictEqual(h.controller.isReady, false);
    });

    test('offers the agents of the latest root/agentsChanged action', async () => {
      const { server, h } = await connected();
      await h.manager.connect();
      server.broadcast({
        jsonrpc: '2.0',
        method: 'action',
        params: {
          channel: 'ahp-root://',
          action: {
            type: 'root/agentsChanged',
            agents: [
              ...FAKE_ROOT_STATE.agents,
              { provider: 'codex', displayName: 'Codex', models: [] },
            ],
          },
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      h.ui.pickAnswers.push(pickLabel('Codex'));
      h.ui.inputAnswers.push(keepValue);
      await h.manager.createChannel();
      assert.deepStrictEqual(
        h.ui.picked[0]?.map((item) => item.label),
        ['Claude', 'Codex'],
      );
      const [create] = receivedMethod(server, 'createSession');
      assert.strictEqual((create?.params as { provider: string }).provider, 'codex');
    });

    test('keeps a root/agentsChanged action that arrives with the root snapshot', async () => {
      const { server, h } = await connected({
        afterResponse: (method, params) =>
          method === 'subscribe' && (params as { channel: string }).channel === 'ahp-root://'
            ? {
                jsonrpc: '2.0',
                method: 'action',
                params: {
                  channel: 'ahp-root://',
                  action: {
                    type: 'root/agentsChanged',
                    agents: [{ provider: 'codex', displayName: 'Codex', models: [] }],
                  },
                },
              }
            : undefined,
      });
      h.ui.pickAnswers.push(pickLabel('Codex'));
      h.ui.inputAnswers.push(keepValue);
      await h.manager.createChannel();
      assert.deepStrictEqual(
        h.ui.picked[0]?.map((item) => item.label),
        ['Codex'],
      );
      const [create] = receivedMethod(server, 'createSession');
      assert.strictEqual((create?.params as { provider: string }).provider, 'codex');
    });

    test('creates nothing when the agent choice is cancelled', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(() => undefined);
      await h.manager.createChannel();
      assert.strictEqual(receivedMethod(server, 'createSession').length, 0);
      assert.strictEqual(h.controller.isReady, false);
      assert.strictEqual(h.manager.isConnected, true);
    });

    test('shows an error and stays not ready when creation fails', async () => {
      const { h } = await connected({
        handlers: { createSession: () => ({ error: { code: -32000, message: 'no provider' } }) },
      });
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push(keepValue);
      await h.manager.createChannel();
      assert.deepStrictEqual(h.ui.errors, ['Could not create the channel: no provider']);
      assert.strictEqual(h.controller.isReady, false);
    });

    test('says the channel can be resumed when it was created but could not be opened', async () => {
      const { server, h } = await connected({
        handlers: {
          subscribe: (params) => {
            const { channel } = params as { channel: string };
            return channel === 'ahp-root://'
              ? { result: { snapshot: { resource: channel, state: FAKE_ROOT_STATE } } }
              : { error: { code: -32000, message: 'busy' } };
          },
        },
      });
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push(keepValue);
      await h.manager.createChannel();
      assert.strictEqual(receivedMethod(server, 'createSession').length, 1);
      assert.deepStrictEqual(h.ui.errors, [
        'The channel was created but could not be opened: busy. Run Resume Channel to open it.',
      ]);
      assert.strictEqual(h.controller.isReady, false);
    });

    test('resumes the channel chosen from listSessions', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(pickLabel('First'));
      await h.manager.resumeChannel();
      assert.deepStrictEqual(h.ui.errors, []);
      assert.deepStrictEqual(
        h.ui.picked[0]?.map((item) => [item.label, item.description]),
        [['First', 'Claude']],
      );
      assert.strictEqual(h.controller.isReady, true);
      assert.strictEqual(h.manager.channel?.resource, 'ahp-session:/1');
      const subscribed = receivedMethod(server, 'subscribe').map(
        (message) => (message.params as { channel: string }).channel,
      );
      assert.deepStrictEqual(subscribed, ['ahp-root://', 'ahp-session:/1']);
    });

    test('leaves out a modification time that is not a date', async () => {
      const { h } = await connected({
        handlers: {
          listSessions: () => ({
            result: {
              items: [
                {
                  resource: 'ahp-session:/1',
                  provider: 'claude',
                  title: 'First',
                  modifiedAt: 'yesterday',
                  workingDirectories: ['file:///home/user'],
                },
              ],
            },
          }),
        },
      });
      h.ui.pickAnswers.push(() => undefined);
      await h.manager.resumeChannel();
      assert.strictEqual(h.ui.picked[0]?.[0]?.detail, '/home/user');
    });

    test('offers to create a channel when there is nothing to resume', async () => {
      const { server, h } = await connected({
        handlers: { listSessions: () => ({ result: { items: [] } }) },
      });
      h.ui.infoAnswers.push('Create Channel');
      h.ui.pickAnswers.push(pickLabel('Claude'));
      h.ui.inputAnswers.push(keepValue);
      await h.manager.resumeChannel();
      assert.ok(h.ui.infos.includes('There is no channel to resume.'));
      await until(() => h.controller.isReady);
      assert.strictEqual(receivedMethod(server, 'createSession').length, 1);
    });

    test('runs later commands while the offer to create is still open', async () => {
      const { h } = await connected({
        handlers: { listSessions: () => ({ result: { items: [] } }) },
      });
      h.ui.infoAnswers.push(new Promise(() => undefined));
      void h.manager.resumeChannel();
      const disconnected = h.manager.disconnect().then(() => true);
      const timedOut = new Promise((resolve) => setTimeout(() => resolve(false), 1000));
      assert.strictEqual(await Promise.race([disconnected, timedOut]), true);
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.context.get(CONNECTED_CONTEXT_KEY), false);
    });

    test('stays not ready when the offer to create is declined', async () => {
      const { server, h } = await connected({
        handlers: { listSessions: () => ({ result: { items: [] } }) },
      });
      h.ui.infoAnswers.push(undefined);
      await h.manager.resumeChannel();
      assert.strictEqual(receivedMethod(server, 'createSession').length, 0);
      assert.strictEqual(h.controller.isReady, false);
    });

    test('refuses another channel while one is attached', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(pickLabel('First'));
      await h.manager.resumeChannel();
      await h.manager.createChannel();
      await h.manager.resumeChannel();
      assert.strictEqual(h.ui.errors.length, 2);
      assert.match(h.ui.errors[0]!, /already attached/);
      assert.strictEqual(receivedMethod(server, 'createSession').length, 0);
      assert.strictEqual(receivedMethod(server, 'listSessions').length, 1);
    });

    test('says it is already connected instead of connecting twice', async () => {
      const { server, h } = await connected();
      await h.manager.connect();
      await h.manager.connect();
      assert.strictEqual(server.connections.length, 1);
      assert.ok(h.ui.infos.includes('Already connected to the agent host.'));
    });

    test('Disconnect leaves the ready state with voice off without an error', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(pickLabel('First'));
      await h.manager.resumeChannel();
      assert.strictEqual(h.controller.turnVoiceOn(), true);
      await h.manager.disconnect();
      assert.deepStrictEqual(h.controller.state, { kind: 'notReady' });
      assert.deepStrictEqual(h.changes.at(-1)?.reason, { kind: 'disconnected' });
      assert.deepStrictEqual(h.changes.at(-1)?.previous, { kind: 'ready', voice: 'on' });
      assert.deepStrictEqual(h.ui.errors, []);
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.manager.channel, undefined);
      assert.strictEqual(h.context.get(CONNECTED_CONTEXT_KEY), false);
      await new Promise((resolve) => setTimeout(resolve, 50));
      assert.deepStrictEqual(h.ui.errors, []);
      assert.ok(server.connections.every((socket) => socket.readyState !== socket.OPEN));
    });

    test('reports a lost connection, leaving the ready state with voice off', async () => {
      const { server, h } = await connected();
      h.ui.pickAnswers.push(pickLabel('First'));
      await h.manager.resumeChannel();
      h.controller.turnVoiceOn();
      const lost = new Promise<void>((resolve) =>
        h.controller.onDidChange((change) => change.reason.kind === 'connectionLost' && resolve()),
      );
      for (const socket of server.connections) {
        socket.terminate();
      }
      await lost;
      assert.deepStrictEqual(h.controller.state, { kind: 'notReady' });
      assert.deepStrictEqual(h.ui.errors, [
        'The connection to the agent host was lost. Connect again to continue.',
      ]);
      assert.strictEqual(h.manager.isConnected, false);
      assert.strictEqual(h.context.get(CONNECTED_CONTEXT_KEY), false);
    });
  });

  test('reads working directories as absolute paths or URIs', () => {
    assert.deepStrictEqual(parseWorkingDirectories('/a;file:///b; vscode-remote://x/c '), [
      'file:///a',
      'file:///b',
      'vscode-remote://x/c',
    ]);
    assert.strictEqual(parseWorkingDirectories('relative/path'), undefined);
    assert.strictEqual(parseWorkingDirectories(' ; '), undefined);
  });
});
