import type { UsageSummary } from './limits';
import type { Agent } from './store';

// Only aggregates, file paths and the session title cross into the webview, never message text.
export type AgentView = Omit<Agent, 'cwd' | 'sessionId'>;

export interface Snapshot {
  now: number;
  agents: AgentView[];
  summary: UsageSummary;
}

export type HostMessage = { type: 'snapshot'; snapshot: Snapshot };
export type WebviewMessage = { type: 'ready' };
