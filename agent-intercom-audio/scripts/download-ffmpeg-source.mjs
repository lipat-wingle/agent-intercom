import { basename, join } from 'node:path';
import process from 'node:process';
import { downloadVerified } from './download.mjs';
import { loadVersions } from './third-party.mjs';

// Downloads the pinned FFmpeg source tarball into a directory, to attach it to a GitHub Release.
//
// Usage: node scripts/download-ffmpeg-source.mjs <directory>
const directory = process.argv[2];
if (directory === undefined) {
  throw new Error('Usage: node scripts/download-ffmpeg-source.mjs <directory>');
}
const { url, sha256 } = loadVersions().ffmpeg;
await downloadVerified(url, sha256, join(directory, basename(url)));
