// Reads the AHP settings. In the `local` mode the URL and port are neither read nor validated.

export const AHP_SETTINGS = {
  connectionMode: 'agentIntercom.ahp.connectionMode',
  url: 'agentIntercom.ahp.url',
  port: 'agentIntercom.ahp.port',
} as const;

export type AhpConnectionMode = 'local' | 'manual';

export const DEFAULT_CONNECTION_MODE: AhpConnectionMode = 'local';

export type AhpSettings =
  | { readonly mode: 'local' }
  // `url` has no port. The port is kept apart, as in the settings.
  | { readonly mode: 'manual'; readonly url: string; readonly port: number };

export type AhpSettingProblem =
  // The stored connection mode is not one of the allowed values. The default mode is used.
  | { readonly setting: typeof AHP_SETTINGS.connectionMode; readonly kind: 'invalidValue' }
  | {
      readonly setting: typeof AHP_SETTINGS.url;
      readonly kind: 'invalidUrl' | 'unsupportedScheme' | 'urlContainsPort' | 'urlContainsToken';
    }
  | { readonly setting: typeof AHP_SETTINGS.port; readonly kind: 'invalidPort' };

export interface AhpSettingsResult {
  // Undefined when the `manual` mode settings are invalid, so no connection is made.
  readonly settings: AhpSettings | undefined;
  // Each problem names its setting and never carries the stored value, because a URL may hold a
  // connection token.
  readonly problems: readonly AhpSettingProblem[];
}

// Returns the stored value of a full setting key, such as `agentIntercom.ahp.port`.
export type SettingGetter = (key: string) => unknown;

// True when the authority of a `ws://` or `wss://` URL has a port, including an empty one (`host:`)
// and the scheme's default port, which `URL` drops. Like `URL`, it ends the authority at a
// backslash.
function authorityHasPort(url: string): boolean {
  const afterScheme = url.slice(url.indexOf('://') + 3);
  const authority = afterScheme.split(/[/?#\\]/, 1)[0] ?? '';
  const host = authority.slice(authority.lastIndexOf('@') + 1);
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    return end !== -1 && host.slice(end + 1).startsWith(':');
  }
  return host.includes(':');
}

function readUrl(value: unknown): { url: string } | { problem: AhpSettingProblem } {
  const problem = (
    kind: 'invalidUrl' | 'unsupportedScheme' | 'urlContainsPort' | 'urlContainsToken',
  ) => ({
    problem: { setting: AHP_SETTINGS.url, kind } as const,
  });
  if (typeof value !== 'string') {
    return problem('invalidUrl');
  }
  if (!/^wss?:\/\//i.test(value)) {
    return problem('unsupportedScheme');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return problem('invalidUrl');
  }
  // `ws` refuses a URL with a fragment.
  if (parsed.hash !== '') {
    return problem('invalidUrl');
  }
  if (authorityHasPort(value)) {
    return problem('urlContainsPort');
  }
  // The connection token belongs in secret storage, not in the settings.
  return parsed.searchParams.has('tkn') ? problem('urlContainsToken') : { url: value };
}

function isPort(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 65535;
}

export function readAhpSettings(get: SettingGetter): AhpSettingsResult {
  const problems: AhpSettingProblem[] = [];
  let mode = get(AHP_SETTINGS.connectionMode) ?? DEFAULT_CONNECTION_MODE;
  if (mode !== 'local' && mode !== 'manual') {
    problems.push({ setting: AHP_SETTINGS.connectionMode, kind: 'invalidValue' });
    mode = DEFAULT_CONNECTION_MODE;
  }
  if (mode === 'local') {
    return { settings: { mode: 'local' }, problems };
  }
  const url = readUrl(get(AHP_SETTINGS.url));
  if ('problem' in url) {
    problems.push(url.problem);
  }
  const port = get(AHP_SETTINGS.port);
  if (!isPort(port)) {
    problems.push({ setting: AHP_SETTINGS.port, kind: 'invalidPort' });
  }
  if ('problem' in url || !isPort(port)) {
    return { settings: undefined, problems };
  }
  return { settings: { mode: 'manual', url: url.url, port }, problems };
}

// The WebSocket URL of the `manual` mode, with the port from its own setting.
export function manualEndpointUrl(settings: {
  readonly url: string;
  readonly port: number;
}): string {
  const url = new URL(settings.url);
  url.port = String(settings.port);
  return url.toString();
}
