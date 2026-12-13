import type { TtsEngine, TtsSpeaker } from './engine';

// Client of the VOICEVOX engine HTTP API: https://voicevox.github.io/voicevox_engine/api/

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
// The largest delay a timer keeps; a larger one fires after 1 ms.
const MAX_REQUEST_TIMEOUT_MS = 2 ** 31 - 1;

export type VoicevoxErrorKind =
  // The engine could not be reached, or it did not answer within the time limit.
  | 'unreachable'
  // The engine answered with a status other than 2xx.
  | 'httpError'
  // The engine answered 2xx with a body that is not what the API defines.
  | 'invalidResponse';

export class VoicevoxError extends Error {
  constructor(
    readonly kind: VoicevoxErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'VoicevoxError';
  }
}

export interface VoicevoxEngineOptions {
  // The engine's base URL, for example `http://127.0.0.1:50021`.
  readonly baseUrl: string;
  // The time limit for each HTTP request, including reading its body, in whole milliseconds.
  // The constructor throws a `RangeError` for a value that is not one.
  readonly requestTimeoutMs?: number;
}

interface VoicevoxStyle {
  readonly name: string;
  readonly id: number;
  // Present in newer engines. Only `talk` styles can be used with `audio_query`.
  readonly type?: string;
}

interface VoicevoxSpeaker {
  readonly name: string;
  readonly styles: readonly VoicevoxStyle[];
}

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStyle(value: unknown): value is VoicevoxStyle {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.id === 'number' &&
    Number.isInteger(value.id) &&
    (value.type === undefined || typeof value.type === 'string')
  );
}

function isSpeaker(value: unknown): value is VoicevoxSpeaker {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    Array.isArray(value.styles) &&
    value.styles.every(isStyle)
  );
}

// A WAV file starts with a RIFF header whose form type is `WAVE`.
function isWav(bytes: Uint8Array): boolean {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  return bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
}

// The reason of a failed `fetch`, which Node reports as `TypeError: fetch failed` with the
// socket error as its cause. When every address of the host fails, such as `localhost` resolving
// to `::1` and `127.0.0.1`, the cause is an `AggregateError` without a message of its own.
function describeFetchFailure(error: unknown): string {
  if (error instanceof Error) {
    const cause: unknown = error.cause;
    if (cause instanceof Error && cause.message) {
      return cause.message;
    }
    if (cause instanceof AggregateError) {
      const messages = cause.errors
        .map((item: unknown) => (item instanceof Error ? item.message : ''))
        .filter((message) => message !== '');
      if (messages.length > 0) {
        return messages.join('; ');
      }
    }
    return error.message;
  }
  return String(error);
}

// The reason in an error response: VOICEVOX sends `{"detail": ...}`, where `detail` is a string
// or, for a validation error (422), a list of objects with a `msg`.
function describeErrorBody(body: string): string | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    const text = body.trim();
    return text ? text : undefined;
  }
  if (!isRecord(parsed)) {
    return undefined;
  }
  const detail = parsed.detail;
  if (typeof detail === 'string') {
    return detail;
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => (isRecord(item) && typeof item.msg === 'string' ? item.msg : undefined))
      .filter((msg): msg is string => msg !== undefined);
    return messages.length > 0 ? messages.join('; ') : undefined;
  }
  return undefined;
}

export class VoicevoxEngine implements TtsEngine {
  private readonly baseUrl: URL;
  private readonly requestTimeoutMs: number;

  constructor(options: VoicevoxEngineOptions) {
    this.baseUrl = new URL(options.baseUrl);
    const requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    if (
      !Number.isInteger(requestTimeoutMs) ||
      requestTimeoutMs <= 0 ||
      requestTimeoutMs > MAX_REQUEST_TIMEOUT_MS
    ) {
      throw new RangeError(
        `requestTimeoutMs must be a whole number from 1 to ${MAX_REQUEST_TIMEOUT_MS}, got ${requestTimeoutMs}`,
      );
    }
    this.requestTimeoutMs = requestTimeoutMs;
  }

  async listSpeakers(): Promise<readonly TtsSpeaker[]> {
    const body: unknown = await this.requestJson('GET', '/speakers');
    if (!Array.isArray(body) || !body.every(isSpeaker)) {
      throw new VoicevoxError('invalidResponse', 'VOICEVOX returned an invalid speaker list');
    }
    return body.flatMap((speaker) =>
      speaker.styles
        .filter((style) => style.type === undefined || style.type === 'talk')
        .map((style) => ({ id: String(style.id), name: `${speaker.name} (${style.name})` })),
    );
  }

  async synthesize(text: string, speakerId: string, signal?: AbortSignal): Promise<Uint8Array> {
    const query: unknown = await this.requestJson(
      'POST',
      '/audio_query',
      { text, speaker: speakerId },
      undefined,
      signal,
    );
    if (!isRecord(query)) {
      throw new VoicevoxError('invalidResponse', 'VOICEVOX returned an invalid audio query');
    }
    return this.request(
      'POST',
      '/synthesis',
      { speaker: speakerId },
      JSON.stringify(query),
      signal,
      async (res) => {
        const audio = new Uint8Array(await res.arrayBuffer());
        if (!isWav(audio)) {
          throw new VoicevoxError(
            'invalidResponse',
            'VOICEVOX returned audio from /synthesis that is not WAV',
          );
        }
        return audio;
      },
    );
  }

  async testConnection(): Promise<void> {
    await this.requestJson('GET', '/version');
  }

  private requestJson(
    method: string,
    path: string,
    params?: Record<string, string>,
    body?: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    return this.request(method, path, params, body, signal, async (res) => {
      const text = await res.text();
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new VoicevoxError('invalidResponse', `VOICEVOX returned invalid JSON from ${path}`);
      }
    });
  }

  // Sends one request and reads its body with `read`. Rejects with `AbortError` when `signal`
  // aborts at any point, and with `VoicevoxError` on every other failure, including the time limit.
  private async request<T>(
    method: string,
    path: string,
    params: Record<string, string> | undefined,
    body: string | undefined,
    signal: AbortSignal | undefined,
    read: (response: Response) => Promise<T>,
  ): Promise<T> {
    if (signal?.aborted) {
      throw abortError();
    }
    const timeout = AbortSignal.timeout(this.requestTimeoutMs);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const fail = (error: unknown, stage: 'send' | 'read'): never => {
      if (signal?.aborted) {
        throw abortError();
      }
      if (error instanceof VoicevoxError) {
        throw error;
      }
      if (timeout.aborted) {
        throw new VoicevoxError(
          'unreachable',
          `VOICEVOX did not answer ${path} within ${this.requestTimeoutMs} ms`,
        );
      }
      const reason = describeFetchFailure(error);
      throw new VoicevoxError(
        'unreachable',
        stage === 'send'
          ? `Cannot reach VOICEVOX at ${this.describeBaseUrl()}: ${reason}`
          : `VOICEVOX response from ${path} was interrupted: ${reason}`,
      );
    };

    let response: Response;
    try {
      // Resolved here so that a base URL that is not an HTTP URL rejects like an unreachable engine.
      const url = new URL(path.replace(/^\//, ''), this.withTrailingSlash());
      if (params) {
        url.search = new URLSearchParams(params).toString();
      }
      response = await fetch(url, {
        method,
        body,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        signal: combined,
      });
    } catch (error) {
      return fail(error, 'send');
    }
    try {
      if (!response.ok) {
        // The engine did answer with this status, so a body that cannot be read only loses the
        // detail. An abort still wins, because `fail` checks `signal` first.
        const detail = describeErrorBody(await response.text().catch(() => ''));
        throw new VoicevoxError(
          'httpError',
          `VOICEVOX returned HTTP ${response.status} from ${path}` + (detail ? `: ${detail}` : ''),
          response.status,
        );
      }
      return await read(response);
    } catch (error) {
      return fail(error, 'read');
    }
  }

  // The origin of the base URL, or the whole URL for a scheme without an origin, such as the
  // `localhost:` of an address given without its scheme.
  private describeBaseUrl(): string {
    return this.baseUrl.origin === 'null' ? this.baseUrl.href : this.baseUrl.origin;
  }

  // A base URL with a path, such as a reverse proxy prefix, keeps it when endpoint paths are resolved.
  private withTrailingSlash(): URL {
    const url = new URL(this.baseUrl);
    if (!url.pathname.endsWith('/')) {
      url.pathname += '/';
    }
    return url;
  }
}
