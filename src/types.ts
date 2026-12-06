import type { UsageSummary } from './limits';
import type { Agent } from './store';

// An idle agent disappears from the dashboard this long after its last activity.
export const HIDE_AFTER_MS = 5 * 60_000;

// Only aggregates, file paths and the session title cross into the webview, never message text.
export type AgentView = Omit<Agent, 'cwd' | 'sessionId'>;

export interface Snapshot {
  now: number;
  agents: AgentView[];
  summary: UsageSummary;
}

export type HostMessage = { type: 'snapshot'; snapshot: Snapshot };
export type WebviewMessage = { type: 'ready' };
