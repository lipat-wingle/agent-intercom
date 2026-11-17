import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

const { engines } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
// Test against the minimum version allowed by engines.vscode.
const minimumVersion = /^\^(\d+\.\d+\.\d+)$/.exec(engines.vscode)?.[1];
if (!minimumVersion) {
  throw new Error(`engines.vscode must be "^x.y.z", got "${engines.vscode}"`);
}

export default defineConfig({
  files: 'out/test/**/*.test.js',
  version: minimumVersion,
  mocha: { ui: 'tdd', timeout: 20000 },
});
