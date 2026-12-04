import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { downloadVerified, sha256Of } from './download.mjs';
import {
  HELPER_ROOT,
  ffmpegConfigureArgs,
  loadVersions,
  osOfTarget,
  tarCommand,
} from './third-party.mjs';

// Downloads the pinned sources, licenses, and models for one target into `.build/` and bundles the
// voice activity detection model into `models/`. The build scripts only read what this writes, so
// that the Linux build can run in a container without Node.js.
//
// Usage: node scripts/prepare-build.mjs <target>

const target = process.argv[2];
if (target === undefined) {
  throw new Error('Usage: node scripts/prepare-build.mjs <target>');
}
const versions = loadVersions();
const configureArgs = ffmpegConfigureArgs(versions, target);

// A build without a target (prepare-fallback.mjs) in the same checkout leaves the marker that makes
// the helper report voice as unsupported.
rmSync(join(HELPER_ROOT, 'FALLBACK_BUILD'), { force: true });
// The build scripts copy into bin/ and this script into models/ without emptying them, and the
// package ships all of both, so remove the output of an earlier build here, before anything writes.
// The notices name the target too, so remove them as well and let generate-notices.mjs write them.
for (const name of ['bin', 'models', 'ThirdPartyNotices.md']) {
  rmSync(join(HELPER_ROOT, name), { recursive: true, force: true });
}

const buildDir = join(HELPER_ROOT, '.build');
const downloads = join(buildDir, 'downloads');
const sources = join(buildDir, 'src');
const licenses = join(buildDir, 'licenses');
// The extracted sources keep their archives' timestamps, which can be older than the objects of an
// earlier build, so remove the build directories too or make and CMake would keep the old objects.
for (const directory of [
  sources,
  join(buildDir, 'ffmpeg-build'),
  join(buildDir, 'whisper-build'),
]) {
  rmSync(directory, { recursive: true, force: true });
}
mkdirSync(sources, { recursive: true });
mkdirSync(licenses, { recursive: true });

const ffmpegArchive = join(downloads, 'ffmpeg.tar.xz');
const whisperArchive = join(downloads, 'whisper.cpp.tar.gz');
await Promise.all([
  downloadVerified(versions.ffmpeg.url, versions.ffmpeg.sha256, ffmpegArchive),
  downloadVerified(versions.whisperCpp.url, versions.whisperCpp.sha256, whisperArchive),
  downloadVerified(
    versions.vadModel.url,
    versions.vadModel.sha256,
    join(downloads, versions.vadModel.file),
  ),
  downloadVerified(
    versions.vadModel.licenseUrl,
    versions.vadModel.licenseSha256,
    join(licenses, 'silero-vad.txt'),
  ),
  downloadVerified(
    versions.whisperModel.licenseUrl,
    versions.whisperModel.licenseSha256,
    join(licenses, 'openai-whisper.txt'),
  ),
  // MSYS2's toolchain links winpthreads statically into FFmpeg on Windows.
  ...(osOfTarget(target) === 'win32'
    ? [
        downloadVerified(
          versions.winpthreads.licenseUrl,
          versions.winpthreads.licenseSha256,
          join(licenses, 'winpthreads.txt'),
        ),
      ]
    : []),
  downloadVerified(
    versions.smokeTestModel.url,
    versions.smokeTestModel.sha256,
    join(downloads, versions.smokeTestModel.file),
  ),
]);

const relative = (path) => path.slice(HELPER_ROOT.length + 1);
for (const [archive, directory, name] of [
  [ffmpegArchive, versions.ffmpeg.archiveDirectory, 'ffmpeg'],
  [whisperArchive, versions.whisperCpp.archiveDirectory, 'whisper.cpp'],
]) {
  execFileSync(tarCommand(), ['-xf', relative(archive), '-C', relative(sources)], {
    cwd: HELPER_ROOT,
    stdio: 'inherit',
  });
  renameSync(join(sources, directory), join(sources, name));
}

for (const [source, name, expected] of [
  [
    join(sources, 'ffmpeg', versions.ffmpeg.licenseFile),
    'ffmpeg.txt',
    versions.ffmpeg.licenseSha256,
  ],
  [
    join(sources, 'whisper.cpp', versions.whisperCpp.licenseFile),
    'whisper.cpp.txt',
    versions.whisperCpp.licenseSha256,
  ],
]) {
  const actual = sha256Of(readFileSync(source));
  if (actual !== expected) {
    throw new Error(`SHA-256 of ${source} is ${actual}, expected ${expected}`);
  }
  copyFileSync(source, join(licenses, name));
}

writeFileSync(join(buildDir, 'ffmpeg-configure-args'), `${configureArgs.join('\n')}\n`);
mkdirSync(join(HELPER_ROOT, 'models'), { recursive: true });
copyFileSync(
  join(downloads, versions.vadModel.file),
  join(HELPER_ROOT, 'models', versions.vadModel.file),
);
