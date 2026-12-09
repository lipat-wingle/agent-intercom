import * as assert from 'assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';

// Runs in the `ja` configuration of .vscode-test.mjs, whose display language is Japanese.

type LocalizedText = string | { value: string };

function text(value: LocalizedText): string {
  return typeof value === 'string' ? value : value.value;
}

function nls(extension: vscode.Extension<unknown>): Record<string, string> {
  return JSON.parse(
    readFileSync(join(extension.extensionPath, 'package.nls.ja.json'), 'utf8'),
  ) as Record<string, string>;
}

function fixture(): vscode.Extension<{ translated: string; untranslated: string }> {
  const extension = vscode.extensions.getExtension<{ translated: string; untranslated: string }>(
    'lipatworks.agent-intercom-l10n-fixture',
  );
  assert.ok(extension, 'fixture extension not found');
  return extension;
}

suite('Localization (ja)', () => {
  test('runs with Japanese as the display language', () => {
    assert.strictEqual(
      vscode.env.language,
      'ja',
      'VS Code uses a language pack from its second start after the install. Run the `en` ' +
        'configuration first, or run this configuration again.',
    );
  });

  test('translates the manifest of agent-intercom', () => {
    const extension = vscode.extensions.getExtension('lipatworks.agent-intercom');
    assert.ok(extension, 'extension not found');
    const ja = nls(extension);
    assert.strictEqual(extension.packageJSON.description, ja['description']);
    const commands = extension.packageJSON.contributes.commands as {
      command: string;
      title: LocalizedText;
    }[];
    for (const command of commands) {
      const key = `command.${command.command.slice('agentIntercom.'.length)}`;
      assert.strictEqual(text(command.title), ja[key], key);
    }
    const properties = extension.packageJSON.contributes.configuration.properties as Record<
      string,
      { markdownDescription: LocalizedText }
    >;
    for (const [name, property] of Object.entries(properties)) {
      const key = `config.${name.slice('agentIntercom.'.length)}`;
      assert.strictEqual(text(property.markdownDescription), ja[key], key);
    }
  });

  test('translates runtime strings of agent-intercom', async () => {
    await vscode.extensions.getExtension('lipatworks.agent-intercom')?.activate();
    assert.strictEqual(
      vscode.l10n.t('Connected to the agent host.'),
      'エージェントホストに接続しました。',
    );
    assert.strictEqual(
      vscode.l10n.t('Could not connect to the agent host: {0}', 'x'),
      'エージェントホストに接続できませんでした: x',
    );
  });

  test('translates the manifest of agent-intercom-audio', () => {
    const extension = vscode.extensions.getExtension('lipatworks.agent-intercom-audio');
    assert.ok(extension, 'extension not found');
    const ja = nls(extension);
    assert.strictEqual(extension.packageJSON.description, ja['description']);
    const commands = extension.packageJSON.contributes.commands as { title: LocalizedText }[];
    assert.deepStrictEqual(
      commands.map((c) => text(c.title)),
      [ja['command.getProtocolVersion']],
    );
  });

  test('translates command titles and falls back to English for a missing key', () => {
    const commands = fixture().packageJSON.contributes.commands as {
      command: string;
      title: LocalizedText;
    }[];
    const titles = new Map(commands.map((c) => [c.command, text(c.title)]));
    assert.strictEqual(titles.get('agentIntercomL10nFixture.translated'), '翻訳済みのコマンド');
    assert.strictEqual(titles.get('agentIntercomL10nFixture.untranslated'), 'Untranslated command');
  });

  test('translates setting descriptions and falls back to English for a missing key', () => {
    const properties = fixture().packageJSON.contributes.configuration.properties as Record<
      string,
      { description: LocalizedText }
    >;
    assert.strictEqual(
      text(properties['agentIntercomL10nFixture.translated']!.description),
      '翻訳済みの設定',
    );
    assert.strictEqual(
      text(properties['agentIntercomL10nFixture.untranslated']!.description),
      'Untranslated setting',
    );
  });

  test('translates runtime strings and falls back to English for a missing key', async () => {
    const strings = await fixture().activate();
    assert.strictEqual(strings.translated, '翻訳済みのメッセージ');
    assert.strictEqual(strings.untranslated, 'Untranslated message x');
  });
});
