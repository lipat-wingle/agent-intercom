import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
  files: 'out/test/**/*.test.js',
  // Test against the minimum version allowed by engines.vscode in package.json.
  version: '1.100.0',
  mocha: { ui: 'tdd', timeout: 20000 },
});
