import * as assert from 'assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  discoverLocalAgentHosts,
  entryFileName,
  isProcessAlive,
  toAhpEndpoint,
  userDataPathCandidates,
  userDataPathFromGlobalStorage,
} from '../../ahp/localRegistry';

interface Entry {
  schemaVersion?: unknown;
  type: string;
  pid: number;
  instanceId: string;
  endpoint?: unknown;
  connectionToken?: string;
  protocolVersion?: string;
}

function tcpEntry(pid: number, instanceId = `instance-${pid}`): Entry {
  return {
    schemaVersion: 2,
    type: 'standalone',
    pid,
    instanceId,
    endpoint: { type: 'tcp', host: '127.0.0.1', port: 10000 + pid },
    connectionToken: `token-${pid}`,
    protocolVersion: '1.2.0',
  };
}

function writeEntry(userDataPath: string, entry: Entry, fileName?: string): void {
  const dir = path.join(userDataPath, 'agent-host', 'local-endpoint', 'entries');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, fileName ?? entryFileName(entry.type, entry.pid, entry.instanceId)),
    JSON.stringify(entry),
  );
}

suite('Local agent host registry', () => {
  let root: string;
  const alive = () => true;

  setup(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'registry-'));
  });

  teardown(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('finds nothing when the registry is missing', async () => {
    assert.deepStrictEqual(
      await discoverLocalAgentHosts([path.join(root, 'missing'), root], alive),
      [],
    );
  });

  test('reads TCP and socket entries', async () => {
    const userData = path.join(root, 'Code');
    writeEntry(userData, tcpEntry(11));
    writeEntry(userData, {
      schemaVersion: 2,
      type: 'editor',
      pid: 12,
      instanceId: 'abc',
      endpoint: { type: 'socket', path: '/tmp/vscode-ah-x/abc.sock' },
      connectionToken: 'token-12',
    });
    const hosts = await discoverLocalAgentHosts([userData], alive);
    assert.deepStrictEqual(
      hosts
        .map((host) => [host.pid, host.endpoint, host.connectionToken, host.userDataPath])
        .sort((a, b) => (a[0] as number) - (b[0] as number)),
      [
        [11, { type: 'tcp', host: '127.0.0.1', port: 10011 }, 'token-11', userData],
        [12, { type: 'socket', path: '/tmp/vscode-ah-x/abc.sock' }, 'token-12', userData],
      ],
    );
  });

  test('ignores invalid entries without hiding valid ones', async () => {
    const userData = path.join(root, 'Code');
    writeEntry(userData, tcpEntry(21));
    writeEntry(userData, { ...tcpEntry(22), schemaVersion: 1 });
    writeEntry(userData, { ...tcpEntry(23) }, `${'0'.repeat(64)}.json`);
    writeEntry(userData, { ...tcpEntry(24), endpoint: { type: 'pipe', path: 'x' } });
    writeEntry(userData, { ...tcpEntry(25), endpoint: { type: 'tcp', host: 'h', port: 70000 } });
    writeEntry(userData, { ...tcpEntry(26), pid: -1 });
    const dir = path.join(userData, 'agent-host', 'local-endpoint', 'entries');
    fs.writeFileSync(path.join(dir, `${'1'.repeat(64)}.json`), '{ not json');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const hosts = await discoverLocalAgentHosts([userData], alive);
    assert.deepStrictEqual(
      hosts.map((host) => host.pid),
      [21],
    );
  });

  test('drops entries whose process is dead', async () => {
    const userData = path.join(root, 'Code');
    writeEntry(userData, tcpEntry(31));
    writeEntry(userData, tcpEntry(32));
    const hosts = await discoverLocalAgentHosts([userData], (pid) => pid !== 31);
    assert.deepStrictEqual(
      hosts.map((host) => host.pid),
      [32],
    );
  });

  test('deduplicates an entry listed under two user data directories', async () => {
    const first = path.join(root, 'server-data');
    const second = path.join(root, 'Code');
    writeEntry(first, tcpEntry(41));
    writeEntry(second, tcpEntry(41));
    writeEntry(second, tcpEntry(41, 'other-instance'));
    const hosts = await discoverLocalAgentHosts([first, second], alive);
    assert.deepStrictEqual(
      hosts.map((host) => [host.instanceId, host.userDataPath]),
      [
        ['instance-41', first],
        ['other-instance', second],
      ],
    );
  });

  test('checks liveness with the real process table', () => {
    assert.strictEqual(isProcessAlive(process.pid), true);
    // PIDs on Linux and macOS stay below 2^22; Windows rejects this one as not running.
    assert.strictEqual(isProcessAlive(2 ** 30), false);
    // Not a valid PID: `process.kill` throws ERR_INVALID_ARG_TYPE.
    assert.strictEqual(isProcessAlive(2 ** 40), false);
  });

  test('builds user data directory candidates per platform and quality', () => {
    const home = '/home/u';
    assert.deepStrictEqual(
      userDataPathCandidates({
        activeUserDataPath: '/home/u/.vscode-server/data',
        quality: 'stable',
        platform: 'linux',
        env: {},
        homedir: home,
      }),
      ['/home/u/.vscode-server/data', '/home/u/.config/Code'],
    );
    assert.deepStrictEqual(
      userDataPathCandidates({
        quality: 'insider',
        platform: 'linux',
        env: { XDG_CONFIG_HOME: '/xdg' },
        homedir: home,
      }),
      ['/xdg/Code - Insiders'],
    );
    assert.deepStrictEqual(
      userDataPathCandidates({
        activeUserDataPath: '/Users/u/Library/Application Support/Code/',
        quality: 'stable',
        platform: 'darwin',
        env: {},
        homedir: '/Users/u',
      }),
      ['/Users/u/Library/Application Support/Code/'],
    );
    assert.deepStrictEqual(
      userDataPathCandidates({
        quality: 'stable',
        platform: 'win32',
        env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' },
        homedir: 'C:\\Users\\u',
      }),
      ['C:\\Users\\u\\AppData\\Roaming\\Code'],
    );
  });

  test('falls back to USERPROFILE on Windows without APPDATA, as VS Code does', () => {
    assert.deepStrictEqual(
      userDataPathCandidates({
        quality: 'stable',
        platform: 'win32',
        env: { USERPROFILE: 'C:\\Users\\u' },
        homedir: 'C:\\Users\\u',
      }),
      ['C:\\Users\\u\\AppData\\Roaming\\Code'],
    );
  });

  test('uses VSCODE_APPDATA in place of the platform default, as VS Code does', () => {
    assert.deepStrictEqual(
      userDataPathCandidates({
        activeUserDataPath: '/home/u/.vscode-server/data',
        quality: 'insider',
        platform: 'linux',
        env: { VSCODE_APPDATA: '/data', XDG_CONFIG_HOME: '/xdg' },
        homedir: '/home/u',
      }),
      ['/home/u/.vscode-server/data', '/data/Code - Insiders'],
    );
    assert.deepStrictEqual(
      userDataPathCandidates({
        quality: 'stable',
        platform: 'win32',
        env: { VSCODE_APPDATA: 'D:\\data', APPDATA: 'C:\\Users\\u\\AppData\\Roaming' },
        homedir: 'C:\\Users\\u',
      }),
      ['D:\\data\\Code'],
    );
  });

  test('derives the user data directory from the global storage path', () => {
    assert.strictEqual(
      userDataPathFromGlobalStorage(
        path.join(root, 'data', 'User', 'globalStorage', 'lipatworks.agent-intercom'),
      ),
      path.join(root, 'data'),
    );
  });

  test('uses the published endpoint as the client endpoint', () => {
    assert.deepStrictEqual(toAhpEndpoint({ type: 'tcp', host: '127.0.0.1', port: 8 }), {
      type: 'url',
      url: 'ws://127.0.0.1:8/',
    });
    assert.deepStrictEqual(toAhpEndpoint({ type: 'tcp', host: '::1', port: 8 }), {
      type: 'url',
      url: 'ws://[::1]:8/',
    });
    assert.deepStrictEqual(toAhpEndpoint({ type: 'socket', path: '\\\\.\\pipe\\x' }), {
      type: 'socket',
      path: '\\\\.\\pipe\\x',
    });
  });
});
