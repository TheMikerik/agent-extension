import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import type { HostMessage, WebviewMessage } from './types';

export class AgentPanel {
  private static current: AgentPanel | undefined;

  static show(extensionUri: vscode.Uri, onReady: () => void, column: vscode.ViewColumn = vscode.ViewColumn.Active) {
    if (AgentPanel.current) {
      AgentPanel.current.panel.reveal();
      return;
    }
    AgentPanel.current = new AgentPanel(extensionUri, onReady, column);
  }

  static isOpen() {
    return AgentPanel.current !== undefined;
  }

  static post(message: HostMessage) {
    void AgentPanel.current?.panel.webview.postMessage(message);
  }

  private constructor(extensionUri: vscode.Uri, onReady: () => void, column: vscode.ViewColumn) {
    const distUri = vscode.Uri.joinPath(extensionUri, 'dist');
    this.panel = vscode.window.createWebviewPanel('agentExtension', 'Agent Extension', column, {
      enableScripts: true,
      localResourceRoots: [distUri],
      retainContextWhenHidden: true,
    });
    this.panel.webview.html = this.html(this.panel.webview, vscode.Uri.joinPath(distUri, 'webview.js'));
    this.panel.webview.onDidReceiveMessage((m: WebviewMessage) => {
      if (m?.type === 'ready') onReady();
    });
    this.panel.onDidDispose(() => (AgentPanel.current = undefined));
  }

  private readonly panel: vscode.WebviewPanel;

  private html(webview: vscode.Webview, scriptUri: vscode.Uri) {
    const nonce = randomBytes(16).toString('base64');
    const csp = `default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';`;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Agent Extension</title>
</head>
<body>
<div id="root"></div>
<script nonce="${nonce}" src="${webview.asWebviewUri(scriptUri)}"></script>
</body>
</html>`;
  }
}
