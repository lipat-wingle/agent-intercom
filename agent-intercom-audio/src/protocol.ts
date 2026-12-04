// The command ID and result format are shared with `agent-intercom` (src/stt/helper.ts), which
// checks them before turning voice on. Released helpers keep both compatible.
export const PROTOCOL_VERSION_COMMAND = 'agentIntercomAudio.getProtocolVersion';

export const PROTOCOL_VERSION = 1;

export interface ProtocolVersionResult {
  protocolVersion: number;
  voiceSupported: boolean;
}

// Targets that the helper is packaged for with FFmpeg and whisper.cpp. Any other platform gets the
// build without a target, which reports voice as unsupported.
const SUPPORTED_TARGETS: ReadonlySet<string> = new Set([
  'win32-x64',
  'darwin-x64',
  'darwin-arm64',
  'linux-x64',
  'linux-arm64',
]);

// The build without a target contains this file instead of the binaries (scripts/prepare-fallback.mjs).
// The Marketplace serves that build where no target matches, but a platform such as Alpine Linux
// reports a supported `process.platform` and `process.arch` without having a target, so the
// platform alone cannot tell that voice is unsupported.
export const FALLBACK_BUILD_MARKER = 'FALLBACK_BUILD';

export function getProtocolVersionResult(
  platform: string,
  arch: string,
  isFallbackBuild = false,
): ProtocolVersionResult {
  return {
    protocolVersion: PROTOCOL_VERSION,
    voiceSupported: !isFallbackBuild && SUPPORTED_TARGETS.has(`${platform}-${arch}`),
  };
}
