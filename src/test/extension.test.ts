import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension', () => {
  test('拡張が読み込まれて有効化される', async () => {
    const extension = vscode.extensions.getExtension('local.agent-intercom');
    assert.ok(extension, '拡張が見つからない');
    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });
});
