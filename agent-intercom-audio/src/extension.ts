import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import {
  FALLBACK_BUILD_MARKER,
  PROTOCOL_VERSION_COMMAND,
  getProtocolVersionResult,
} from './protocol';

export function activate(context: vscode.ExtensionContext): void {
  const isFallbackBuild = existsSync(join(context.extensionPath, FALLBACK_BUILD_MARKER));
  context.subscriptions.push(
    vscode.commands.registerCommand(PROTOCOL_VERSION_COMMAND, () =>
      getProtocolVersionResult(process.platform, process.arch, isFallbackBuild),
    ),
  );
}

export function deactivate(): void {}
