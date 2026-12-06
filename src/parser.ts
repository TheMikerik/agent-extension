import { open } from 'node:fs/promises';

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
}

export type TranscriptEvent =
  | { type: 'meta'; timestamp: string; cwd?: string; gitBranch?: string; agentId?: string }
  | { type: 'usage'; messageId: string; model: string; usage: Usage; stopReason: string | null; timestamp: string }
  | { type: 'tool'; name: string; filePath?: string; timestamp: string }
  | { type: 'thinking'; timestamp: string }
  | { type: 'interrupted'; timestamp: string }
  | { type: 'prompt'; timestamp: string }
  | { type: 'toolResult'; error: boolean; timestamp: string }
  | { type: 'apiError'; timestamp: string }
  | { type: 'title'; title: string };

export function parseLine(line: string): TranscriptEvent[] {
  try {
    return parseObject(JSON.parse(line));
  } catch {
    return [];
  }
}

function parseObject(o: any): TranscriptEvent[] {
  if (!o || typeof o !== 'object') return [];
  if (o.type === 'ai-title') return typeof o.aiTitle === 'string' ? [{ type: 'title', title: o.aiTitle }] : [];
  if (o.type !== 'user' && o.type !== 'assistant') return [];

  const timestamp = String(o.timestamp ?? '');
  const events: TranscriptEvent[] = [
    { type: 'meta', timestamp, cwd: o.cwd, gitBranch: o.gitBranch, agentId: o.agentId },
  ];
  const m = o.message;
  if (!m || typeof m !== 'object') return events;
  if (o.type === 'user') {
    for (const b of Array.isArray(m.content) ? m.content : []) {
      if (b?.type === 'tool_result') events.push({ type: 'toolResult', error: b.is_error === true, timestamp });
    }
    const texts = userTexts(m.content);
    if (texts.some((t) => t.startsWith('[Request interrupted by user'))) events.push({ type: 'interrupted', timestamp });
    else if (!o.isMeta && texts.length && !texts[0].startsWith('<')) events.push({ type: 'prompt', timestamp });
    return events;
  }

  if (typeof m.id === 'string' && m.usage) {
    events.push({
      type: 'usage',
      messageId: m.id,
      model: String(m.model ?? 'unknown'),
      usage: toUsage(m.usage),
      stopReason: m.stop_reason ?? null,
      timestamp,
    });
  }
  if (o.isApiErrorMessage === true) events.push({ type: 'apiError', timestamp });
  for (const b of Array.isArray(m.content) ? m.content : []) {
    if (b?.type === 'tool_use') {
      const filePath = b.input?.file_path ?? b.input?.notebook_path;
      events.push({ type: 'tool', name: String(b.name), filePath: typeof filePath === 'string' ? filePath : undefined, timestamp });
    } else if (b?.type === 'thinking') {
      events.push({ type: 'thinking', timestamp });
    }
  }
  return events;
}

// Text of a user line; empty for tool results. Text starting with '<' is injected by Claude Code
// (system reminders, local slash command output), not typed by the user.
function userTexts(content: any): string[] {
  if (typeof content === 'string') return [content];
  if (!Array.isArray(content) || content.some((b) => b?.type === 'tool_result')) return [];
  return content.map((b) => b?.text).filter((t): t is string => typeof t === 'string');
}

function toUsage(u: any): Usage {
  const n = (v: unknown) => (typeof v === 'number' ? v : 0);
  const c = u.cache_creation;
  // Entries without the 5m/1h breakdown count the whole cache write as 5m.
  return {
    input: n(u.input_tokens),
    output: n(u.output_tokens),
    cacheRead: n(u.cache_read_input_tokens),
    cacheWrite5m: c ? n(c.ephemeral_5m_input_tokens) : n(u.cache_creation_input_tokens),
    cacheWrite1h: c ? n(c.ephemeral_1h_input_tokens) : 0,
  };
}

export class TranscriptReader {
  private offset = 0;
  private seenMessages = new Set<string>();

  readonly path: string;

  constructor(path: string) {
    this.path = path;
  }

  async readNew(): Promise<TranscriptEvent[]> {
    const fh = await open(this.path, 'r');
    try {
      const { size } = await fh.stat();
      if (size < this.offset) this.reset();
      if (size === this.offset) return [];
      const buf = Buffer.alloc(size - this.offset);
      const { bytesRead } = await fh.read(buf, 0, buf.length, this.offset);
      return this.consume(buf.subarray(0, bytesRead));
    } finally {
      await fh.close();
    }
  }

  private consume(buf: Buffer): TranscriptEvent[] {
    // Only complete lines are consumed; a partial last line is re-read next time.
    const end = buf.lastIndexOf(0x0a);
    if (end < 0) return [];
    this.offset += end + 1;
    const events: TranscriptEvent[] = [];
    for (const line of buf.toString('utf8', 0, end).split('\n')) {
      if (!line.trim()) continue;
      for (const e of parseLine(line)) {
        if (e.type === 'usage') {
          if (this.seenMessages.has(e.messageId)) continue;
          this.seenMessages.add(e.messageId);
        }
        events.push(e);
      }
    }
    return events;
  }

  private reset() {
    this.offset = 0;
    this.seenMessages.clear();
  }
}
