import type { Usage } from './parser';

export const LIMIT_WINDOW_MS = 5 * 60 * 60_000;
export const STATS_WINDOW_MS = 7 * 24 * 60 * 60_000;

// One assistant message. `tokens` leaves out cache reads: they are 10-20x cheaper than input
// and would otherwise dominate every total (a long session reads tens of millions).
export interface UsageEntry {
  at: number;
  project: string;
  tokens: number;
  cost: number;
}

export interface Totals {
  tokens: number;
  cost: number;
}

export interface UsageSummary {
  limit: Totals & { budget: number; ratio: number };
  today: Totals;
  week: Totals;
  byProject: { project: string; today: Totals; week: Totals }[];
}

export function countedTokens(u: Usage): number {
  return u.input + u.output + u.cacheWrite5m + u.cacheWrite1h;
}

export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function summarize(entries: UsageEntry[], now: number, budgetTokens: number): UsageSummary {
  const zero = (): Totals => ({ tokens: 0, cost: 0 });
  const add = (t: Totals, e: UsageEntry) => {
    t.tokens += e.tokens;
    t.cost += e.cost;
  };
  const limit = zero();
  const today = zero();
  const week = zero();
  const projects = new Map<string, { project: string; today: Totals; week: Totals }>();
  const dayStart = startOfDay(now);

  for (const e of entries) {
    if (e.at > now) continue;
    if (e.at > now - LIMIT_WINDOW_MS) add(limit, e);
    if (e.at <= now - STATS_WINDOW_MS) continue;
    let p = projects.get(e.project);
    if (!p) projects.set(e.project, (p = { project: e.project, today: zero(), week: zero() }));
    add(week, e);
    add(p.week, e);
    if (e.at >= dayStart) {
      add(today, e);
      add(p.today, e);
    }
  }
  return {
    limit: { ...limit, budget: budgetTokens, ratio: budgetTokens > 0 ? limit.tokens / budgetTokens : 0 },
    today,
    week,
    byProject: [...projects.values()].sort((a, b) => b.week.cost - a.week.cost),
  };
}
