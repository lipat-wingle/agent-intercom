const assert = require('node:assert/strict');
const { join } = require('node:path');
const vscode = require('vscode');

// Runs in an extension host that loaded only the package without a target (vscode-test.fallback.mjs).
suite('package without a target', () => {
  test('reports voice as unsupported through the protocol version command', async () => {
    // The protocol version the package itself was built with, so that raising it needs no change here.
    const helper = vscode.extensions.getExtension('lipatworks.agent-intercom-audio');
    assert.ok(helper, 'the helper is not loaded');
    const { PROTOCOL_VERSION } = require(join(helper.extensionPath, 'out', 'protocol.js'));
    const result = await vscode.commands.executeCommand('agentIntercomAudio.getProtocolVersion');
    assert.deepEqual(result, { protocolVersion: PROTOCOL_VERSION, voiceSupported: false });
  });
});
