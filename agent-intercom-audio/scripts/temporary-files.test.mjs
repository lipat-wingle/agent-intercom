import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// The other script tests create temporary directories. Run them with their own temporary directory
// and check that they leave nothing in it.
test('the script tests remove the temporary directories they create', (t) => {
  const temporary = mkdtempSync(join(tmpdir(), 'script-tests-'));
  t.after(() => rmSync(temporary, { recursive: true, force: true }));
  const scripts = fileURLToPath(new URL('.', import.meta.url));
  const files = readdirSync(scripts)
    .filter((name) => name.endsWith('.test.mjs') && name !== 'temporary-files.test.mjs')
    .map((name) => join(scripts, name));
  // Without NODE_TEST_CONTEXT, which the outer runner sets, the inner runner runs the files itself.
  const environment = { ...process.env };
  delete environment.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ['--test', ...files], {
    encoding: 'utf8',
    env: { ...environment, TMPDIR: temporary, TMP: temporary, TEMP: temporary },
  });
  assert.match(result.stdout, /pass [1-9]/, result.stdout);
  assert.equal(result.status, 0, result.stdout);
  assert.deepEqual(readdirSync(temporary), []);
});
