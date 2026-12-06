import * as vscode from 'vscode';
import { AgentPanel } from './panel';

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('agentExtension.open', () => AgentPanel.show(context.extensionUri)),
  );
}

export function deactivate() {}
