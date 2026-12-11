// AHP payload types that this extension reads, modeled from the AHP specification and from the
// VS Code agent host (protocol 1.2.0). Fields the extension does not read are left out.

export const ROOT_RESOURCE = 'ahp-root://';

// The client picks the resource of a session it creates.
export function newSessionResource(id: string): string {
  return `ahp-session:/${id}`;
}

// Offered in `initialize`, most preferred first.
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = ['1.2.0'];

export interface InitializeResult {
  readonly protocolVersion: string;
  readonly serverSeq?: number;
  readonly serverInfo?: {
    readonly name: string;
    readonly title?: string;
    readonly version?: string;
  };
  // A `file:` URI.
  readonly defaultDirectory?: string;
}

export interface SessionModelInfo {
  readonly id: string;
  readonly name: string;
  readonly vendor?: string;
  readonly policyState?: string;
  readonly _meta?: Readonly<Record<string, unknown>>;
}

export interface AgentInfo {
  readonly provider: string;
  readonly displayName: string;
  readonly description?: string;
  readonly models: readonly SessionModelInfo[];
}

export interface RootState {
  readonly agents: readonly AgentInfo[];
}

export interface SessionSummary {
  readonly resource: string;
  readonly provider: string;
  readonly title?: string;
  readonly createdAt?: string;
  readonly modifiedAt?: string;
  readonly workingDirectories?: readonly string[];
  readonly defaultChat?: string;
}

export interface SessionState {
  readonly provider: string;
  readonly title?: string;
  // `creating` until the first message is dispatched on the default chat.
  readonly lifecycle?: string;
  readonly defaultChat?: string;
}

export interface CreateSessionParams {
  // The new session's resource, from `newSessionResource`.
  readonly channel: string;
  readonly provider: string;
  // `file:` URIs.
  readonly workingDirectories: readonly string[];
  readonly config?: Readonly<Record<string, unknown>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseInitializeResult(value: unknown): InitializeResult | undefined {
  if (!isRecord(value) || typeof value.protocolVersion !== 'string') {
    return undefined;
  }
  const serverInfo =
    isRecord(value.serverInfo) && typeof value.serverInfo.name === 'string'
      ? {
          name: value.serverInfo.name,
          ...(typeof value.serverInfo.title === 'string' && { title: value.serverInfo.title }),
          ...(typeof value.serverInfo.version === 'string' && {
            version: value.serverInfo.version,
          }),
        }
      : undefined;
  return {
    protocolVersion: value.protocolVersion,
    ...(typeof value.serverSeq === 'number' && { serverSeq: value.serverSeq }),
    ...(serverInfo && { serverInfo }),
    ...(typeof value.defaultDirectory === 'string' && {
      defaultDirectory: value.defaultDirectory,
    }),
  };
}

function parseModel(value: unknown): SessionModelInfo | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') {
    return undefined;
  }
  return {
    id: value.id,
    name: value.name,
    ...(typeof value.vendor === 'string' && { vendor: value.vendor }),
    ...(typeof value.policyState === 'string' && { policyState: value.policyState }),
    ...(isRecord(value._meta) && { _meta: value._meta }),
  };
}

export function parseAgent(value: unknown): AgentInfo | undefined {
  if (
    !isRecord(value) ||
    typeof value.provider !== 'string' ||
    typeof value.displayName !== 'string'
  ) {
    return undefined;
  }
  const models = Array.isArray(value.models) ? value.models.map(parseModel) : [];
  return {
    provider: value.provider,
    displayName: value.displayName,
    ...(typeof value.description === 'string' && { description: value.description }),
    models: models.filter((model): model is SessionModelInfo => model !== undefined),
  };
}

// Reads the state of a root snapshot. Malformed agents are dropped one by one.
export function parseRootState(value: unknown): RootState | undefined {
  if (!isRecord(value) || !Array.isArray(value.agents)) {
    return undefined;
  }
  return {
    agents: value.agents.map(parseAgent).filter((agent): agent is AgentInfo => agent !== undefined),
  };
}

function parseSessionSummary(value: unknown): SessionSummary | undefined {
  if (
    !isRecord(value) ||
    typeof value.resource !== 'string' ||
    typeof value.provider !== 'string'
  ) {
    return undefined;
  }
  const workingDirectories = Array.isArray(value.workingDirectories)
    ? value.workingDirectories.filter((entry): entry is string => typeof entry === 'string')
    : undefined;
  return {
    resource: value.resource,
    provider: value.provider,
    ...(typeof value.title === 'string' && { title: value.title }),
    ...(typeof value.createdAt === 'string' && { createdAt: value.createdAt }),
    ...(typeof value.modifiedAt === 'string' && { modifiedAt: value.modifiedAt }),
    ...(workingDirectories && { workingDirectories }),
    ...(typeof value.defaultChat === 'string' && { defaultChat: value.defaultChat }),
  };
}

// Reads a `listSessions` result. Malformed items are dropped one by one.
export function parseListSessionsResult(value: unknown): SessionSummary[] | undefined {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    return undefined;
  }
  return value.items
    .map(parseSessionSummary)
    .filter((item): item is SessionSummary => item !== undefined);
}

// Reads a `subscribe` result: `{ snapshot: { resource, state } }`.
export function parseSubscribeSnapshot(
  value: unknown,
): { resource: string; state: unknown } | undefined {
  if (
    !isRecord(value) ||
    !isRecord(value.snapshot) ||
    typeof value.snapshot.resource !== 'string'
  ) {
    return undefined;
  }
  return { resource: value.snapshot.resource, state: value.snapshot.state };
}

// Reads the state of a session snapshot.
export function parseSessionState(value: unknown): SessionState | undefined {
  if (!isRecord(value) || typeof value.provider !== 'string') {
    return undefined;
  }
  return {
    provider: value.provider,
    ...(typeof value.title === 'string' && { title: value.title }),
    ...(typeof value.lifecycle === 'string' && { lifecycle: value.lifecycle }),
    ...(typeof value.defaultChat === 'string' && { defaultChat: value.defaultChat }),
  };
}

// Reads the agents of a `root/agentsChanged` action sent in an `action` notification on
// `ahp-root://`. Returns undefined for any other notification.
export function parseRootAgentsChanged(
  method: string,
  params: unknown,
): readonly AgentInfo[] | undefined {
  if (
    method !== 'action' ||
    !isRecord(params) ||
    params.channel !== ROOT_RESOURCE ||
    !isRecord(params.action) ||
    params.action.type !== 'root/agentsChanged' ||
    !Array.isArray(params.action.agents)
  ) {
    return undefined;
  }
  return params.action.agents
    .map(parseAgent)
    .filter((agent): agent is AgentInfo => agent !== undefined);
}
