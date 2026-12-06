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

  const open = (column?: vscode.ViewColumn) =>
    AgentPanel.show(context.extensionUri, () => {
      lastSent = '';
      push();
    }, column);

  context.subscriptions.push(
    { dispose: () => { clearInterval(timer); clearTimeout(pending); watcher.dispose(); } },
    vscode.commands.registerCommand('agentExtension.open', () => open()),
  );

  if (vscode.workspace.getConfiguration('agentExtension').get<boolean>('openOnStartup', true)) void openDocked(open);
}

// Opens the panel in a locked group on the right, a quarter of the width. The layout is only
// changed when there is a single group, and the group is only locked when we own it (it was
// created here or is empty), so the user's own editors are never rearranged or locked.
async function openDocked(open: (column: vscode.ViewColumn) => void) {
  const { tabGroups } = vscode.window;
  const exec = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(command, ...args);
  const last = tabGroups.all[tabGroups.all.length - 1];
  let column: vscode.ViewColumn | undefined;
  if (tabGroups.all.length === 1) {
    await exec('vscode.setEditorLayout', { orientation: 0, groups: [{ size: 0.75 }, { size: 0.25 }] });
    column = vscode.ViewColumn.Two;
  } else if (last && !last.tabs.length) {
    column = last.viewColumn;
  }
  open(column ?? vscode.ViewColumn.Beside);
  if (column === undefined) return;
  try {
    await exec('workbench.action.lockEditorGroup');
  } finally {
    await exec('workbench.action.focusFirstEditorGroup');
  }
}

export function deactivate() {}
