import * as assert from 'assert';
import * as vscode from 'vscode';
import {
  EXPECTED_HELPER_PROTOCOL_VERSION,
  HELPER_PROTOCOL_VERSION_COMMAND,
  checkHelperProtocol,
} from '../stt/helper';

suite('Helper protocol check', () => {
  test('accepts a matching version', async () => {
    const result = await checkHelperProtocol(async (command) => {
      assert.strictEqual(command, HELPER_PROTOCOL_VERSION_COMMAND);
      return { protocolVersion: EXPECTED_HELPER_PROTOCOL_VERSION, voiceSupported: true };
    });
    assert.deepStrictEqual(result, { status: 'ok' });
  });

  test('reports a mismatched version', async () => {
    const result = await checkHelperProtocol(async () => ({
      protocolVersion: EXPECTED_HELPER_PROTOCOL_VERSION + 1,
      voiceSupported: true,
    }));
    assert.deepStrictEqual(result, { status: 'versionMismatch' });
  });

  test('reports a mismatch before an unsupported platform', async () => {
    const result = await checkHelperProtocol(async () => ({
      protocolVersion: EXPECTED_HELPER_PROTOCOL_VERSION + 1,
      voiceSupported: false,
    }));
    assert.deepStrictEqual(result, { status: 'versionMismatch' });
  });

  test('reports an unsupported platform', async () => {
    const result = await checkHelperProtocol(async () => ({
      protocolVersion: EXPECTED_HELPER_PROTOCOL_VERSION,
      voiceSupported: false,
    }));
    assert.deepStrictEqual(result, { status: 'unsupportedPlatform' });
  });

  test('reports a mismatch when the helper fails or answers in an unknown format', async () => {
    for (const answer of [
      undefined,
      null,
      1,
      'x',
      {},
      { protocolVersion: EXPECTED_HELPER_PROTOCOL_VERSION },
    ]) {
      const result = await checkHelperProtocol(async () => answer);
      assert.deepStrictEqual(result, { status: 'versionMismatch' }, JSON.stringify(answer));
    }
    const thrown = await checkHelperProtocol(async () => {
      throw new Error('command not found');
    });
    assert.deepStrictEqual(thrown, { status: 'versionMismatch' });
  });

  test('matches the installed helper', async () => {
    const helper = vscode.extensions.getExtension('lipatworks.agent-intercom-audio');
    assert.ok(helper, 'helper extension not found');
    const result = await checkHelperProtocol((command) => vscode.commands.executeCommand(command));
    assert.notDeepStrictEqual(result, { status: 'versionMismatch' });
  });
});
