import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findPackageProblems } from './verify-package.mjs';

function createPackage(files) {
  const directory = mkdtempSync(join(tmpdir(), 'package-'));
  for (const name of files) {
    const path = join(directory, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, '');
    if (name === 'bin/ffmpeg' || name === 'bin/whisper-cli') chmodSync(path, 0o755);
  }
  return directory;
}

const linuxFiles = [
  'bin/ffmpeg',
  'bin/whisper-cli',
  'bin/libwhisper.so',
  'bin/libggml-base.so',
  'bin/libggml-cpu-haswell.so',
  'models/ggml-silero-v5.1.2.bin',
  'ThirdPartyNotices.md',
];

test('accepts a complete package for a target', () => {
  assert.deepEqual(findPackageProblems(createPackage(linuxFiles), 'linux-x64'), []);
});

test('reports each missing part of a package for a target', () => {
  const problems = findPackageProblems(
    createPackage(['bin/ffmpeg', 'FALLBACK_BUILD']),
    'linux-x64',
  );
  const text = problems.join('\n');
  for (const expected of [
    'FALLBACK_BUILD',
    'ThirdPartyNotices.md',
    'voice activity detection',
    'whisper-cli',
    'CPU backend',
  ]) {
    assert.match(text, new RegExp(expected));
  }
});

test('reports a program that lost its executable bit', () => {
  const directory = createPackage(linuxFiles);
  chmodSync(join(directory, 'bin/ffmpeg'), 0o644);
  assert.match(
    findPackageProblems(directory, 'linux-x64').join('\n'),
    /bin\/ffmpeg is not executable/,
  );
});

test('accepts the build without a target and rejects binaries in it', () => {
  assert.deepEqual(findPackageProblems(createPackage(['FALLBACK_BUILD']), 'fallback'), []);
  const problems = findPackageProblems(createPackage(['FALLBACK_BUILD', 'bin/ffmpeg']), 'fallback');
  assert.match(problems.join('\n'), /contains bin/);
  assert.match(
    findPackageProblems(createPackage([]), 'fallback').join('\n'),
    /lacks FALLBACK_BUILD/,
  );
});

test('looks for the voice activity detection model that versions.json names', () => {
  const versions = { vadModel: { file: 'ggml-silero-v9.9.9.bin' } };
  const files = linuxFiles.map((name) =>
    name.startsWith('models/') ? `models/${versions.vadModel.file}` : name,
  );
  assert.deepEqual(findPackageProblems(createPackage(files), 'linux-x64', versions), []);
  assert.match(
    findPackageProblems(createPackage(linuxFiles), 'linux-x64', versions).join('\n'),
    /voice activity detection/,
  );
});
