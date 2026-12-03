import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import process from 'node:process';
import { defineConfig } from '@vscode/test-cli';

// Loads the extracted package without a target (HELPER_DIR, the `extension` directory of the
// extracted VSIX) in an extension host and runs scripts/fallback-host.test.cjs there.
const { engines } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);
// Test against the minimum version allowed by engines.vscode, as .vscode-test.mjs does.
const minimumVersion = /^\^(\d+\.\d+\.\d+)$/.exec(engines.vscode)?.[1];
if (!minimumVersion) {
  throw new Error(`engines.vscode must be "^x.y.z", got "${engines.vscode}"`);
}
const helperDirectory = process.env.HELPER_DIR;
if (helperDirectory === undefined) {
  throw new Error('Set HELPER_DIR to the extracted extension directory');
}

export default defineConfig({
  files: fileURLToPath(new URL('./fallback-host.test.cjs', import.meta.url)),
  extensionDevelopmentPath: helperDirectory,
  skipExtensionDependencies: true,
  version: minimumVersion,
  mocha: { ui: 'tdd', timeout: 20000 },
});
