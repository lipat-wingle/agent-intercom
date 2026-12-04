import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';
import { findPackageProblems } from './verify-package.mjs';

// The temporary directories the tests create, removed after the last test.
const temporaryDirectories = [];
after(() => {
  for (const directory of temporaryDirectories) rmSync(directory, { recursive: true, force: true });
});

function createPackage(files) {
  const directory = mkdtempSync(join(tmpdir(), 'package-'));
  temporaryDirectories.push(directory);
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

test(
  'reports a program that lost its executable bit',
  { skip: process.platform === 'win32' && 'Windows does not store executable bits' },
  () => {
    const directory = createPackage(linuxFiles);
    chmodSync(join(directory, 'bin/ffmpeg'), 0o644);
    assert.match(
      findPackageProblems(directory, 'linux-x64').join('\n'),
      /bin\/ffmpeg is not executable/,
    );
  },
);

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

// A zip archive that holds one empty file, so that its CRC-32 and sizes are all zero.
function zipWithEmptyFile(name) {
  const path = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(path.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(path.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + path.length, 12);
  end.writeUInt32LE(local.length + path.length, 16);
  return Buffer.concat([local, path, central, path, end]);
}

test('removes the extracted package when the package has problems', () => {
  const work = mkdtempSync(join(tmpdir(), 'verify-'));
  temporaryDirectories.push(work);
  const vsix = join(work, 'helper.vsix');
  writeFileSync(vsix, zipWithEmptyFile('extension/package.json'));
  const temporary = join(work, 'tmp');
  mkdirSync(temporary);
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./verify-package.mjs', import.meta.url)), vsix, 'linux-x64'],
    {
      encoding: 'utf8',
      env: { ...process.env, TMPDIR: temporary, TMP: temporary, TEMP: temporary },
    },
  );
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /ThirdPartyNotices\.md is missing/);
  assert.deepEqual(readdirSync(temporary), []);
});

test('does not require executable bits on a Windows host, which cannot store them', (t) => {
  const directory = createPackage(linuxFiles);
  for (const name of ['bin/ffmpeg', 'bin/whisper-cli']) chmodSync(join(directory, name), 0o644);
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  t.after(() => Object.defineProperty(process, 'platform', platform));
  assert.deepEqual(findPackageProblems(directory, 'linux-x64'), []);
});
