import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { HELPER_ROOT, ffmpegConfigureArgs, loadVersions } from './third-party.mjs';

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

// The PCM formats the capture inputs can deliver: avfoundation passes the device's own format through
// (f32, s16, s24, or s32, either byte order) and dshow reports 8-bit devices as pcm_u8. FFmpeg is
// built with --disable-everything, so each needs its decoder enabled.
test('enables a decoder for every PCM format that a capture input can deliver', () => {
  const versions = loadVersions();
  const decoders = ffmpegConfigureArgs(versions, 'darwin-arm64')
    .filter((arg) => arg.startsWith('--enable-decoder='))
    .flatMap((arg) => arg.slice('--enable-decoder='.length).split(','));
  for (const decoder of [
    'pcm_u8',
    'pcm_s16le',
    'pcm_s16be',
    'pcm_s24le',
    'pcm_s24be',
    'pcm_s32le',
    'pcm_s32be',
    'pcm_f32le',
    'pcm_f32be',
  ]) {
    assert.ok(decoders.includes(decoder), `${decoder} is not enabled`);
  }
});

// Each command-line script runs its main block only when it is the script node started. A checkout
// reached through a symbolic link must still run it, or the script exits 0 without checking anything.
test('runs each script when it is started through a symbolic link', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'helper-link-'));
  // rmSync removes the link itself, not the checkout it points to.
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const link = join(directory, 'helper');
  symlinkSync(HELPER_ROOT, link, 'junction');
  for (const script of ['verify-package.mjs', 'check-binaries.mjs', 'generate-notices.mjs']) {
    const result = spawnSync(process.execPath, [join(link, 'scripts', script)], {
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0, `${script} exited 0 without arguments`);
    assert.match(result.stderr, /Usage:/, script);
  }
});
