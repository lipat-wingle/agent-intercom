import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadVersions } from './third-party.mjs';

function urlsOf(value) {
  if (typeof value === 'string') return /^https:\/\//.test(value) ? [value] : [];
  if (value === null || typeof value !== 'object') return [];
  return Object.values(value).flatMap(urlsOf);
}

test('pins every Hugging Face download to a commit, not to a branch', () => {
  const huggingFace = urlsOf(loadVersions()).filter((url) =>
    url.startsWith('https://huggingface.co/'),
  );
  assert.ok(huggingFace.length > 0);
  for (const url of huggingFace) {
    assert.match(url, /\/resolve\/[0-9a-f]{40}\//, `${url} is not pinned to a commit`);
  }
});
