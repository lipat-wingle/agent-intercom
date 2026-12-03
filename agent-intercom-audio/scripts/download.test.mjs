import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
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

test('keeps a download with the pinned SHA-256 and reuses it', async () => {
  const body = Buffer.from('pinned content');
  const destination = join(mkdtempSync(join(tmpdir(), 'download-')), 'file');
  await withServer(body, async (url, requests) => {
    await downloadVerified(url, sha256Of(body), destination);
    await downloadVerified(url, sha256Of(body), destination);
    assert.equal(readFileSync(destination, 'utf8'), 'pinned content');
    assert.equal(requests(), 1);
  });
});

test('rejects content with another SHA-256 and leaves no file', async () => {
  const destination = join(mkdtempSync(join(tmpdir(), 'download-')), 'file');
  await withServer(Buffer.from('tampered'), async (url) => {
    await assert.rejects(
      downloadVerified(url, sha256Of(Buffer.from('pinned')), destination),
      /SHA-256/,
    );
    assert.equal(existsSync(destination), false);
    assert.equal(existsSync(`${destination}.part`), false);
  });
});
