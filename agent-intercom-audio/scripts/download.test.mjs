import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { downloadVerified, sha256Of } from './download.mjs';

async function withServer(body, run) {
  let requests = 0;
  const server = createServer((_request, response) => {
    requests++;
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}/file`, () => requests);
  } finally {
    server.close();
  }
}

// A destination in a new temporary directory that is removed after the test.
function temporaryDestination(t) {
  const directory = mkdtempSync(join(tmpdir(), 'download-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'file');
}

test('keeps a download with the pinned SHA-256 and reuses it', async (t) => {
  const body = Buffer.from('pinned content');
  const destination = temporaryDestination(t);
  await withServer(body, async (url, requests) => {
    await downloadVerified(url, sha256Of(body), destination);
    await downloadVerified(url, sha256Of(body), destination);
    assert.equal(readFileSync(destination, 'utf8'), 'pinned content');
    assert.equal(requests(), 1);
  });
});

test('rejects content with another SHA-256 and leaves no file', async (t) => {
  const destination = temporaryDestination(t);
  await withServer(Buffer.from('tampered'), async (url) => {
    await assert.rejects(
      downloadVerified(url, sha256Of(Buffer.from('pinned')), destination),
      /SHA-256/,
    );
    assert.equal(existsSync(destination), false);
    assert.equal(existsSync(`${destination}.part`), false);
  });
});
