import { randomUUID } from 'node:crypto';
import * as http from 'node:http';
import * as net from 'node:net';
import WebSocket from 'ws';
import {
  type CreateSessionParams,
  type InitializeResult,
  type RootState,
  ROOT_RESOURCE,
  type SessionState,
  type SessionSummary,
  SUPPORTED_PROTOCOL_VERSIONS,
  parseInitializeResult,
  parseListSessionsResult,
  parseRootState,
  parseSessionState,
  parseSubscribeSnapshot,
} from './protocol';

export type AhpEndpoint =
  // A `ws://` or `wss://` URL.
  | { readonly type: 'url'; readonly url: string }
  // A Unix domain socket or Windows named pipe.
  | { readonly type: 'socket'; readonly path: string };

export interface AhpConnectOptions {
  readonly endpoint: AhpEndpoint;
  // Sent as the `tkn` query parameter of the WebSocket upgrade.
  readonly connectionToken?: string;
  readonly clientInfo?: { readonly name: string; readonly version?: string };
  readonly handshakeTimeoutMs?: number;
  readonly initializeTimeoutMs?: number;
  // For `subscribeRoot`, `listSessions`, `createSession`, and `subscribeSession`.
  readonly requestTimeoutMs?: number;
}

export type AhpConnectionErrorKind =
  'invalidEndpoint' | 'tokenRejected' | 'unreachable' | 'handshakeFailed';

// A failure to connect. The message never contains the connection token.
export class AhpConnectionError extends Error {
  constructor(
    readonly kind: AhpConnectionErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'AhpConnectionError';
  }
}

// A JSON-RPC error response, or a request that ended because the connection closed.
export class AhpRequestError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = 'AhpRequestError';
  }
}

export interface AhpNotification {
  readonly method: string;
  readonly params: unknown;
}

export interface AhpCloseInfo {
  // True when `close()` closed the connection.
  readonly initiatedByClient: boolean;
}

export interface Disposable {
  dispose(): void;
}

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 10_000;
const DEFAULT_INITIALIZE_TIMEOUT_MS = 10_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;
const METHOD_NOT_FOUND = -32601;

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

function redact(text: string, token: string | undefined): string {
  if (!token) {
    return text;
  }
  return text.split(token).join('***').split(encodeURIComponent(token)).join('***');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Calls every listener, so one that throws neither stops the others nor reaches the socket.
function notifyAll<T>(listeners: ReadonlySet<(value: T) => void>, value: T): void {
  for (const listener of [...listeners]) {
    try {
      listener(value);
    } catch (error) {
      console.error('An AHP client listener failed:', error);
    }
  }
}

// Builds the upgrade URL and connection options without putting the URL or token in any error.
function buildTarget(options: AhpConnectOptions): {
  url: string;
  wsOptions: WebSocket.ClientOptions;
} {
  const handshakeTimeout = options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
  let url: URL;
  const wsOptions: WebSocket.ClientOptions = { handshakeTimeout };
  if (options.endpoint.type === 'url') {
    try {
      url = new URL(options.endpoint.url);
    } catch {
      throw new AhpConnectionError('invalidEndpoint', 'The AHP URL is not a valid URL.');
    }
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
      throw new AhpConnectionError(
        'invalidEndpoint',
        'The AHP URL must start with ws:// or wss://.',
      );
    }
  } else {
    const socketPath = options.endpoint.path;
    url = new URL('ws://localhost/');
    // An agent of its own, because VS Code's proxy support replaces the default agent and would
    // ignore a `createConnection` option.
    const agent = new http.Agent();
    agent.createConnection = () => net.connect(socketPath);
    wsOptions.agent = agent;
  }
  if (options.connectionToken) {
    url.searchParams.set('tkn', options.connectionToken);
  }
  return { url: url.toString(), wsOptions };
}

// A connection to an AHP server after the `initialize` handshake.
export class AhpClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly notificationListeners = new Set<(notification: AhpNotification) => void>();
  private readonly closeListeners = new Set<(info: AhpCloseInfo) => void>();
  private closedByClient = false;
  private closed = false;
  private closeInfo: AhpCloseInfo | undefined;

  private constructor(
    private readonly socket: WebSocket,
    private readonly token: string | undefined,
    private readonly requestTimeoutMs: number,
  ) {
    socket.on('message', (data) => this.handleMessage(data.toString()));
    socket.on('close', () => this.handleClose());
    // `close` follows every `error`.
    socket.on('error', () => undefined);
  }

  // The `initialize` result. Set before `connect` resolves.
  initializeResult!: InitializeResult;

  // Opens the WebSocket and completes the `initialize` handshake.
  static async connect(options: AhpConnectOptions): Promise<AhpClient> {
    const token = options.connectionToken;
    const { url, wsOptions } = buildTarget(options);
    let socket: WebSocket;
    try {
      socket = new WebSocket(url, wsOptions);
    } catch (error) {
      throw new AhpConnectionError(
        'invalidEndpoint',
        redact(`The AHP endpoint is not valid: ${(error as Error).message}`, token),
      );
    }
    const client = await new Promise<AhpClient>((resolve, reject) => {
      const fail = (error: AhpConnectionError) => {
        socket.removeAllListeners();
        socket.on('error', () => undefined);
        socket.terminate();
        reject(error);
      };
      socket.once('open', () => {
        socket.removeAllListeners();
        // Listen before `open` returns: frames that came with the upgrade response are emitted on
        // the next tick, before an `await` continuation runs.
        resolve(
          new AhpClient(socket, token, options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS),
        );
      });
      socket.once('unexpected-response', (_request, response) => {
        fail(
          response.statusCode === 403
            ? new AhpConnectionError(
                'tokenRejected',
                'The AHP server rejected the connection token.',
              )
            : new AhpConnectionError(
                'handshakeFailed',
                `The AHP server answered the WebSocket upgrade with HTTP ${response.statusCode}.`,
              ),
        );
      });
      // ws emits `upgrade` for a 101 response before it validates the response headers.
      let answered = false;
      socket.once('upgrade', () => {
        answered = true;
      });
      const failureKind = (): AhpConnectionErrorKind =>
        answered ? 'handshakeFailed' : 'unreachable';
      socket.once('error', (error) => {
        fail(new AhpConnectionError(failureKind(), redact(error.message, token)));
      });
      socket.once('close', () => {
        fail(new AhpConnectionError(failureKind(), 'The AHP server closed the connection.'));
      });
    });

    try {
      const result = await client.sendRequest(
        'initialize',
        {
          protocolVersions: SUPPORTED_PROTOCOL_VERSIONS,
          clientId: randomUUID(),
          ...(options.clientInfo && { clientInfo: options.clientInfo }),
        },
        options.initializeTimeoutMs ?? DEFAULT_INITIALIZE_TIMEOUT_MS,
      );
      const initializeResult = parseInitializeResult(result);
      if (!initializeResult) {
        throw new AhpRequestError('The initialize result has an unknown format.');
      }
      // The server selects one of the offered versions, and both sides then use it.
      if (!SUPPORTED_PROTOCOL_VERSIONS.includes(initializeResult.protocolVersion)) {
        throw new AhpRequestError(
          `The server selected protocol version ${initializeResult.protocolVersion}, which was not offered.`,
        );
      }
      client.initializeResult = initializeResult;
    } catch (error) {
      client.close();
      throw new AhpConnectionError(
        'handshakeFailed',
        redact(`The AHP initialize handshake failed: ${(error as Error).message}`, token),
      );
    }
    return client;
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  // Sends a JSON-RPC request and resolves with its result.
  request(method: string, params: unknown): Promise<unknown> {
    return this.sendRequest(method, params);
  }

  // Subscribes to `ahp-root://` and returns the root state of its snapshot.
  async subscribeRoot(): Promise<RootState> {
    const snapshot = parseSubscribeSnapshot(
      await this.sendRequest('subscribe', { channel: ROOT_RESOURCE }, this.requestTimeoutMs),
    );
    const state = snapshot && parseRootState(snapshot.state);
    if (!state) {
      throw new AhpRequestError('The root subscription result has an unknown format.');
    }
    return state;
  }

  async listSessions(): Promise<SessionSummary[]> {
    const sessions = parseListSessionsResult(
      await this.sendRequest('listSessions', {}, this.requestTimeoutMs),
    );
    if (!sessions) {
      throw new AhpRequestError('The listSessions result has an unknown format.');
    }
    return sessions;
  }

  // Creates a session. It stays `creating` until its first message, so this does not wait for
  // `session/ready`.
  async createSession(params: CreateSessionParams): Promise<void> {
    await this.sendRequest('createSession', params, this.requestTimeoutMs);
  }

  // Subscribes to a session and returns the state of its snapshot.
  async subscribeSession(resource: string): Promise<SessionState> {
    const snapshot = parseSubscribeSnapshot(
      await this.sendRequest('subscribe', { channel: resource }, this.requestTimeoutMs),
    );
    const state = snapshot && parseSessionState(snapshot.state);
    if (!state) {
      throw new AhpRequestError('The session subscription result has an unknown format.');
    }
    return state;
  }

  onNotification(listener: (notification: AhpNotification) => void): Disposable {
    this.notificationListeners.add(listener);
    return { dispose: () => this.notificationListeners.delete(listener) };
  }

  // Called once when the connection closes, whether by `close()` or by the server or network.
  // A listener added after the close is called on the next microtask.
  onClose(listener: (info: AhpCloseInfo) => void): Disposable {
    const closeInfo = this.closeInfo;
    if (closeInfo) {
      let disposed = false;
      queueMicrotask(() => {
        if (!disposed) {
          notifyAll(new Set([listener]), closeInfo);
        }
      });
      return {
        dispose: () => {
          disposed = true;
        },
      };
    }
    this.closeListeners.add(listener);
    return { dispose: () => this.closeListeners.delete(listener) };
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closedByClient = true;
    this.socket.close();
    // Settle at once instead of waiting for the closing handshake.
    this.handleClose();
  }

  // Without `timeoutMs`, waits for the answer until the connection closes.
  private sendRequest(method: string, params: unknown, timeoutMs?: number): Promise<unknown> {
    if (this.closed) {
      return Promise.reject(new AhpRequestError('The AHP connection is closed.'));
    }
    const id = this.nextId++;
    let text: string;
    try {
      text = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    } catch (error) {
      return Promise.reject(error as Error);
    }
    return new Promise((resolve, reject) => {
      const timer =
        timeoutMs === undefined
          ? undefined
          : setTimeout(() => {
              if (this.pending.delete(id)) {
                reject(new AhpRequestError(`No answer to ${method} within ${timeoutMs} ms.`));
              }
            }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.socket.send(text, (error) => {
        if (error && this.pending.delete(id)) {
          clearTimeout(timer);
          reject(new AhpRequestError(redact(error.message, this.token)));
        }
      });
    });
  }

  private send(message: unknown): void {
    if (!this.closed) {
      this.socket.send(JSON.stringify(message));
    }
  }

  private handleMessage(text: string): void {
    // ws still emits messages while its closing handshake runs.
    if (this.closed) {
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (!isRecord(message)) {
      return;
    }
    const { id, method } = message;
    if (typeof method === 'string') {
      if (typeof id === 'number' || typeof id === 'string') {
        this.handleServerRequest(id, method);
      } else {
        notifyAll(this.notificationListeners, { method, params: message.params });
      }
      return;
    }
    if (typeof id !== 'number') {
      return;
    }
    const pending = this.pending.get(id);
    if (!pending) {
      return;
    }
    this.pending.delete(id);
    if (isRecord(message.error)) {
      const { code, message: errorMessage } = message.error;
      pending.reject(
        new AhpRequestError(
          redact(typeof errorMessage === 'string' ? errorMessage : 'Unknown error', this.token),
          typeof code === 'number' ? code : undefined,
        ),
      );
    } else {
      pending.resolve(message.result);
    }
  }

  // The server sends `ping` as a request and closes the connection when it is not answered.
  private handleServerRequest(id: number | string, method: string): void {
    if (method === 'ping') {
      this.send({ jsonrpc: '2.0', id, result: {} });
    } else {
      this.send({
        jsonrpc: '2.0',
        id,
        error: { code: METHOD_NOT_FOUND, message: `Method not found: ${method}` },
      });
    }
  }

  private handleClose(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    const error = new AhpRequestError('The AHP connection is closed.');
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
    const info: AhpCloseInfo = { initiatedByClient: this.closedByClient };
    this.closeInfo = info;
    notifyAll(this.closeListeners, info);
  }
}
