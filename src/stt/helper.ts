// The command ID, protocol version, and result format are shared with `agent-intercom-audio`
// (agent-intercom-audio/src/protocol.ts). Released helpers keep them compatible.
export const HELPER_PROTOCOL_VERSION_COMMAND = 'agentIntercomAudio.getProtocolVersion';

export const EXPECTED_HELPER_PROTOCOL_VERSION = 1;

export type HelperCheckResult =
  | { status: 'ok' }
  // The helper is missing, answers with another version, or answers in an unknown format.
  // The user is asked to update both extensions.
  | { status: 'versionMismatch' }
  | { status: 'unsupportedPlatform' };

export type ExecuteCommand = (command: string) => PromiseLike<unknown>;

// Checks the helper before voice turns on and before the microphone list is shown. The version is
// checked first so that a helper whose result has another shape is reported as a mismatch.
export async function checkHelperProtocol(
  executeCommand: ExecuteCommand,
): Promise<HelperCheckResult> {
  let result: unknown;
  try {
    result = await executeCommand(HELPER_PROTOCOL_VERSION_COMMAND);
  } catch {
    return { status: 'versionMismatch' };
  }
  if (
    typeof result !== 'object' ||
    result === null ||
    (result as { protocolVersion?: unknown }).protocolVersion !== EXPECTED_HELPER_PROTOCOL_VERSION
  ) {
    return { status: 'versionMismatch' };
  }
  const { voiceSupported } = result as { voiceSupported?: unknown };
  if (voiceSupported === false) {
    return { status: 'unsupportedPlatform' };
  }
  return voiceSupported === true ? { status: 'ok' } : { status: 'versionMismatch' };
}
