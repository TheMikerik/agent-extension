import { basename, sep } from 'node:path';
import { STATS_WINDOW_MS, countedTokens, summarize, type UsageEntry, type UsageSummary } from './limits';
import type { TranscriptEvent, Usage } from './parser';
import { costOf, priceFor, promptTokens } from './pricing';
import { HIDE_AFTER_MS } from './types';

export type AgentState = 'working' | 'idle';
// waiting: a tool call has no result yet, most likely a permission prompt or a question for the user.
// error: the last reply was an API error (rate limit, overload, ...).
export type Attention = 'waiting' | 'error';

export interface RecentTool {
  name: string;
  file?: string;
  at: number;
}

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
  recentTools: RecentTool[];
  attention?: Attention;
  startedAt: number;
  lastActivityAt: number;
  state: AgentState;
}

// An open turn with no new line for this long is treated as abandoned (crash, closed terminal).
const STALE_TURN_MS = 10 * 60_000;
// A tool call unanswered this long counts as waiting for the user. Long Bash commands can trigger it too.
const WAITING_AFTER_MS = 20_000;
const ASKS_USER = new Set(['AskUserQuestion', 'ExitPlanMode']);
// These wait for subagents, not for the user.
const DELEGATES = new Set(['Task', 'Agent']);
const RECENT_TOOLS = 5;

interface AgentRecord extends Omit<Agent, 'name' | 'state' | 'contextWindow' | 'attention'> {
  turnOpen: boolean;
  pendingTool?: string;
  pendingSince?: number;
  errored: boolean;
  nameNumber?: number;
  nameProject?: string;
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
  private usedNumbers = new Map<string, Set<number>>();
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
        cost: 0, costEstimated: false, contextTokens: 0, recentTools: [], startedAt: 0, lastActivityAt: 0, turnOpen: false, errored: false,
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
        this.usedNumbers.get(r.nameProject ?? '')?.delete(r.nameNumber);
        r.nameNumber = undefined;
      }
    }
    visible.sort((a, b) => a.r.startedAt - b.r.startedAt);
    for (const { r } of visible) {
      if (r.nameNumber !== undefined) continue;
      r.nameProject = r.project;
      r.nameNumber = this.nextNumber(r.project);
    }
    visible.sort((a, b) => a.r.nameProject!.localeCompare(b.r.nameProject!) || a.r.nameNumber! - b.r.nameNumber!);

    return visible.map(({ r, state }) => {
      const { turnOpen, nameNumber, nameProject, pendingTool, pendingSince, errored, ...agent } = r;
      const window = contextWindow || priceFor(r.model).price.contextWindow;
      return { ...agent, tokens: { ...r.tokens }, recentTools: [...r.recentTools], contextWindow: window, name: `${label(nameProject!)} ${nameNumber}`, state, attention: attentionOf(r, state, now) };
    });
  }

  // Numbers are per project, so the second agent of "agent-extension" is "agent extension 2".
  private nextNumber(project: string) {
    let used = this.usedNumbers.get(project);
    if (!used) this.usedNumbers.set(project, (used = new Set()));
    let n = 1;
    while (used.has(n)) n++;
    used.add(n);
    return n;
  }
}

function label(project: string) {
  return project.replace(/[-_]+/g, ' ').trim() || 'Agent';
}

function attentionOf(r: AgentRecord, state: AgentState, now: number): Attention | undefined {
  if (r.errored) return 'error';
  if (state !== 'working' || r.pendingSince === undefined || !r.pendingTool || DELEGATES.has(r.pendingTool)) return undefined;
  return ASKS_USER.has(r.pendingTool) || now - r.pendingSince >= WAITING_AFTER_MS ? 'waiting' : undefined;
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
      r.pendingTool = r.pendingSince = undefined;
      r.errored = false;
      break;
    case 'usage':
      if (e.model !== '<synthetic>') {
        r.model = e.model;
        r.errored = false;
      }
      for (const k of Object.keys(r.tokens) as (keyof Usage)[]) r.tokens[k] += e.usage[k];
      r.contextTokens = promptTokens(e.usage);
      r.turnOpen = e.stopReason === 'tool_use';
      break;
    case 'tool':
      r.currentTool = e.name;
      r.currentFile = e.filePath;
      r.recentTools = [...r.recentTools, { name: e.name, file: e.filePath, at: Date.parse(e.timestamp) }].slice(-RECENT_TOOLS);
      if (r.pendingSince === undefined) {
        r.pendingTool = e.name;
        r.pendingSince = Date.parse(e.timestamp);
      }
      // Subagents end with a handback tool call instead of end_turn.
      if (e.name === 'SubagentHandback') {
        r.turnOpen = false;
        r.pendingTool = r.pendingSince = undefined;
      }
      break;
    case 'toolResult':
      r.pendingTool = r.pendingSince = undefined;
      break;
    case 'apiError':
      r.errored = true;
      r.turnOpen = false;
      break;
    case 'thinking':
      r.currentTool = r.currentFile = undefined;
      break;
    case 'interrupted':
      r.turnOpen = false;
      r.pendingTool = r.pendingSince = undefined;
      break;
    case 'title':
      r.title = e.title;
      break;
  }
}
