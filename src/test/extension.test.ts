import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension', () => {
  test('loads and activates the extension', async () => {
    const extension = vscode.extensions.getExtension('lipatworks.agent-intercom');
    assert.ok(extension, 'extension not found');
    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });
});
