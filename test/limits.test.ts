import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costOf, priceFor } from '../src/pricing.ts';
import { summarize, type UsageEntry } from '../src/limits.ts';

const usage = (u: Partial<Record<'input' | 'output' | 'cacheRead' | 'cacheWrite5m' | 'cacheWrite1h', number>>) =>
  ({ input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, ...u });

test('prices every usage component per model', () => {
  // Matches costUSD in a real Claude Code cost-state record for claude-opus-5-5.
  const opus = costOf('claude-opus-5-5', usage({ input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite5m: 1_000_000, cacheWrite1h: 1_000_000 }));
  assert.deepEqual(opus, { cost: 4 + 20 + 0.2 + 5 + 8, estimated: false });
  assert.equal(costOf('claude-sonnet-5-5', usage({ output: 500_000 })).cost, 5);
});

test('applies the long context rate above the threshold', () => {
  assert.equal(costOf('claude-haiku-5-5', usage({ input: 100_000 })).cost, 0.01);
  assert.ok(Math.abs(costOf('claude-haiku-5-5', usage({ input: 100_001 })).cost - 0.0500005) < 1e-9);
});

test('falls back to the same family for unknown models and marks the cost as estimated', () => {
  const r = costOf('claude-sonnet-9', usage({ input: 1_000_000 }));
  assert.deepEqual(r, { cost: 2, estimated: true });
  assert.equal(priceFor('something-else').price.input, 4);
  assert.equal(priceFor('something-else').price.contextWindow, 200_000);
});

test('counts only the last 5 hours toward the limit', () => {
  const now = new Date(2026, 11, 6, 15, 0).getTime();
  const h = 60 * 60_000;
  const entries: UsageEntry[] = [
    { at: now - 5 * h - 1, project: 'a', tokens: 1000, cost: 1 },
    { at: now - 5 * h + 1, project: 'a', tokens: 200, cost: 0.2 },
    { at: now - 1, project: 'b', tokens: 300, cost: 0.3 },
    { at: now + 1000, project: 'b', tokens: 9999, cost: 9 },
  ];
  const s = summarize(entries, now, 1000);
  assert.equal(s.limit.tokens, 500);
  assert.equal(s.limit.ratio, 0.5);
  assert.equal(s.today.tokens, 1500);
  assert.equal(s.week.tokens, 1500);
  assert.deepEqual(s.byProject.map((p) => [p.project, p.week.tokens]), [['a', 1200], ['b', 300]]);
});

test('splits today from the last 7 days', () => {
  const now = new Date(2026, 11, 6, 1, 0).getTime();
  const day = 24 * 60 * 60_000;
  const entries: UsageEntry[] = [
    { at: now - 2 * 60 * 60_000, project: 'a', tokens: 10, cost: 1 },
    { at: now - 6 * day, project: 'a', tokens: 20, cost: 2 },
    { at: now - 8 * day, project: 'a', tokens: 40, cost: 4 },
  ];
  const s = summarize(entries, now, 0);
  assert.deepEqual(s.today, { tokens: 0, cost: 0 });
  assert.deepEqual(s.week, { tokens: 30, cost: 3 });
  assert.equal(s.limit.tokens, 10);
  assert.equal(s.limit.ratio, 0);
});
