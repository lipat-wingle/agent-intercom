// Fixture for src/test/ja/l10n.test.ts. vscode.l10n reads the bundle of the extension that calls
// it, so the strings are resolved here and returned to the test.
const vscode = require('vscode');

exports.activate = () => ({
  translated: vscode.l10n.t('Translated message'),
  untranslated: vscode.l10n.t('Untranslated message {0}', 'x'),
});
