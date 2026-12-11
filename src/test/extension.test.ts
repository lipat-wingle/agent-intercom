import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension', () => {
  test('loads and activates the extension', async () => {
    const extension = vscode.extensions.getExtension('lipatworks.agent-intercom');
    assert.ok(extension, 'extension not found');
    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });

  test('registers the connection commands', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const command of [
      'agentIntercom.connect',
      'agentIntercom.createChannel',
      'agentIntercom.resumeChannel',
      'agentIntercom.disconnect',
      'agentIntercom.testAhpConnection',
      'agentIntercom.setConnectionToken',
      'agentIntercom.clearConnectionToken',
    ]) {
      assert.ok(commands.includes(command), command);
    }
  });

  test('declares the AHP settings with defaults and validation', () => {
    const extension = vscode.extensions.getExtension('lipatworks.agent-intercom');
    assert.ok(extension, 'extension not found');
    const properties = extension.packageJSON.contributes.configuration.properties as Record<
      string,
      Record<string, unknown>
    >;
    assert.deepStrictEqual(properties['agentIntercom.ahp.connectionMode']?.enum, [
      'local',
      'manual',
    ]);
    assert.strictEqual(properties['agentIntercom.ahp.port']?.minimum, 1);
    assert.strictEqual(properties['agentIntercom.ahp.port']?.maximum, 65535);
    assert.strictEqual(properties['agentIntercom.ahp.url']?.pattern, '^[wW][sS][sS]?://');
    // A workspace must not send the stored connection token to another host.
    for (const key of ['connectionMode', 'url', 'port']) {
      assert.strictEqual(properties[`agentIntercom.ahp.${key}`]?.scope, 'machine', key);
    }
    const config = vscode.workspace.getConfiguration('agentIntercom.ahp');
    assert.strictEqual(config.inspect('connectionMode')?.defaultValue, 'local');
    assert.strictEqual(config.inspect('url')?.defaultValue, 'ws://localhost');
    assert.strictEqual(config.inspect('port')?.defaultValue, 8080);
  });
});
