import * as vscode from 'vscode';
import { homedir } from 'os';
import { join } from 'path';
import { AgentPanel } from './panel';
import { Store } from './store';
import type { Snapshot } from './types';
import { TranscriptWatcher } from './watcher';

const THROTTLE_MS = 250;
const TICK_MS = 1000;

export function activate(context: vscode.ExtensionContext) {
  const store = new Store();

  const snapshot = (): Snapshot => {
    const config = vscode.workspace.getConfiguration('agentExtension');
    const now = Date.now();
    const agents = store.snapshot(now, config.get<number>('contextWindowTokens')).map(({ cwd, sessionId, ...a }) => a);
    return { now, agents, summary: store.summary(config.get<number>('limitBudgetTokens', 4_000_000), now) };
  };

  // Only sends when something besides the clock changed; the webview ticks elapsed times itself.
  let lastSent = '';
  const push = () => {
    if (!AgentPanel.isOpen()) return;
    const s = snapshot();
    const key = JSON.stringify({ ...s, now: 0 });
    if (key === lastSent) return;
    lastSent = key;
    AgentPanel.post({ type: 'snapshot', snapshot: s });
  };

  let pending: NodeJS.Timeout | undefined;
  const watcher = new TranscriptWatcher(join(homedir(), '.claude', 'projects'), (path, events) => {
    store.apply(path, events);
    pending ??= setTimeout(() => {
      pending = undefined;
      push();
    }, THROTTLE_MS);
  });
  void watcher.start();
  const timer = setInterval(push, TICK_MS);

  context.subscriptions.push(
    { dispose: () => { clearInterval(timer); clearTimeout(pending); watcher.dispose(); } },
    vscode.commands.registerCommand('agentExtension.open', () =>
      AgentPanel.show(context.extensionUri, () => {
        lastSent = '';
        push();
      }),
    ),
  );
}

export function deactivate() {}
