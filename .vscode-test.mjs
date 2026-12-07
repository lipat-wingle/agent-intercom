import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

const { engines } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// Test against the minimum version allowed by engines.vscode.
const minimumVersion = /^\^(\d+\.\d+\.\d+)$/.exec(engines.vscode)?.[1];
if (!minimumVersion) {
  throw new Error(`engines.vscode must be "^x.y.z", got "${engines.vscode}"`);
}

// A run from a VS Code terminal inherits that VS Code's variables, which send the extension install
// to it and override the display language of the instance under test.
for (const name of [
  'VSCODE_IPC_HOOK_CLI',
  'VSCODE_NLS_CONFIG',
  'VSCODE_L10N_BUNDLE_LOCATION',
  'VSCODE_ESM_ENTRYPOINT',
]) {
  delete process.env[name];
}
// The VS Code CLI otherwise waits for an answer when it runs under WSL.
process.env.DONT_PROMPT_WSL_INSTALL = '1';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

// Read by the CI cache key.
export const version = minimumVersion;

const common = {
  // Load the helper from the repository. The dependency is not on the Marketplace yet.
  extensionDevelopmentPath: [path('.'), path('./agent-intercom-audio')],
  skipExtensionDependencies: true,
  // VS Code shows a display language only when its language pack is installed. A language pack is
  // used from the second start of VS Code after its install, so the `en` run installs it for `ja`.
  installExtensions: ['MS-CEINTL.vscode-language-pack-ja'],
  version,
  mocha: { ui: 'tdd', timeout: 20000 },
};

export default defineConfig([
  {
    ...common,
    label: 'en',
    // Every test outside `ja/`, which needs the Japanese display language.
    files: ['out/test/*.test.js', 'out/test/!(ja)/**/*.test.js'],
    launchArgs: ['--locale=en'],
  },
  {
    ...common,
    label: 'ja',
    files: 'out/test/ja/**/*.test.js',
    extensionDevelopmentPath: [
      ...common.extensionDevelopmentPath,
      path('./test-fixtures/l10n-extension'),
    ],
    launchArgs: ['--locale=ja'],
  },
]);
