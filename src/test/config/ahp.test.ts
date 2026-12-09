import * as assert from 'assert';
import { AHP_SETTINGS, manualEndpointUrl, readAhpSettings } from '../../config';

function settings(values: Record<string, unknown>) {
  return (key: string) => values[key];
}

function manual(url: unknown, port: unknown) {
  return readAhpSettings(
    settings({
      [AHP_SETTINGS.connectionMode]: 'manual',
      [AHP_SETTINGS.url]: url,
      [AHP_SETTINGS.port]: port,
    }),
  );
}

suite('AHP settings', () => {
  test('defaults to the local mode', () => {
    assert.deepStrictEqual(readAhpSettings(settings({})), {
      settings: { mode: 'local' },
      problems: [],
    });
  });

  test('does not read or report the URL and port in the local mode', () => {
    const read: string[] = [];
    const result = readAhpSettings((key) => {
      read.push(key);
      return {
        [AHP_SETTINGS.connectionMode]: 'local',
        [AHP_SETTINGS.url]: 'http://host:1/',
        [AHP_SETTINGS.port]: 70000,
      }[key];
    });
    assert.deepStrictEqual(result, { settings: { mode: 'local' }, problems: [] });
    assert.deepStrictEqual(read, [AHP_SETTINGS.connectionMode]);
  });

  test('falls back to the local mode with an error for an invalid connection mode', () => {
    assert.deepStrictEqual(readAhpSettings(settings({ [AHP_SETTINGS.connectionMode]: 'remote' })), {
      settings: { mode: 'local' },
      problems: [{ setting: AHP_SETTINGS.connectionMode, kind: 'invalidValue' }],
    });
  });

  test('reads a valid manual configuration', () => {
    for (const url of [
      'ws://host',
      'wss://host/ahp',
      'WS://host/',
      'ws://[::1]/ahp',
      'ws://user@host/',
      // `URL` reads a backslash as a path separator, so `:v2` is in the path, not a port.
      'ws://host\\ahp:v2',
    ]) {
      assert.deepStrictEqual(manual(url, 8080), {
        settings: { mode: 'manual', url, port: 8080 },
        problems: [],
      });
    }
  });

  test('reports a malformed URL scheme in the manual mode', () => {
    for (const url of ['http://host', 'host:8080', 'ws:/host', '']) {
      assert.deepStrictEqual(
        manual(url, 8080),
        {
          settings: undefined,
          problems: [{ setting: AHP_SETTINGS.url, kind: 'unsupportedScheme' }],
        },
        url,
      );
    }
  });

  test('reports a URL that cannot be parsed in the manual mode', () => {
    // `ws` refuses a URL with a fragment.
    for (const url of ['ws://', 'ws://host name/', 'ws://host/#a', 42]) {
      assert.deepStrictEqual(
        manual(url, 8080),
        { settings: undefined, problems: [{ setting: AHP_SETTINGS.url, kind: 'invalidUrl' }] },
        String(url),
      );
    }
  });

  test('reports a URL containing a port in the manual mode, including a default port', () => {
    for (const url of [
      'ws://host:8080/ahp',
      'ws://host:80/',
      'wss://host:443',
      'ws://host:/',
      'ws://[::1]:8080/',
      'ws://user:secret@host:8080/',
    ]) {
      assert.deepStrictEqual(
        manual(url, 8080),
        { settings: undefined, problems: [{ setting: AHP_SETTINGS.url, kind: 'urlContainsPort' }] },
        url,
      );
    }
  });

  test('reports a URL containing a connection token in the manual mode', () => {
    for (const url of ['ws://host/?tkn=secret', 'ws://host/ahp?a=1&tkn=']) {
      assert.deepStrictEqual(
        manual(url, 8080),
        {
          settings: undefined,
          problems: [{ setting: AHP_SETTINGS.url, kind: 'urlContainsToken' }],
        },
        url,
      );
    }
  });

  test('reports AHP port 70000 and other invalid ports in the manual mode', () => {
    for (const port of [70000, 0, -1, 80.5, '8080', undefined]) {
      assert.deepStrictEqual(
        manual('ws://host', port),
        { settings: undefined, problems: [{ setting: AHP_SETTINGS.port, kind: 'invalidPort' }] },
        String(port),
      );
    }
  });

  test('reports both an invalid URL and an invalid port', () => {
    assert.deepStrictEqual(manual('http://host', 70000), {
      settings: undefined,
      problems: [
        { setting: AHP_SETTINGS.url, kind: 'unsupportedScheme' },
        { setting: AHP_SETTINGS.port, kind: 'invalidPort' },
      ],
    });
  });

  test('never puts the URL value in a problem', () => {
    const result = manual('http://host/?tkn=secret', 8080);
    assert.ok(!JSON.stringify(result).includes('secret'));
  });

  test('builds the endpoint URL with the port setting', () => {
    assert.strictEqual(
      manualEndpointUrl({ url: 'ws://host/ahp', port: 8080 }),
      'ws://host:8080/ahp',
    );
    assert.strictEqual(manualEndpointUrl({ url: 'wss://host', port: 9000 }), 'wss://host:9000/');
  });
});
