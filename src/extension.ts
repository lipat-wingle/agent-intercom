import * as os from 'node:os';
import * as vscode from 'vscode';
import {
  discoverLocalAgentHosts,
  userDataPathCandidates,
  userDataPathFromGlobalStorage,
} from './ahp';
import { ConversationController } from './conversation';
import { ConnectionManager, secretTokenStore, windowConnectionUi } from './ui';

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('Agent Intercom', { log: true });
  const controller = new ConversationController();
  const connection = new ConnectionManager({
    controller,
    ui: windowConnectionUi,
    log,
    tokens: secretTokenStore(context.secrets),
    getSetting: (key) => vscode.workspace.getConfiguration().get(key),
    discoverLocalHosts: () =>
      discoverLocalAgentHosts(
        userDataPathCandidates({
          activeUserDataPath: userDataPathFromGlobalStorage(context.globalStorageUri.fsPath),
          quality: vscode.env.appName.includes('Insiders') ? 'insider' : 'stable',
          platform: process.platform,
          env: process.env,
          homedir: os.homedir(),
        }),
      ),
    setContext: (key, value) => void vscode.commands.executeCommand('setContext', key, value),
    clientInfo: {
      name: 'agent-intercom',
      version: (context.extension.packageJSON as { version: string }).version,
    },
  });
  context.subscriptions.push(
    log,
    connection,
    vscode.commands.registerCommand('agentIntercom.connect', () => connection.connect()),
    vscode.commands.registerCommand('agentIntercom.createChannel', () =>
      connection.createChannel(),
    ),
    vscode.commands.registerCommand('agentIntercom.resumeChannel', () =>
      connection.resumeChannel(),
    ),
    vscode.commands.registerCommand('agentIntercom.disconnect', () => connection.disconnect()),
    vscode.commands.registerCommand('agentIntercom.testAhpConnection', () =>
      connection.testConnection(),
    ),
    vscode.commands.registerCommand('agentIntercom.setConnectionToken', () =>
      connection.setConnectionToken(),
    ),
    vscode.commands.registerCommand('agentIntercom.clearConnectionToken', () =>
      connection.clearConnectionToken(),
    ),
  );
}

export function deactivate(): void {}
