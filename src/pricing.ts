import type { Usage } from './parser';

// USD per 1M tokens. Opus and Sonnet are verified against Claude Code's own `cost-state` records;
// cache write is 1.25x (5m) and 2x (1h) of input, cache read varies by model.
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  contextWindow: number;
  // Prompts above this many tokens cost `longContextFactor` times more.
  longContextAbove?: number;
  longContextFactor?: number;
}

const PRICES: Record<string, Price> = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2, cacheWrite5m: 10, cacheWrite1h: 16, contextWindow: 1_000_000 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8, contextWindow: 1_000_000 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4, contextWindow: 1_000_000 },
  'claude-haiku-5-5': {
    input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite5m: 0.125, cacheWrite1h: 0.2, contextWindow: 1_000_000,
    longContextAbove: 100_000, longContextFactor: 5,
  },
};

const FALLBACK_MODEL = 'claude-opus-5-5';
const FALLBACK_CONTEXT_WINDOW = 200_000;

// Unknown models take the price of the current model of the same family and are flagged as estimated.
export function priceFor(model: string): { price: Price; estimated: boolean } {
  const exact = PRICES[model];
  if (exact) return { price: exact, estimated: false };
  const family = ['fable', 'opus', 'sonnet', 'haiku'].find((f) => model.includes(f));
  const sameFamily = Object.keys(PRICES).find((k) => family && k.includes(family));
  const base = PRICES[sameFamily ?? FALLBACK_MODEL];
  return { price: { ...base, contextWindow: FALLBACK_CONTEXT_WINDOW }, estimated: true };
}

export function promptTokens(u: Usage): number {
  return u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h;
}

export function costOf(model: string, u: Usage): { cost: number; estimated: boolean } {
  const { price: p, estimated } = priceFor(model);
  const factor = p.longContextAbove && promptTokens(u) > p.longContextAbove ? p.longContextFactor ?? 1 : 1;
  const cost =
    (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead +
      u.cacheWrite5m * p.cacheWrite5m + u.cacheWrite1h * p.cacheWrite1h) * factor / 1_000_000;
  return { cost, estimated };
}
