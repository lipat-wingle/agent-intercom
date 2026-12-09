import * as http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';

export interface FakeAhpServerOptions {
  // When set, an upgrade without this `tkn` is answered with HTTP 403.
  readonly token?: string;
  // Listen on this Unix domain socket instead of a TCP port.
  readonly socketPath?: string;
  // Sends `ping` requests at this interval and closes a connection that leaves one unanswered for
  // `pingTimeoutMs`, as the VS Code agent host does every 10 s and after 30 s.
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
  // Answers each request method with this result or error. Defaults cover `initialize`,
  // `subscribe`, `listSessions`, `createSession`, and `disposeSession`.
  readonly handlers?: Readonly<Record<string, (params: unknown) => FakeAnswer>>;
  // Sent right after the upgrade, so it reaches the client together with the HTTP 101 response.
  readonly onConnect?: unknown;
  // Returns a message to send right after the response to a request, in the same TCP write, or
  // undefined to send none.
  readonly afterResponse?: (method: string, params: unknown) => unknown;
}

export type FakeAnswer = { result: unknown } | { error: { code: number; message: string } };

export const FAKE_ROOT_STATE = {
  agents: [
    {
      provider: 'claude',
      displayName: 'Claude',
      models: [{ id: 'm1', name: 'Model 1', _meta: { modelGroupId: 'anthropic' } }],
    },
  ],
  activeSessions: 0,
};

// The state of any session other than the root, as the VS Code agent host reports a new session.
export function fakeSessionState(channel: string): unknown {
  const chat = `ahp-chat:/${channel.slice(channel.lastIndexOf('/') + 1)}`;
  return {
    provider: 'claude',
    title: '',
    lifecycle: 'creating',
    chats: [{ resource: chat, title: '' }],
    defaultChat: chat,
  };
}

const DEFAULT_HANDLERS: Record<string, (params: unknown) => FakeAnswer> = {
  initialize: () => ({
    result: {
      protocolVersion: '1.2.0',
      serverSeq: 1,
      serverInfo: { name: 'fake-agent-host' },
      snapshots: [],
      defaultDirectory: 'file:///home/user',
    },
  }),
  subscribe: (params) => {
    const { channel } = params as { channel: string };
    return {
      result: {
        snapshot: {
          resource: channel,
          state: channel === 'ahp-root://' ? FAKE_ROOT_STATE : fakeSessionState(channel),
        },
      },
    };
  },
  createSession: () => ({ result: null }),
  disposeSession: () => ({ result: null }),
  listSessions: () => ({
    result: {
      items: [
        { resource: 'ahp-session:/1', provider: 'claude', title: 'First' },
        { resource: 'ahp-session:/2' },
      ],
    },
  }),
};

export interface ReceivedMessage {
  readonly id?: number | string;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: unknown;
}

// An AHP server over WebSocket for tests.
export class FakeAhpServer {
  readonly received: ReceivedMessage[] = [];
  readonly upgradeUrls: string[] = [];
  readonly connections: WebSocket[] = [];
  private nextId = 1000;

  private constructor(
    private readonly httpServer: http.Server,
    private readonly wss: WebSocketServer,
  ) {}

  static async start(options: FakeAhpServerOptions = {}): Promise<FakeAhpServer> {
    const httpServer = http.createServer();
    const wss = new WebSocketServer({
      server: httpServer,
      verifyClient: (info, callback) => {
        const url = new URL(info.req.url ?? '/', 'ws://localhost');
        callback(options.token === undefined || url.searchParams.get('tkn') === options.token, 403);
      },
    });
    const server = new FakeAhpServer(httpServer, wss);
    const handlers = { ...DEFAULT_HANDLERS, ...options.handlers };
    wss.on('connection', (socket, request) => {
      server.upgradeUrls.push(request.url ?? '');
      server.connections.push(socket);
      const unanswered = new Map<number, number>();
      socket.on('message', (data) => {
        const message = JSON.parse(data.toString()) as ReceivedMessage;
        server.received.push(message);
        if (message.method === undefined) {
          unanswered.delete(message.id as number);
          return;
        }
        const handler = handlers[message.method];
        if (message.id === undefined || !handler) {
          return;
        }
        const response = { jsonrpc: '2.0', id: message.id, ...handler(message.params) };
        const after = options.afterResponse?.(message.method, message.params);
        if (after === undefined) {
          socket.send(JSON.stringify(response));
          return;
        }
        const tcp = (socket as unknown as { _socket: Socket })._socket;
        tcp.cork();
        socket.send(JSON.stringify(response));
        socket.send(JSON.stringify(after));
        process.nextTick(() => tcp.uncork());
      });
      if (options.onConnect !== undefined) {
        socket.send(JSON.stringify(options.onConnect));
      }
      if (options.pingIntervalMs !== undefined) {
        const timeoutMs = options.pingTimeoutMs ?? options.pingIntervalMs * 3;
        const timer = setInterval(() => {
          const now = Date.now();
          for (const sentAt of unanswered.values()) {
            if (now - sentAt >= timeoutMs) {
              socket.close();
              return;
            }
          }
          const id = server.nextId++;
          unanswered.set(id, now);
          socket.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id,
              method: 'ping',
              params: { channel: 'ahp-root://' },
            }),
          );
        }, options.pingIntervalMs);
        socket.on('close', () => clearInterval(timer));
      }
    });
    await new Promise<void>((resolve) => {
      if (options.socketPath) {
        httpServer.listen(options.socketPath, resolve);
      } else {
        httpServer.listen(0, '127.0.0.1', resolve);
      }
    });
    return server;
  }

  get port(): number {
    return (this.httpServer.address() as AddressInfo).port;
  }

  get url(): string {
    return `ws://127.0.0.1:${this.port}/`;
  }

  // Sends a message to every open connection.
  broadcast(message: unknown): void {
    for (const socket of this.connections) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
      }
    }
  }

  // Responses the server received for its own requests.
  responses(): ReceivedMessage[] {
    return this.received.filter((message) => message.method === undefined);
  }

  async stop(): Promise<void> {
    for (const socket of this.connections) {
      socket.terminate();
    }
    this.wss.close();
    await new Promise<void>((resolve) => this.httpServer.close(() => resolve()));
  }
}
