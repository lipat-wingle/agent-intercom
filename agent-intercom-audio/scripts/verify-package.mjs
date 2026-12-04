import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { loadVersions, osOfTarget, tarCommand, isMainScript } from './third-party.mjs';

// Checks the contents of a packaged helper and, for a target, starts its programs from the
// extracted package. The extension code is the same in every package, so the rest is not checked.

// The files a package for `target` must contain, as a list of [description, predicate over names in bin/].
export function requiredBinaries(os) {
  const exe = os === 'win32' ? '.exe' : '';
  return [
    [`ffmpeg${exe}`, (names) => names.includes(`ffmpeg${exe}`)],
    [`whisper-cli${exe}`, (names) => names.includes(`whisper-cli${exe}`)],
    ['whisper.cpp library', (names) => names.some((name) => /whisper\.(dll|so|dylib)$/.test(name))],
    ['ggml base library', (names) => names.some((name) => /ggml-base\.(dll|so|dylib)$/.test(name))],
    [
      'CPU backend libraries',
      (names) => names.filter((name) => /ggml-cpu-.+\.(dll|so|dylib)$/.test(name)).length > 0,
    ],
  ];
}

// Returns the problems of an extracted package. `kind` is a target or "fallback".
export function findPackageProblems(extension, kind, versions = loadVersions()) {
  const problems = [];
  const has = (path) => existsSync(join(extension, path));
  if (kind === 'fallback') {
    for (const path of ['bin', 'models', 'ThirdPartyNotices.md']) {
      if (has(path)) problems.push(`the build without a target contains ${path}`);
    }
    if (!has('FALLBACK_BUILD')) problems.push('the build without a target lacks FALLBACK_BUILD');
    return problems;
  }
  const os = osOfTarget(kind);
  if (has('FALLBACK_BUILD')) problems.push(`the package for ${kind} contains FALLBACK_BUILD`);
  if (!has('ThirdPartyNotices.md')) problems.push('ThirdPartyNotices.md is missing');
  if (!has(join('models', versions.vadModel.file))) {
    problems.push('the voice activity detection model is missing');
  }
  const names = has('bin') ? readdirSync(join(extension, 'bin')) : [];
  for (const [description, isPresent] of requiredBinaries(os)) {
    if (!isPresent(names)) problems.push(`bin/ lacks ${description}`);
  }
  // A Windows host cannot store executable bits, so it checks them for no package.
  if (os !== 'win32' && process.platform !== 'win32') {
    for (const name of ['ffmpeg', 'whisper-cli']) {
      if (has(join('bin', name)) && (statSync(join(extension, 'bin', name)).mode & 0o111) === 0) {
        problems.push(`bin/${name} is not executable in the package`);
      }
    }
  }
  return problems;
}

function extract(vsix, directory) {
  mkdirSync(directory, { recursive: true });
  // Windows has no `unzip`, but its `tar` reads zip files.
  if (process.platform === 'win32') {
    execFileSync(tarCommand(), ['-xf', vsix, '-C', directory], { stdio: 'inherit' });
  } else {
    execFileSync('unzip', ['-q', vsix, '-d', directory], { stdio: 'inherit' });
  }
}

if (isMainScript(import.meta.url)) {
  const [vsixArgument, kind] = process.argv.slice(2);
  if (vsixArgument === undefined || kind === undefined) {
    throw new Error('Usage: node scripts/verify-package.mjs <file.vsix> <target|fallback>');
  }
  const directory = mkdtempSync(join(tmpdir(), 'helper-package-'));
  try {
    extract(resolve(vsixArgument), directory);
    const extension = join(directory, 'extension');
    const problems = findPackageProblems(extension, kind);
    // Set the exit code instead of calling process.exit(), which would skip the cleanup in `finally`.
    if (problems.length > 0) {
      for (const problem of problems) console.error(problem);
      process.exitCode = 1;
    } else {
      if (kind !== 'fallback') {
        execFileSync(
          process.execPath,
          [join(fileURLToPath(new URL('.', import.meta.url)), 'smoke-test.mjs'), extension],
          {
            stdio: 'inherit',
          },
        );
      }
      console.log(`${vsixArgument} is a valid ${kind} package`);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
