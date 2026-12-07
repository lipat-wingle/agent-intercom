import * as assert from 'assert';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import WebSocket from 'ws';
import { AhpClient, AhpConnectionError, AhpRequestError } from '../../ahp/client';
import { FAKE_ROOT_STATE, FakeAhpServer } from './fakeAhpServer';

const TOKEN = 'secret-token-+/=';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function expectConnectionError(
  promise: Promise<unknown>,
  kind: AhpConnectionError['kind'],
): Promise<AhpConnectionError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof AhpConnectionError, String(error));
    assert.strictEqual(error.kind, kind, error.message);
    assert.ok(!error.message.includes(TOKEN), error.message);
    assert.ok(!error.message.includes(encodeURIComponent(TOKEN)), error.message);
    return error;
  }
  assert.fail('expected the connection to fail');
}

suite('AHP client', () => {
  let server: FakeAhpServer | undefined;
  let client: AhpClient | undefined;

  teardown(async () => {
    client?.close();
    client = undefined;
    await server?.stop();
    server = undefined;
  });

  test('connects with the token and completes initialize', async () => {
    server = await FakeAhpServer.start({ token: TOKEN });
    client = await AhpClient.connect({
      endpoint: { type: 'url', url: server.url },
      connectionToken: TOKEN,
      clientInfo: { name: 'agent-intercom', version: '1.0.0' },
    });
    const upgrade = new URL(server.upgradeUrls[0] ?? '', 'ws://localhost');
    assert.strictEqual(upgrade.searchParams.get('tkn'), TOKEN);
    const initialize = server.received.find((message) => message.method === 'initialize');
    const params = initialize?.params as {
      protocolVersions: string[];
      clientId: string;
      clientInfo: unknown;
    };
    assert.deepStrictEqual(params.protocolVersions, ['1.2.0']);
    assert.strictEqual(typeof params.clientId, 'string');
    assert.deepStrictEqual(params.clientInfo, { name: 'agent-intercom', version: '1.0.0' });
    assert.deepStrictEqual(client.initializeResult, {
      protocolVersion: '1.2.0',
      serverSeq: 1,
      serverInfo: { name: 'fake-agent-host' },
      defaultDirectory: 'file:///home/user',
    });
    assert.strictEqual(client.isOpen, true);
  });

  test('sends no token when none is given', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: `${server.url}ahp` } });
    assert.strictEqual(server.upgradeUrls[0], '/ahp');
  });

  test('reports a rejected token on HTTP 403', async () => {
    server = await FakeAhpServer.start({ token: 'other' });
    await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url: server.url }, connectionToken: TOKEN }),
      'tokenRejected',
    );
  });

  test('reports a missing token as rejected', async () => {
    server = await FakeAhpServer.start({ token: TOKEN });
    await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url: server.url } }),
      'tokenRejected',
    );
  });

  test('reports an unreachable server without the token', async () => {
    server = await FakeAhpServer.start();
    const url = server.url;
    await server.stop();
    server = undefined;
    const error = await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url }, connectionToken: TOKEN }),
      'unreachable',
    );
    assert.match(error.message, /ECONNREFUSED/);
  });

  test('reports an invalid upgrade response as a failed handshake', async () => {
    const httpServer = http.createServer();
    httpServer.on('upgrade', (_request, socket: net.Socket) => {
      socket.end(
        'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
          'Sec-WebSocket-Accept: wrong\r\n\r\n',
      );
    });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = httpServer.address() as net.AddressInfo;
      const error = await expectConnectionError(
        AhpClient.connect({ endpoint: { type: 'url', url: `ws://127.0.0.1:${port}/` } }),
        'handshakeFailed',
      );
      assert.match(error.message, /Sec-WebSocket-Accept/);
    } finally {
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });

  test('reports an invalid URL without the URL or token', async () => {
    for (const url of ['not a url', 'http://127.0.0.1:1/']) {
      const error = await expectConnectionError(
        AhpClient.connect({ endpoint: { type: 'url', url }, connectionToken: TOKEN }),
        'invalidEndpoint',
      );
      assert.ok(!error.message.includes(url), error.message);
    }
  });

  test('reports a failed initialize as a failed handshake', async () => {
    server = await FakeAhpServer.start({
      handlers: {
        initialize: () => ({ error: { code: -32005, message: 'Unsupported protocol version' } }),
      },
    });
    const error = await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url: server.url } }),
      'handshakeFailed',
    );
    assert.match(error.message, /Unsupported protocol version/);
  });

  test('reports an initialize result in an unknown format as a failed handshake', async () => {
    server = await FakeAhpServer.start({ handlers: { initialize: () => ({ result: {} }) } });
    await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url: server.url } }),
      'handshakeFailed',
    );
  });

  test('reports a protocol version the client did not offer as a failed handshake', async () => {
    server = await FakeAhpServer.start({
      handlers: { initialize: () => ({ result: { protocolVersion: '2.0.0' } }) },
    });
    const error = await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url: server.url } }),
      'handshakeFailed',
    );
    assert.match(error.message, /2\.0\.0/);
  });

  test('reports an unanswered initialize as a failed handshake', async () => {
    server = await FakeAhpServer.start({ handlers: { initialize: undefined as never } });
    await expectConnectionError(
      AhpClient.connect({ endpoint: { type: 'url', url: server.url }, initializeTimeoutMs: 200 }),
      'handshakeFailed',
    );
  });

  test('subscribes to the root channel and returns its agents', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    const root = await client.subscribeRoot();
    const subscribe = server.received.find((message) => message.method === 'subscribe');
    assert.deepStrictEqual(subscribe?.params, { channel: 'ahp-root://' });
    assert.deepStrictEqual(root, {
      agents: [
        {
          provider: 'claude',
          displayName: 'Claude',
          models: FAKE_ROOT_STATE.agents[0]?.models,
        },
      ],
    });
  });

  test('lists sessions and drops malformed items', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    assert.deepStrictEqual(await client.listSessions(), [
      { resource: 'ahp-session:/1', provider: 'claude', title: 'First' },
    ]);
  });

  test('fails an unanswered root subscription or session list after the request timeout', async () => {
    server = await FakeAhpServer.start({
      handlers: { subscribe: undefined as never, listSessions: undefined as never },
    });
    client = await AhpClient.connect({
      endpoint: { type: 'url', url: server.url },
      requestTimeoutMs: 200,
    });
    await assert.rejects(client.subscribeRoot(), AhpRequestError);
    await assert.rejects(client.listSessions(), AhpRequestError);
    // A timed-out request no longer waits for its answer.
    assert.strictEqual((client as unknown as { pending: Map<number, unknown> }).pending.size, 0);
  });

  test('rejects a request whose params cannot be serialized without leaving it pending', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    await assert.rejects(client.request('x', { n: 1n }), TypeError);
    assert.strictEqual((client as unknown as { pending: Map<number, unknown> }).pending.size, 0);
  });

  test('passes a JSON-RPC error to the caller', async () => {
    server = await FakeAhpServer.start({
      handlers: { listSessions: () => ({ error: { code: -32603, message: 'boom' } }) },
    });
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    await assert.rejects(
      client.listSessions(),
      (error) => error instanceof AhpRequestError && error.code === -32603,
    );
  });

  // The fake server shortens the VS Code agent host's timing (a ping every 10 s, a close after 30 s
  // without an answer) to a ping every 200 ms and a close after 1 s, and the test runs 3 s.
  test('answers pings and stays open past the ping timeout', async () => {
    server = await FakeAhpServer.start({ pingIntervalMs: 200, pingTimeoutMs: 1000 });
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    await delay(3000);
    assert.strictEqual(client.isOpen, true);
    const pongs = server.responses();
    assert.ok(pongs.length >= 8, `${pongs.length} pongs`);
    assert.ok(pongs.every((message) => message.error === undefined));
    assert.deepStrictEqual(await client.listSessions(), [
      { resource: 'ahp-session:/1', provider: 'claude', title: 'First' },
    ]);
  });

  test('answers a ping that arrives with the upgrade response', async () => {
    server = await FakeAhpServer.start({
      onConnect: { jsonrpc: '2.0', id: 'early', method: 'ping', params: {} },
    });
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    await delay(100);
    assert.ok(server.responses().some((message) => message.id === 'early'));
  });

  test('the fake server closes a connection that does not answer pings', async () => {
    server = await FakeAhpServer.start({ pingIntervalMs: 200, pingTimeoutMs: 1000 });
    const socket = new WebSocket(server.url);
    const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
    await Promise.race([closed, delay(3000).then(() => assert.fail('the connection stayed open'))]);
  });

  test('answers unknown server requests with method not found', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    server.broadcast({ jsonrpc: '2.0', id: 7, method: 'unknownRequest', params: {} });
    await delay(100);
    const answer = server.responses().find((message) => message.id === 7);
    assert.strictEqual((answer?.error as { code: number } | undefined)?.code, -32601);
  });

  test('delivers notifications', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    const received: unknown[] = [];
    client.onNotification((notification) => received.push(notification));
    server.broadcast({ jsonrpc: '2.0', method: 'action', params: { type: 'x' } });
    await delay(100);
    assert.deepStrictEqual(received, [{ method: 'action', params: { type: 'x' } }]);
  });

  test('keeps calling listeners after one throws', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    const notifications: unknown[] = [];
    const closes: unknown[] = [];
    client.onNotification(() => {
      throw new Error('notification listener failed');
    });
    client.onNotification((notification) => notifications.push(notification));
    client.onClose(() => {
      throw new Error('close listener failed');
    });
    client.onClose((info) => closes.push(info));
    server.broadcast({ jsonrpc: '2.0', method: 'action', params: { type: 'x' } });
    await delay(100);
    assert.deepStrictEqual(notifications, [{ method: 'action', params: { type: 'x' } }]);
    try {
      client.close();
    } catch {
      // Asserted below.
    }
    assert.deepStrictEqual(closes, [{ initiatedByClient: true }]);
  });

  test('reports a server close as not initiated by the client and rejects pending requests', async () => {
    server = await FakeAhpServer.start({ handlers: { listSessions: undefined as never } });
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    const closes: unknown[] = [];
    client.onClose((info) => closes.push(info));
    const pending = client.listSessions();
    await delay(50);
    for (const socket of server.connections) {
      socket.close();
    }
    await assert.rejects(pending, AhpRequestError);
    assert.deepStrictEqual(closes, [{ initiatedByClient: false }]);
    assert.strictEqual(client.isOpen, false);
    await assert.rejects(client.listSessions(), AhpRequestError);
  });

  test('delivers no notification after close', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    const received: unknown[] = [];
    client.onNotification((notification) => received.push(notification));
    client.close();
    server.broadcast({ jsonrpc: '2.0', method: 'action', params: { type: 'x' } });
    await delay(100);
    assert.deepStrictEqual(received, []);
  });

  test('calls a close listener registered after the connection closed', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    for (const socket of server.connections) {
      socket.close();
    }
    await delay(100);
    const closes: unknown[] = [];
    client.onClose((info) => closes.push(info));
    await delay(0);
    assert.deepStrictEqual(closes, [{ initiatedByClient: false }]);
  });

  test('reports its own close as initiated by the client', async () => {
    server = await FakeAhpServer.start();
    client = await AhpClient.connect({ endpoint: { type: 'url', url: server.url } });
    const closes: unknown[] = [];
    client.onClose((info) => closes.push(info));
    client.close();
    client.close();
    assert.deepStrictEqual(closes, [{ initiatedByClient: true }]);
  });

  // A Windows named pipe on Windows, a Unix domain socket elsewhere.
  test('connects to a socket endpoint', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahp-'));
    const socketPath =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\${path.basename(dir)}`
        : path.join(dir, 's.sock');
    try {
      server = await FakeAhpServer.start({ token: TOKEN, socketPath });
      client = await AhpClient.connect({
        endpoint: { type: 'socket', path: socketPath },
        connectionToken: TOKEN,
      });
      assert.strictEqual(client.initializeResult.protocolVersion, '1.2.0');
      const upgrade = new URL(server.upgradeUrls[0] ?? '', 'ws://localhost');
      assert.strictEqual(upgrade.searchParams.get('tkn'), TOKEN);
      client.close();
      client = undefined;
      await server.stop();
      server = undefined;
      await expectConnectionError(
        AhpClient.connect({
          endpoint: { type: 'socket', path: socketPath },
          connectionToken: TOKEN,
        }),
        'unreachable',
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
