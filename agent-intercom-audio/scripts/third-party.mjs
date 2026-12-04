import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const HELPER_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// Marketplace targets of the helper, each with the operating system its binaries are built for.
export const TARGETS = {
  'win32-x64': 'win32',
  'darwin-x64': 'darwin',
  'darwin-arm64': 'darwin',
  'linux-x64': 'linux',
  'linux-arm64': 'linux',
};

export function loadVersions() {
  return JSON.parse(readFileSync(join(HELPER_ROOT, 'third-party', 'versions.json'), 'utf8'));
}

export function osOfTarget(target) {
  const os = TARGETS[target];
  if (os === undefined) {
    throw new Error(`Unknown target "${target}". Targets: ${Object.keys(TARGETS).join(', ')}`);
  }
  return os;
}

// The arguments of FFmpeg's `./configure` for a target. The build and ThirdPartyNotices.md both use
// this list, so the notices state the options the binary was built with.
export function ffmpegConfigureArgs(versions, target) {
  const { configure } = versions.ffmpeg;
  return [...configure.common, ...configure[osOfTarget(target)]];
}

// The `tar` that reads zip, xz, and gzip archives. On Windows, the `tar` that Git Bash puts first in
// PATH is GNU tar, which cannot read zip files, so use the one that Windows ships.
export function tarCommand() {
  return process.platform === 'win32'
    ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    : 'tar';
}

// Whether the module at `moduleUrl` is the script node started. Node resolves the main module's URL
// through symbolic links but not `process.argv[1]`, so compare real paths.
export function isMainScript(moduleUrl) {
  const started = process.argv[1];
  return started !== undefined && realpathSync(started) === realpathSync(fileURLToPath(moduleUrl));
}
