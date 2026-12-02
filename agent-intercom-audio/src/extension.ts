import * as vscode from 'vscode';
import { PROTOCOL_VERSION_COMMAND, getProtocolVersionResult } from './protocol';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand(PROTOCOL_VERSION_COMMAND, () =>
      getProtocolVersionResult(process.platform, process.arch),
    ),
  );
}

export function deactivate(): void {}
