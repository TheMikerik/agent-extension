import { HIDE_AFTER_MS, type AgentView } from '../src/types';

export function tok(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

// 1 while working; an idle agent drains to 0 at the moment it disappears from the snapshot.
export function life(a: AgentView, now = Date.now()) {
  if (a.state === 'working') return 1;
  return Math.min(1, Math.max(0, 1 - (now - a.lastActivityAt) / HIDE_AFTER_MS));
}

export function untilHidden(a: AgentView, now = Date.now()) {
  return Math.max(0, a.lastActivityAt + HIDE_AFTER_MS - now);
}
