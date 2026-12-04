import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  findProblems,
  newestSymbolVersions,
  parseLinuxNeeded,
  parseMacDependencies,
  parseMacMinimumVersion,
  parseWindowsDlls,
} from './check-binaries.mjs';

test('reads needed libraries and the newest symbol versions on Linux', () => {
  const needed = parseLinuxNeeded(
    ' 0x0001 (NEEDED)             Shared library: [libpulse.so.0]\n 0x0001 (NEEDED)             Shared library: [libc.so.6]\n',
  );
  assert.deepEqual(needed, ['libpulse.so.0', 'libc.so.6']);
  const newest = newestSymbolVersions(
    '0000 g DF .text 000 GLIBC_2.2.5 memcpy\n0000 g DF .text 000 GLIBC_2.28 fcntl64\n0000 g DF .text 000 (GLIBCXX_3.4.21) x\n0000 g DF .text 000 GLIBC_2.9 y\n',
  );
  assert.deepEqual(newest, { GLIBC: '2.28', GLIBCXX: '3.4.21' });
});

test('accepts Linux binaries that need only the host and the package', () => {
  const report = {
    needed: ['libc.so.6', 'libpulse.so.0', 'libggml-base.so'],
    symbolVersions: { GLIBC: '2.28', GLIBCXX: '3.4.25', CXXABI: '1.3.11' },
  };
  assert.deepEqual(findProblems('linux', report, new Set(['libggml-base.so'])), []);
});

test('rejects Linux binaries with a newer glibc or an unknown library', () => {
  const report = {
    needed: ['libgomp.so.1', 'libc.so.6'],
    symbolVersions: { GLIBC: '2.34', GLIBCXX: '3.4.30' },
  };
  const problems = findProblems('linux', report, new Set());
  assert.equal(problems.length, 3);
  assert.match(problems.join('\n'), /libgomp\.so\.1/);
  assert.match(problems.join('\n'), /GLIBC_2\.34/);
  assert.match(problems.join('\n'), /GLIBCXX_3\.4\.30/);
});

test('reads macOS dependencies and the minimum version', () => {
  const output =
    'bin/ffmpeg:\n\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0)\n\t@rpath/libggml.dylib (compatibility version 0.0.0)\n';
  assert.deepEqual(parseMacDependencies(output), [
    '/usr/lib/libSystem.B.dylib',
    '@rpath/libggml.dylib',
  ]);
  assert.equal(
    parseMacMinimumVersion('cmd LC_BUILD_VERSION\n      minos 11.0\n      sdk 15.0'),
    '11.0',
  );
});

test('rejects macOS binaries that need Homebrew or a newer macOS', () => {
  const problems = findProblems(
    'darwin',
    {
      dependencies: [
        '/usr/lib/libSystem.B.dylib',
        '/opt/homebrew/lib/libpulse.dylib',
        '@rpath/libggml.dylib',
      ],
      minimumVersion: '14.0',
    },
    new Set(['libggml.dylib']),
  );
  assert.equal(problems.length, 2);
  assert.match(problems.join('\n'), /homebrew/);
  assert.match(problems.join('\n'), /macOS 14\.0/);
});

test('rejects a macOS binary whose minimum macOS version cannot be read', () => {
  const report = { dependencies: ['/usr/lib/libSystem.B.dylib'], minimumVersion: undefined };
  assert.match(
    findProblems('darwin', report, new Set()).join('\n'),
    /minimum macOS version cannot be read/,
  );
  assert.deepEqual(findProblems('darwin', { ...report, minimumVersion: '11.0' }, new Set()), []);
});

test('rejects Windows binaries that need a runtime the package does not carry', () => {
  const dlls = parseWindowsDlls(
    '\tDLL Name: KERNEL32.dll\n\tDLL Name: api-ms-win-crt-heap-l1-1-0.dll\n\tDLL Name: libwinpthread-1.dll\n\tDLL Name: ggml-base.dll\n\tDLL Name: VCRUNTIME140.dll\n',
  );
  const problems = findProblems('win32', { dlls }, new Set(['ggml-base.dll']));
  assert.equal(problems.length, 2);
  assert.match(problems.join('\n'), /libwinpthread-1\.dll/);
  assert.match(problems.join('\n'), /VCRUNTIME140\.dll/);
});

test('fails when the directory holds no binary to check', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'check-binaries-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, 'README.txt'), '');
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./check-binaries.mjs', import.meta.url)), directory, 'linux-x64'],
    { encoding: 'utf8' },
  );
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, /No binary to check/);
});
