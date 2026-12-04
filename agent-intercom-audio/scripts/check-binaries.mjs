import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { osOfTarget, isMainScript } from './third-party.mjs';

// Fails when a bundled binary needs a library that the host may lack, or, on Linux, a glibc or
// libstdc++ symbol newer than the oldest VS Code supports (https://code.visualstudio.com/docs/supporting/requirements).
export const MAX_GLIBC = '2.28';
export const MAX_GLIBCXX = '3.4.25';
export const MAX_CXXABI = '1.3.11';
export const MAX_MACOS = '11.0';

const LINUX_SYSTEM_LIBRARIES = new Set([
  'libc.so.6',
  'libm.so.6',
  'libdl.so.2',
  'libpthread.so.0',
  'librt.so.1',
  'libgcc_s.so.1',
  'libstdc++.so.6',
  'libpulse.so.0',
  'libpulse-simple.so.0',
]);

// DLLs that every supported Windows has. The Visual C++ runtime and the MinGW runtime are not here:
// they must be linked in.
const WINDOWS_SYSTEM_LIBRARIES = new Set([
  'kernel32.dll',
  'user32.dll',
  'gdi32.dll',
  'advapi32.dll',
  'shell32.dll',
  'shlwapi.dll',
  'ole32.dll',
  'oleaut32.dll',
  'psapi.dll',
  'bcrypt.dll',
  'ntdll.dll',
  'ucrtbase.dll',
  'ws2_32.dll',
  'winmm.dll',
  'setupapi.dll',
  'version.dll',
  'userenv.dll',
  'secur32.dll',
  'crypt32.dll',
  'imm32.dll',
  'comdlg32.dll',
  'mfplat.dll',
  'avrt.dll',
]);

const compareVersions = (a, b) => {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
};

export function parseLinuxNeeded(readelfOutput) {
  return [...readelfOutput.matchAll(/\(NEEDED\)\s+Shared library: \[([^\]]+)\]/g)].map((m) => m[1]);
}

// Returns the newest version of each symbol-version family in `objdump -T` output.
export function newestSymbolVersions(objdumpOutput) {
  const newest = {};
  for (const [, family, version] of objdumpOutput.matchAll(
    /\b(GLIBC|GLIBCXX|CXXABI)_(\d+(?:\.\d+)*)\b/g,
  )) {
    if (newest[family] === undefined || compareVersions(version, newest[family]) > 0) {
      newest[family] = version;
    }
  }
  return newest;
}

export function parseMacDependencies(otoolOutput) {
  return otoolOutput
    .split('\n')
    .slice(1)
    .map((line) => /^\s+(\S+) \(/.exec(line)?.[1])
    .filter((name) => name !== undefined);
}

export function parseMacMinimumVersion(otoolLoadCommands) {
  return /\bminos (\d+(?:\.\d+)*)/.exec(otoolLoadCommands)?.[1];
}

export function parseWindowsDlls(objdumpOutput) {
  return [...objdumpOutput.matchAll(/DLL Name: (\S+)/g)].map((m) => m[1]);
}

// Returns the problems of one file, given what the tools reported about it and the names of the
// files bundled next to it.
export function findProblems(os, report, bundled) {
  const problems = [];
  const isBundled = (name) => bundled.has(name.toLowerCase());
  if (os === 'linux') {
    for (const library of report.needed) {
      if (
        !LINUX_SYSTEM_LIBRARIES.has(library) &&
        !isBundled(library) &&
        !library.startsWith('ld-linux')
      ) {
        problems.push(`needs ${library}, which neither the host nor the package provides`);
      }
    }
    for (const [family, max] of [
      ['GLIBC', MAX_GLIBC],
      ['GLIBCXX', MAX_GLIBCXX],
      ['CXXABI', MAX_CXXABI],
    ]) {
      const version = report.symbolVersions[family];
      if (version !== undefined && compareVersions(version, max) > 0) {
        problems.push(
          `uses ${family}_${version}, newer than ${family}_${max} that VS Code supports`,
        );
      }
    }
  } else if (os === 'darwin') {
    for (const path of report.dependencies) {
      const name = path.split('/').pop();
      const isSystem = path.startsWith('/usr/lib/') || path.startsWith('/System/Library/');
      const isOwn =
        (path.startsWith('@rpath/') || path.startsWith('@loader_path/')) && isBundled(name);
      if (!isSystem && !isOwn) {
        problems.push(`needs ${path}, which is neither a system library nor in the package`);
      }
    }
    // `minos` comes from LC_BUILD_VERSION. Without it the check cannot pass a binary.
    if (report.minimumVersion === undefined) {
      problems.push('its minimum macOS version cannot be read (no LC_BUILD_VERSION minos)');
    } else if (compareVersions(report.minimumVersion, MAX_MACOS) > 0) {
      problems.push(`requires macOS ${report.minimumVersion}, newer than ${MAX_MACOS}`);
    }
  } else {
    for (const dll of report.dlls) {
      const name = dll.toLowerCase();
      if (
        !name.startsWith('api-ms-win-') &&
        !WINDOWS_SYSTEM_LIBRARIES.has(name) &&
        !isBundled(name)
      ) {
        problems.push(`needs ${dll}, which neither Windows nor the package provides`);
      }
    }
  }
  return problems;
}

const run = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });

function inspect(os, file) {
  if (os === 'linux') {
    return {
      needed: parseLinuxNeeded(run('readelf', ['-d', file])),
      symbolVersions: newestSymbolVersions(run('objdump', ['-T', file])),
    };
  }
  if (os === 'darwin') {
    return {
      dependencies: parseMacDependencies(run('otool', ['-L', file])),
      minimumVersion: parseMacMinimumVersion(run('otool', ['-l', file])),
    };
  }
  return { dlls: parseWindowsDlls(run('objdump', ['-p', file])) };
}

// A file the tools can inspect: an executable, or a shared library or backend module.
const isBinary = (os, name) =>
  os === 'win32'
    ? /\.(exe|dll)$/i.test(name)
    : name.startsWith('ffmpeg') || name.startsWith('whisper-cli') || /\.(so|dylib)$/.test(name);

if (isMainScript(import.meta.url)) {
  const [directory, target] = process.argv.slice(2);
  if (directory === undefined || target === undefined) {
    throw new Error('Usage: node scripts/check-binaries.mjs <bin directory> <target>');
  }
  const os = osOfTarget(target);
  const files = readdirSync(directory);
  const bundled = new Set(files.map((name) => name.toLowerCase()));
  const binaries = files.filter((file) => isBinary(os, file));
  if (binaries.length === 0) {
    console.error(`No binary to check in ${directory}`);
    process.exit(1);
  }
  let failed = false;
  for (const name of binaries) {
    const problems = findProblems(os, inspect(os, join(directory, name)), bundled);
    for (const problem of problems) {
      console.error(`${name}: ${problem}`);
      failed = true;
    }
  }
  if (failed) {
    process.exit(1);
  }
  console.log(`Checked ${binaries.length} binaries in ${directory}`);
}
