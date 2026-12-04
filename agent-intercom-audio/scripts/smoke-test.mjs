import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { HELPER_ROOT, loadVersions } from './third-party.mjs';

// Starts FFmpeg and whisper-cli from an extracted package and runs the helper's own pipeline on
// whisper.cpp's sample: raw PCM through FFmpeg's `volume` filter to a WAV stream, and that stream
// on whisper-cli's stdin with the bundled voice activity detection model. A wrong rpath or a
// missing backend library fails here and not when a user turns voice on.
//
// Usage: node scripts/smoke-test.mjs <extension directory>   (after scripts/prepare-build.mjs)

const extension = process.argv[2];
if (extension === undefined) {
  throw new Error('Usage: node scripts/smoke-test.mjs <extension directory>');
}
const versions = loadVersions();
const exe = process.platform === 'win32' ? '.exe' : '';
const ffmpeg = join(extension, 'bin', `ffmpeg${exe}`);
const whisper = join(extension, 'bin', `whisper-cli${exe}`);
const sample = join(HELPER_ROOT, '.build', 'src', 'whisper.cpp', 'samples', 'jfk.wav');
const model = join(HELPER_ROOT, '.build', 'downloads', versions.smokeTestModel.file);
const vadModel = join(extension, 'models', versions.vadModel.file);

// FFmpeg must be the LGPL build with only the capture inputs.
const license = execFileSync(ffmpeg, ['-hide_banner', '-L'], { encoding: 'utf8' }).replace(
  /\s+/g,
  ' ',
);
const isLgpl =
  license.includes('GNU Lesser General Public License') &&
  !license.replace('GNU Lesser General Public License', '').includes('GNU General Public License');
if (!isLgpl) {
  throw new Error(`FFmpeg is not an LGPL build:\n${license}`);
}
const devices = execFileSync(ffmpeg, ['-hide_banner', '-devices'], { encoding: 'utf8' });
const expectedDevice = { win32: 'dshow', darwin: 'avfoundation', linux: 'pulse' }[process.platform];
if (!new RegExp(`^\\s*D\\S*\\s+${expectedDevice}\\b`, 'm').test(devices)) {
  throw new Error(`FFmpeg lacks the ${expectedDevice} input:\n${devices}`);
}
const filters = execFileSync(ffmpeg, ['-hide_banner', '-filters'], { encoding: 'utf8' });
if (!/\bvolume\b/.test(filters)) {
  throw new Error(`FFmpeg lacks the volume filter:\n${filters}`);
}

// The sample is a 16 kHz mono 16-bit WAV. Its header holds a LIST chunk before the data, so take the
// samples from the `data` chunk instead of a fixed offset.
const pcm = dataChunkOf(readFileSync(sample));
const wav = execFileSync(
  ffmpeg,
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    's16le',
    '-ar',
    '16000',
    '-ac',
    '1',
    '-i',
    'pipe:0',
    '-af',
    'volume=1.0',
    '-f',
    'wav',
    'pipe:1',
  ],
  { input: pcm, maxBuffer: 64 * 1024 * 1024 },
);
const transcription = spawnSync(
  whisper,
  [
    '-m',
    model,
    '-l',
    'en',
    '-f',
    '-',
    '-otxt',
    '-of',
    '-',
    '--no-prints',
    '--vad',
    '-vm',
    vadModel,
    '-vspd',
    '300',
  ],
  { input: wav, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
if (transcription.status !== 0) {
  throw new Error(`whisper-cli failed with ${transcription.status}:\n${transcription.stderr}`);
}
// The tiny.en model drops "not" from the sample's "ask not what your country can do for you", so
// accept the phrase with or without it.
if (!/ask (not )?what your country can do for you/i.test(transcription.stdout)) {
  throw new Error(
    `Unexpected transcription: ${JSON.stringify(transcription.stdout)}\n${transcription.stderr}`,
  );
}
console.log(`Transcribed: ${transcription.stdout.trim()}`);

// Returns the contents of a RIFF WAV file's `data` chunk.
function dataChunkOf(wav) {
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('latin1', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'data') return wav.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size % 2);
  }
  throw new Error('The sample WAV has no data chunk');
}
