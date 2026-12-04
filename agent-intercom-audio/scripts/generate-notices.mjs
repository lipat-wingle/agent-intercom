import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { HELPER_ROOT, ffmpegConfigureArgs, loadVersions, osOfTarget } from './third-party.mjs';

// Renders ThirdPartyNotices.md: each bundled component's version, FFmpeg's configure options,
// source URLs, and license texts (design decision 12).
export function renderNotices({ versions, target, licenses }) {
  const os = osOfTarget(target);
  const exe = os === 'win32' ? '.exe' : '';
  const { ffmpeg, whisperCpp, vadModel, whisperModel } = versions;
  const fence = (text) => `\`\`\`\`text\n${text.replace(/^\s*\n/, '').trimEnd()}\n\`\`\`\`\n`;
  const sections = [
    '# Third-Party Notices',
    `Agent Intercom Audio for ${target} bundles the software and data below. Each program runs as a separate process of the extension, which is under the license in LICENSE.`,
    `## FFmpeg ${ffmpeg.version}`,
    [
      `- License: ${ffmpeg.license}, built without \`--enable-gpl\` and \`--enable-nonfree\``,
      `- Bundled file: \`bin/ffmpeg${exe}\``,
      `- Source: ${ffmpeg.url} (SHA-256 ${ffmpeg.sha256}). The same tarball is attached to the GitHub Release of this version of the extension.`,
      `- Configure options: \`./configure ${ffmpegConfigureArgs(versions, target).join(' ')}\``,
      ...(os === 'linux'
        ? [
            "- On Linux, FFmpeg links `libpulse` dynamically for its `pulse` input and uses the host's library, which is not bundled.",
          ]
        : []),
    ].join('\n'),
    fence(licenses.ffmpeg),
    ...(os === 'win32'
      ? [
          `## ${versions.winpthreads.name}`,
          [
            `- License: ${versions.winpthreads.license}`,
            `- The toolchain links it statically into \`bin/ffmpeg.exe\`.`,
            `- Source: ${versions.winpthreads.repository} (license text from ${versions.winpthreads.licenseUrl})`,
          ].join('\n'),
          fence(licenses.winpthreads),
        ]
      : []),
    `## whisper.cpp ${whisperCpp.version}`,
    [
      `- License: ${whisperCpp.license}`,
      `- Bundled files: \`bin/whisper-cli${exe}\`, \`bin/*whisper*\`, and \`bin/*ggml*\` (the shared libraries and the CPU backend variants)`,
      `- Source: ${whisperCpp.repository} at commit ${whisperCpp.commit} (${whisperCpp.url}, SHA-256 ${whisperCpp.sha256})`,
    ].join('\n'),
    fence(licenses.whisperCpp),
    `## ${vadModel.name}`,
    [
      `- License: ${vadModel.license}`,
      `- Bundled file: \`models/${vadModel.file}\` (SHA-256 ${vadModel.sha256})`,
      `- Source of the converted model: ${vadModel.url}`,
      `- Original model: ${vadModel.repository}`,
    ].join('\n'),
    fence(licenses.sileroVad),
    `## ${whisperModel.name}`,
    [
      `- License: ${whisperModel.license}`,
      `- The model is not bundled. The extension downloads \`${whisperModel.file}\` on first use from ${whisperModel.url} (SHA-256 ${whisperModel.sha256}).`,
      `- Original model: ${whisperModel.repository}`,
    ].join('\n'),
    fence(licenses.openaiWhisper),
  ];
  return `${sections.join('\n\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (target === undefined) {
    throw new Error('Usage: node scripts/generate-notices.mjs <target>');
  }
  const read = (name) => readFileSync(join(HELPER_ROOT, '.build', 'licenses', name), 'utf8');
  const notices = renderNotices({
    versions: loadVersions(),
    target,
    licenses: {
      ffmpeg: read('ffmpeg.txt'),
      whisperCpp: read('whisper.cpp.txt'),
      sileroVad: read('silero-vad.txt'),
      openaiWhisper: read('openai-whisper.txt'),
      ...(osOfTarget(target) === 'win32' ? { winpthreads: read('winpthreads.txt') } : {}),
    },
  });
  writeFileSync(join(HELPER_ROOT, 'ThirdPartyNotices.md'), notices);
}
