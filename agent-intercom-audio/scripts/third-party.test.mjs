import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ffmpegConfigureArgs, loadVersions } from './third-party.mjs';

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
