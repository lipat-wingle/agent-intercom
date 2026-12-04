import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderNotices } from './generate-notices.mjs';
import { ffmpegConfigureArgs, loadVersions } from './third-party.mjs';

const licenses = {
  ffmpeg: 'FFMPEG LICENSE TEXT',
  whisperCpp: 'WHISPER CPP LICENSE TEXT',
  sileroVad: 'SILERO LICENSE TEXT',
  openaiWhisper: 'OPENAI LICENSE TEXT',
  winpthreads: 'WINPTHREADS LICENSE TEXT',
};

test('states each component, its version, its source, and its license text', () => {
  const versions = loadVersions();
  const notices = renderNotices({ versions, target: 'linux-x64', licenses });
  for (const expected of [
    `FFmpeg ${versions.ffmpeg.version}`,
    versions.ffmpeg.url,
    versions.whisperCpp.commit,
    versions.vadModel.file,
    versions.whisperModel.file,
    licenses.ffmpeg,
    licenses.whisperCpp,
    licenses.sileroVad,
    licenses.openaiWhisper,
  ]) {
    assert.ok(notices.includes(expected), `missing ${expected}`);
  }
});

test("states FFmpeg's configure options for the target", () => {
  const versions = loadVersions();
  for (const target of ['win32-x64', 'darwin-arm64', 'linux-arm64']) {
    const notices = renderNotices({ versions, target, licenses });
    assert.ok(notices.includes(`./configure ${ffmpegConfigureArgs(versions, target).join(' ')}`));
  }
});

test('mentions that libpulse is the single unbundled library, on Linux only', () => {
  const versions = loadVersions();
  assert.match(renderNotices({ versions, target: 'linux-x64', licenses }), /libpulse/);
  assert.doesNotMatch(renderNotices({ versions, target: 'darwin-x64', licenses }), /libpulse/);
});

test("names the bundled programs with the target's executable suffix", () => {
  const versions = loadVersions();
  const windows = renderNotices({ versions, target: 'win32-x64', licenses });
  assert.match(windows, /`bin\/ffmpeg\.exe`/);
  assert.match(windows, /`bin\/whisper-cli\.exe`/);
  const linux = renderNotices({ versions, target: 'linux-x64', licenses });
  assert.match(linux, /`bin\/ffmpeg`/);
  assert.match(linux, /`bin\/whisper-cli`/);
});

test("states the license of mingw-w64's winpthreads, which FFmpeg links statically, on Windows only", () => {
  const versions = loadVersions();
  const windows = renderNotices({ versions, target: 'win32-x64', licenses });
  assert.match(windows, /winpthreads/);
  assert.ok(windows.includes(licenses.winpthreads));
  assert.ok(windows.includes(versions.winpthreads.licenseUrl));
  const linux = renderNotices({ versions, target: 'linux-x64', licenses });
  assert.doesNotMatch(linux, /winpthreads/);
});

test('builds FFmpeg as LGPL', () => {
  const versions = loadVersions();
  const args = ffmpegConfigureArgs(versions, 'linux-x64');
  assert.ok(!args.includes('--enable-gpl') && !args.includes('--enable-nonfree'));
  assert.ok(args.includes('--disable-everything'));
});
