import { basename, sep } from 'node:path';
import { STATS_WINDOW_MS, countedTokens, summarize, type UsageEntry, type UsageSummary } from './limits';
import type { TranscriptEvent, Usage } from './parser';
import { costOf, priceFor, promptTokens } from './pricing';

export type AgentState = 'working' | 'idle';

export interface Agent {
  id: string;
  name: string;
  sessionId: string;
  parentId?: string;
  project: string;
  cwd: string;
  branch: string;
  title: string;
  model: string;
  tokens: Usage;
  cost: number;
  costEstimated: boolean;
  contextTokens: number;
  contextWindow: number;
  currentTool?: string;
  currentFile?: string;
  startedAt: number;
  lastActivityAt: number;
  state: AgentState;
}

// An open turn with no new line for this long is treated as abandoned (crash, closed terminal).
const STALE_TURN_MS = 10 * 60_000;
const HIDE_AFTER_MS = 5 * 60_000;

interface AgentRecord extends Omit<Agent, 'name' | 'state' | 'contextWindow'> {
  turnOpen: boolean;
  nameNumber?: number;
}

export function transcriptIdentity(path: string): { id: string; sessionId: string; parentId?: string } | undefined {
  const parts = path.split(sep);
  const file = parts.at(-1) ?? '';
  if (!file.endsWith('.jsonl')) return undefined;
  if (parts.at(-2) === 'subagents' && file.startsWith('agent-')) {
    const sessionId = parts.at(-3) ?? '';
    return { id: file.slice('agent-'.length, -'.jsonl'.length), sessionId, parentId: sessionId };
  }
  const sessionId = file.slice(0, -'.jsonl'.length);
  return { id: sessionId, sessionId };
}

export class Store {
  private records = new Map<string, AgentRecord>();
  private usedNumbers = new Set<number>();
  private usage: UsageEntry[] = [];

  apply(path: string, events: TranscriptEvent[]) {
    const identity = transcriptIdentity(path);
    if (!identity) return;
    let r = this.records.get(identity.id);
    if (!r) {
      r = {
        ...identity,
        project: '', cwd: '', branch: '', title: '', model: '',
        tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
        cost: 0, costEstimated: false, contextTokens: 0, startedAt: 0, lastActivityAt: 0, turnOpen: false,
      };
      this.records.set(identity.id, r);
    }
    for (const e of events) {
      apply(r, e);
      if (e.type === 'usage') {
        const { cost, estimated } = costOf(e.model, e.usage);
        r.cost += cost;
        r.costEstimated ||= estimated;
        const at = Date.parse(e.timestamp);
        if (!Number.isNaN(at)) this.usage.push({ at, project: r.project, tokens: countedTokens(e.usage), cost });
      }
    }
  }

  summary(budgetTokens: number, now = Date.now()): UsageSummary {
    this.usage = this.usage.filter((e) => e.at > now - STATS_WINDOW_MS);
    return summarize(this.usage, now, budgetTokens);
  }

  // Assigns names to newly visible agents and frees names of hidden ones, so call it regularly.
  // contextWindow overrides the model's maximum when set.
  snapshot(now = Date.now(), contextWindow?: number): Agent[] {
    const visible: { r: AgentRecord; state: AgentState }[] = [];
    for (const r of this.records.values()) {
      const quietFor = now - r.lastActivityAt;
      const state: AgentState = r.turnOpen && quietFor < STALE_TURN_MS ? 'working' : 'idle';
      if (state === 'working' || quietFor < HIDE_AFTER_MS) {
        visible.push({ r, state });
      } else if (r.nameNumber !== undefined) {
        this.usedNumbers.delete(r.nameNumber);
        r.nameNumber = undefined;
      }
    }
    visible.sort((a, b) => a.r.startedAt - b.r.startedAt);
    for (const { r } of visible) r.nameNumber ??= this.nextNumber();
    visible.sort((a, b) => a.r.nameNumber! - b.r.nameNumber!);

    return visible.map(({ r, state }) => {
      const { turnOpen, nameNumber, ...agent } = r;
      const window = contextWindow || priceFor(r.model).price.contextWindow;
      return { ...agent, tokens: { ...r.tokens }, contextWindow: window, name: `Agent ${nameNumber}`, state };
    });
  }

  private nextNumber() {
    let n = 1;
    while (this.usedNumbers.has(n)) n++;
    this.usedNumbers.add(n);
    return n;
  }
}

function apply(r: AgentRecord, e: TranscriptEvent) {
  if ('timestamp' in e) {
    const t = Date.parse(e.timestamp);
    if (!Number.isNaN(t)) {
      if (!r.startedAt || t < r.startedAt) r.startedAt = t;
      if (t > r.lastActivityAt) r.lastActivityAt = t;
    }
  }
  switch (e.type) {
    case 'meta':
      if (e.cwd && !r.cwd) {
        r.cwd = e.cwd;
        r.project = basename(e.cwd);
      }
      if (e.gitBranch) r.branch = e.gitBranch;
      break;
    case 'prompt':
      r.turnOpen = true;
      r.currentTool = r.currentFile = undefined;
      break;
    case 'usage':
      if (e.model !== '<synthetic>') r.model = e.model;
      for (const k of Object.keys(r.tokens) as (keyof Usage)[]) r.tokens[k] += e.usage[k];
      r.contextTokens = promptTokens(e.usage);
      r.turnOpen = e.stopReason === 'tool_use';
      break;
    case 'tool':
      r.currentTool = e.name;
      r.currentFile = e.filePath;
      // Subagents end with a handback tool call instead of end_turn.
      if (e.name === 'SubagentHandback') r.turnOpen = false;
      break;
    case 'thinking':
      r.currentTool = r.currentFile = undefined;
      break;
    case 'interrupted':
      r.turnOpen = false;
      break;
    case 'title':
      r.title = e.title;
      break;
  }
}
