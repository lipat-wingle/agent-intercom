import * as assert from 'assert';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { VoicevoxEngine, VoicevoxError } from '../../tts/voicevox';

interface ReceivedRequest {
  readonly method: string;
  readonly pathname: string;
  readonly params: URLSearchParams;
  readonly contentType: string | undefined;
  readonly body: string;
}

type Handler = (request: ReceivedRequest, response: http.ServerResponse) => void;

// A stand-in for the VOICEVOX engine that records each request and answers with `handler`.
class StubVoicevox {
  private constructor(
    private readonly server: http.Server,
    readonly baseUrl: string,
    readonly requests: ReceivedRequest[],
  ) {}

  static async start(handler: Handler): Promise<StubVoicevox> {
    const requests: ReceivedRequest[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const received: ReceivedRequest = {
          method: req.method ?? '',
          pathname: url.pathname,
          params: url.searchParams,
          contentType: req.headers['content-type'],
          body: Buffer.concat(chunks).toString('utf8'),
        };
        requests.push(received);
        handler(received, res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return new StubVoicevox(server, `http://127.0.0.1:${port}`, requests);
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}

function sendJson(response: http.ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

// A port that refuses connections: one that was just listened on and closed.
async function closedPort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

async function expectVoicevoxError(
  promise: Promise<unknown>,
  kind: VoicevoxError['kind'],
): Promise<VoicevoxError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof VoicevoxError, String(error));
    assert.strictEqual(error.kind, kind, error.message);
    assert.ok(error.message.includes('VOICEVOX'), error.message);
    return error;
  }
  assert.fail('expected a VoicevoxError');
}

async function expectAbortError(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof DOMException, String(error));
    assert.strictEqual(error.name, 'AbortError');
    return;
  }
  assert.fail('expected an AbortError');
}

const AUDIO_QUERY = {
  accent_phrases: [],
  speedScale: 1,
  pitchScale: 0,
  intonationScale: 1,
  volumeScale: 1,
  prePhonemeLength: 0.1,
  postPhonemeLength: 0.1,
  outputSamplingRate: 24000,
  outputStereo: false,
  kana: 'コンニチワ',
};

// A RIFF/WAVE header followed by bytes that are not valid UTF-8, to show the body is kept as bytes.
const WAV = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x0c, 0x00, 0x00, 0x00]),
  Buffer.from('WAVE'),
  Buffer.from([0x00, 0xff, 0x10, 0x80]),
]);

suite('VOICEVOX engine', () => {
  let stub: StubVoicevox | undefined;

  teardown(async () => {
    await stub?.stop();
    stub = undefined;
  });

  suite('constructor', () => {
    test('rejects a time limit that is not a positive whole number of milliseconds', () => {
      for (const requestTimeoutMs of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 31]) {
        assert.throws(
          () => new VoicevoxEngine({ baseUrl: 'http://127.0.0.1:50021', requestTimeoutMs }),
          RangeError,
          String(requestTimeoutMs),
        );
      }
    });
  });

  suite('listSpeakers', () => {
    test('returns one speaker per talk style with the style ID', async () => {
      stub = await StubVoicevox.start((_req, res) =>
        sendJson(res, 200, [
          {
            name: '四国めたん',
            speaker_uuid: '7ffcb7ce-00ec-4bdc-82cd-45a8889e43ff',
            styles: [
              { name: 'ノーマル', id: 2, type: 'talk' },
              { name: 'あまあま', id: 0, type: 'talk' },
            ],
            version: '0.15.0',
          },
          {
            name: 'ずんだもん',
            speaker_uuid: '388f246b-8c41-4ac1-8e2d-5d79f3ff56d9',
            // Engines before `type` was added list styles without it.
            styles: [{ name: 'ノーマル', id: 3 }],
            version: '0.15.0',
          },
          {
            name: 'Singer',
            speaker_uuid: '00000000-0000-0000-0000-000000000000',
            styles: [
              { name: 'Sing', id: 3000, type: 'sing' },
              { name: 'Teacher', id: 6000, type: 'singing_teacher' },
            ],
            version: '0.15.0',
          },
        ]),
      );
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const speakers = await engine.listSpeakers();

      assert.deepStrictEqual(speakers, [
        { id: '2', name: '四国めたん (ノーマル)' },
        { id: '0', name: '四国めたん (あまあま)' },
        { id: '3', name: 'ずんだもん (ノーマル)' },
      ]);
      assert.strictEqual(stub.requests.length, 1);
      assert.strictEqual(stub.requests[0]?.method, 'GET');
      assert.strictEqual(stub.requests[0]?.pathname, '/speakers');
    });

    test('rejects a body that is not a speaker list', async () => {
      stub = await StubVoicevox.start((_req, res) =>
        sendJson(res, 200, [{ name: 'No styles', speaker_uuid: 'x' }]),
      );
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      await expectVoicevoxError(engine.listSpeakers(), 'invalidResponse');
    });

    test('rejects a body that is not JSON', async () => {
      stub = await StubVoicevox.start((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html></html>');
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      await expectVoicevoxError(engine.listSpeakers(), 'invalidResponse');
    });

    test('rejects when the engine cannot be reached', async () => {
      const engine = new VoicevoxEngine({ baseUrl: `http://127.0.0.1:${await closedPort()}` });

      const error = await expectVoicevoxError(engine.listSpeakers(), 'unreachable');
      assert.ok(error.message.includes('ECONNREFUSED'), error.message);
    });
  });

  suite('synthesize', () => {
    test('sends the audio query from audio_query to synthesis and returns the WAV bytes', async () => {
      stub = await StubVoicevox.start((req, res) => {
        if (req.pathname === '/audio_query') {
          sendJson(res, 200, AUDIO_QUERY);
        } else if (req.pathname === '/synthesis') {
          res.writeHead(200, { 'Content-Type': 'audio/wav' });
          res.end(WAV);
        } else {
          sendJson(res, 404, { detail: 'Not Found' });
        }
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });
      const text = 'こんにちは、世界 & ?=#';

      const audio = await engine.synthesize(text, '3');

      assert.ok(audio instanceof Uint8Array);
      assert.deepStrictEqual(Buffer.from(audio), WAV);
      assert.strictEqual(stub.requests.length, 2);
      const [query, synthesis] = stub.requests;
      assert.strictEqual(query?.method, 'POST');
      assert.strictEqual(query?.pathname, '/audio_query');
      assert.strictEqual(query?.params.get('text'), text);
      assert.strictEqual(query?.params.get('speaker'), '3');
      assert.strictEqual(synthesis?.method, 'POST');
      assert.strictEqual(synthesis?.pathname, '/synthesis');
      assert.strictEqual(synthesis?.params.get('speaker'), '3');
      assert.strictEqual(synthesis?.contentType, 'application/json');
      assert.deepStrictEqual(JSON.parse(synthesis?.body ?? ''), AUDIO_QUERY);
    });

    test('keeps the path of a base URL', async () => {
      stub = await StubVoicevox.start((req, res) => {
        if (req.pathname === '/voicevox/audio_query') {
          sendJson(res, 200, AUDIO_QUERY);
        } else if (req.pathname === '/voicevox/synthesis') {
          res.writeHead(200, { 'Content-Type': 'audio/wav' });
          res.end(WAV);
        } else {
          sendJson(res, 404, { detail: 'Not Found' });
        }
      });
      const engine = new VoicevoxEngine({ baseUrl: `${stub.baseUrl}/voicevox` });

      const audio = await engine.synthesize('a', '1');

      assert.deepStrictEqual(Buffer.from(audio), WAV);
    });

    test('rejects with the reason of a validation error', async () => {
      stub = await StubVoicevox.start((_req, res) =>
        sendJson(res, 422, {
          detail: [
            { loc: ['query', 'speaker'], msg: 'value is not a valid integer', type: 'type_error' },
          ],
        }),
      );
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const error = await expectVoicevoxError(engine.synthesize('a', 'x'), 'httpError');
      assert.strictEqual(error.status, 422);
      assert.ok(error.message.includes('value is not a valid integer'), error.message);
      assert.strictEqual(stub.requests.length, 1);
    });

    test('rejects when synthesis returns a server error', async () => {
      stub = await StubVoicevox.start((req, res) => {
        if (req.pathname === '/audio_query') {
          sendJson(res, 200, AUDIO_QUERY);
        } else {
          sendJson(res, 500, { detail: 'Internal Server Error' });
        }
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const error = await expectVoicevoxError(engine.synthesize('a', '1'), 'httpError');
      assert.strictEqual(error.status, 500);
      assert.ok(error.message.includes('/synthesis'), error.message);
      assert.ok(error.message.includes('Internal Server Error'), error.message);
    });

    test('rejects synthesis audio that is not WAV', async () => {
      stub = await StubVoicevox.start((req, res) => {
        if (req.pathname === '/audio_query') {
          sendJson(res, 200, AUDIO_QUERY);
        } else {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html>Sign in</html>');
        }
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const error = await expectVoicevoxError(engine.synthesize('a', '1'), 'invalidResponse');
      assert.ok(error.message.includes('/synthesis'), error.message);
    });

    test('rejects an audio query that is not an object', async () => {
      stub = await StubVoicevox.start((_req, res) => sendJson(res, 200, 'query'));
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      await expectVoicevoxError(engine.synthesize('a', '1'), 'invalidResponse');
      assert.strictEqual(stub.requests.length, 1);
    });

    test('rejects when the engine cannot be reached', async () => {
      const engine = new VoicevoxEngine({ baseUrl: `http://127.0.0.1:${await closedPort()}` });

      await expectVoicevoxError(engine.synthesize('a', '1'), 'unreachable');
    });

    test('rejects as unreachable when the base URL is not an HTTP URL', async () => {
      // An address without its scheme parses as a URL with the scheme `localhost:`.
      const engine = new VoicevoxEngine({ baseUrl: 'localhost:50021' });

      const error = await expectVoicevoxError(engine.synthesize('a', '1'), 'unreachable');
      assert.ok(error.message.includes('localhost:50021'), error.message);
    });

    test('rejects as unreachable when the engine does not answer in time', async () => {
      stub = await StubVoicevox.start(() => {
        // Never answer.
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl, requestTimeoutMs: 100 });

      const error = await expectVoicevoxError(engine.synthesize('a', '1'), 'unreachable');
      assert.ok(error.message.includes('100 ms'), error.message);
    });

    test('rejects with AbortError without a request when already aborted', async () => {
      stub = await StubVoicevox.start((_req, res) => sendJson(res, 200, AUDIO_QUERY));
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });
      const controller = new AbortController();
      controller.abort();

      await expectAbortError(engine.synthesize('a', '1', controller.signal));
      assert.strictEqual(stub.requests.length, 0);
    });

    test('rejects with AbortError when aborted while a request is pending', async () => {
      const controller = new AbortController();
      stub = await StubVoicevox.start(() => {
        // Never answer.
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const pending = engine.synthesize('a', '1', controller.signal);
      while (stub.requests.length === 0) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      // A reason other than AbortError still rejects with AbortError.
      controller.abort(new Error('stop'));

      await expectAbortError(pending);
    });

    test('rejects with AbortError when aborted while the audio is read', async () => {
      const controller = new AbortController();
      stub = await StubVoicevox.start((req, res) => {
        if (req.pathname === '/audio_query') {
          sendJson(res, 200, AUDIO_QUERY);
        } else {
          res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': '1000' });
          res.write(WAV, () => setTimeout(() => controller.abort(new Error('stop')), 20));
        }
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      await expectAbortError(engine.synthesize('a', '1', controller.signal));
    });

    test('rejects with AbortError instead of an engine error once aborted', async () => {
      const controller = new AbortController();
      stub = await StubVoicevox.start((_req, res) => {
        controller.abort();
        sendJson(res, 500, { detail: 'Internal Server Error' });
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      await expectAbortError(engine.synthesize('a', '1', controller.signal));
    });
  });

  suite('testConnection', () => {
    test('resolves when the engine answers', async () => {
      stub = await StubVoicevox.start((_req, res) => sendJson(res, 200, '0.15.0'));
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      await engine.testConnection();

      assert.strictEqual(stub.requests[0]?.method, 'GET');
      assert.strictEqual(stub.requests[0]?.pathname, '/version');
    });

    test('rejects with the status when the engine answers with an error', async () => {
      stub = await StubVoicevox.start((_req, res) => {
        res.writeHead(503);
        res.end();
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const error = await expectVoicevoxError(engine.testConnection(), 'httpError');
      assert.ok(error.message.includes('503'), error.message);
    });

    test('rejects with the status when the error body is cut off', async () => {
      stub = await StubVoicevox.start((_req, res) => {
        res.writeHead(500, { 'Content-Type': 'application/json', 'Content-Length': '100' });
        res.write('{"detail', () => res.destroy());
      });
      const engine = new VoicevoxEngine({ baseUrl: stub.baseUrl });

      const error = await expectVoicevoxError(engine.testConnection(), 'httpError');
      assert.strictEqual(error.status, 500);
    });

    test('rejects with the reason when the engine cannot be reached', async () => {
      const engine = new VoicevoxEngine({ baseUrl: `http://127.0.0.1:${await closedPort()}` });

      const error = await expectVoicevoxError(engine.testConnection(), 'unreachable');
      assert.ok(error.message.includes('ECONNREFUSED'), error.message);
    });

    test('rejects with the reason when every address of the host refuses', async () => {
      // Node reports this, for example for `localhost` resolving to `::1` and `127.0.0.1`, as an
      // `AggregateError` without a message of its own.
      const refused = Object.assign(
        new AggregateError(
          [
            new Error('connect ECONNREFUSED ::1:50021'),
            new Error('connect ECONNREFUSED 127.0.0.1:50021'),
          ],
          '',
        ),
        { code: 'ECONNREFUSED' },
      );
      const originalFetch = globalThis.fetch;
      globalThis.fetch = () => Promise.reject(new TypeError('fetch failed', { cause: refused }));
      try {
        const engine = new VoicevoxEngine({ baseUrl: 'http://localhost:50021' });

        const error = await expectVoicevoxError(engine.testConnection(), 'unreachable');
        assert.ok(error.message.includes('connect ECONNREFUSED ::1:50021'), error.message);
        assert.ok(error.message.includes('connect ECONNREFUSED 127.0.0.1:50021'), error.message);
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });
});
