import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { AhpEndpoint } from './client';

// Reader of VS Code's local endpoint registry:
// https://github.com/microsoft/vscode/blob/main/src/vs/platform/agentHost/LOCAL_ENDPOINT.md

const SUPPORTED_SCHEMA_VERSION = 2;

export type LocalEndpoint =
  | { readonly type: 'tcp'; readonly host: string; readonly port: number }
  | { readonly type: 'socket'; readonly path: string };

export interface LocalAgentHost {
  // `editor` or `standalone`.
  readonly type: string;
  readonly pid: number;
  readonly instanceId: string;
  readonly endpoint: LocalEndpoint;
  readonly connectionToken?: string;
  readonly protocolVersion?: string;
  readonly quality?: string;
  readonly tunnelName?: string;
  // The user data directory whose registry listed the entry.
  readonly userDataPath: string;
}

export type ProductQuality = 'stable' | 'insider';

export interface UserDataPathOptions {
  // The user data directory of the running VS Code, when known.
  readonly activeUserDataPath?: string;
  readonly quality: ProductQuality;
  readonly platform: NodeJS.Platform;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homedir: string;
}

// The user data directories to search, the active one first, then the default for the product
// quality: `VSCODE_APPDATA` when set, otherwise the platform default.
export function userDataPathCandidates(options: UserDataPathOptions): string[] {
  const productDir = options.quality === 'insider' ? 'Code - Insiders' : 'Code';
  const candidates: string[] = [];
  if (options.activeUserDataPath) {
    candidates.push(options.activeUserDataPath);
  }
  const pathApi = options.platform === 'win32' ? path.win32 : path.posix;
  // VS Code's own user data path resolution checks `VSCODE_APPDATA` before the platform default.
  const vscodeAppData = options.env.VSCODE_APPDATA;
  if (vscodeAppData) {
    candidates.push(pathApi.join(vscodeAppData, productDir));
  } else if (options.platform === 'win32') {
    const appData =
      options.env.APPDATA ||
      path.win32.join(options.env.USERPROFILE || options.homedir, 'AppData', 'Roaming');
    candidates.push(path.win32.join(appData, productDir));
  } else if (options.platform === 'darwin') {
    candidates.push(path.posix.join(options.homedir, 'Library', 'Application Support', productDir));
  } else {
    const configHome = options.env.XDG_CONFIG_HOME || path.posix.join(options.homedir, '.config');
    candidates.push(path.posix.join(configHome, productDir));
  }
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = pathApi.resolve(candidate);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

// The user data directory that holds `<userData>/User/globalStorage/<extension id>`.
export function userDataPathFromGlobalStorage(globalStoragePath: string): string {
  return path.dirname(path.dirname(path.dirname(globalStoragePath)));
}

export function entryFileName(type: string, pid: number, instanceId: string): string {
  return `${createHash('sha256').update(`${type}\0${pid}\0${instanceId}`, 'utf8').digest('hex')}.json`;
}

// False only when the process is confirmed dead.
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // ESRCH: no such process. ERR_INVALID_ARG_TYPE: a value no process can have as its PID.
    const { code } = error as NodeJS.ErrnoException;
    return code !== 'ESRCH' && code !== 'ERR_INVALID_ARG_TYPE';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEndpoint(value: unknown): LocalEndpoint | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (
    value.type === 'tcp' &&
    typeof value.host === 'string' &&
    value.host !== '' &&
    Number.isInteger(value.port) &&
    (value.port as number) >= 1 &&
    (value.port as number) <= 65535
  ) {
    return { type: 'tcp', host: value.host, port: value.port as number };
  }
  if (value.type === 'socket' && typeof value.path === 'string' && value.path !== '') {
    return { type: 'socket', path: value.path };
  }
  return undefined;
}

// Validates one entry. Returns undefined for an entry that must be ignored.
export function parseEntry(
  fileName: string,
  value: unknown,
  userDataPath: string,
): LocalAgentHost | undefined {
  if (!isRecord(value) || value.schemaVersion !== SUPPORTED_SCHEMA_VERSION) {
    return undefined;
  }
  const { type, pid, instanceId } = value;
  if (
    typeof type !== 'string' ||
    !Number.isInteger(pid) ||
    (pid as number) <= 0 ||
    typeof instanceId !== 'string'
  ) {
    return undefined;
  }
  if (fileName !== entryFileName(type, pid as number, instanceId)) {
    return undefined;
  }
  const endpoint = parseEndpoint(value.endpoint);
  if (!endpoint) {
    return undefined;
  }
  const optionalString = (key: string) =>
    typeof value[key] === 'string' ? (value[key] as string) : undefined;
  const connectionToken = optionalString('connectionToken');
  const protocolVersion = optionalString('protocolVersion');
  const quality = optionalString('quality');
  const tunnelName = optionalString('tunnelName');
  return {
    type,
    pid: pid as number,
    instanceId,
    endpoint,
    ...(connectionToken && { connectionToken }),
    ...(protocolVersion && { protocolVersion }),
    ...(quality && { quality }),
    ...(tunnelName && { tunnelName }),
    userDataPath,
  };
}

async function readRegistry(userDataPath: string): Promise<LocalAgentHost[]> {
  const entriesDir = path.join(userDataPath, 'agent-host', 'local-endpoint', 'entries');
  let names: string[];
  try {
    names = await fs.readdir(entriesDir);
  } catch {
    return [];
  }
  const hosts: LocalAgentHost[] = [];
  for (const name of names.filter((entry) => entry.endsWith('.json')).sort()) {
    try {
      const entry = parseEntry(
        name,
        JSON.parse(await fs.readFile(path.join(entriesDir, name), 'utf8')),
        userDataPath,
      );
      if (entry) {
        hosts.push(entry);
      }
    } catch {
      // One unreadable or malformed entry does not hide the others.
    }
  }
  return hosts;
}

// Lists the live local agent hosts in the registries of the candidate user data directories,
// in candidate order, without duplicates.
export async function discoverLocalAgentHosts(
  userDataPaths: readonly string[],
  isAlive: (pid: number) => boolean = isProcessAlive,
): Promise<LocalAgentHost[]> {
  const seen = new Set<string>();
  const hosts: LocalAgentHost[] = [];
  for (const userDataPath of userDataPaths) {
    for (const host of await readRegistry(userDataPath)) {
      const key = `${host.type}\0${host.pid}\0${host.instanceId}`;
      if (seen.has(key) || !isAlive(host.pid)) {
        continue;
      }
      seen.add(key);
      hosts.push(host);
    }
  }
  return hosts;
}

// The client endpoint for a registry endpoint, used as published.
export function toAhpEndpoint(endpoint: LocalEndpoint): AhpEndpoint {
  if (endpoint.type === 'socket') {
    return { type: 'socket', path: endpoint.path };
  }
  const host = endpoint.host.includes(':') ? `[${endpoint.host}]` : endpoint.host;
  return { type: 'url', url: `ws://${host}:${endpoint.port}/` };
}
