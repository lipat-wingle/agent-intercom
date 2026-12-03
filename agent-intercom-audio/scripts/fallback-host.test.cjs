const assert = require('node:assert/strict');
const vscode = require('vscode');

// Runs in an extension host that loaded only the package without a target (vscode-test.fallback.mjs).
suite('package without a target', () => {
  test('reports voice as unsupported through the protocol version command', async () => {
    const result = await vscode.commands.executeCommand('agentIntercomAudio.getProtocolVersion');
    assert.deepEqual(result, { protocolVersion: 1, voiceSupported: false });
  });
});
