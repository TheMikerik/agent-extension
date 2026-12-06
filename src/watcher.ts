import { watch, type FSWatcher } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { TranscriptReader, type TranscriptEvent } from './parser';

const POLL_MS = 2000;
// Matches the statistics window; older files are read only once they change again.
const MAX_AGE_MS = 7 * 24 * 60 * 60_000;

type Listener = (path: string, events: TranscriptEvent[]) => void;

// fs.watch gives low latency; polling catches whatever it misses.
export class TranscriptWatcher {
  private readonly root: string;
  private readonly listener: Listener;
  private readers = new Map<string, TranscriptReader>();
  private mtimes = new Map<string, number>();
  private pending = new Set<string>();
  private busy = false;
  private fsWatcher?: FSWatcher;
  private timer?: NodeJS.Timeout;

  constructor(root: string, listener: Listener) {
    this.root = root;
    this.listener = listener;
  }

  start(): Promise<void> {
    try {
      this.fsWatcher = watch(this.root, { recursive: true }, (_, file) => {
        if (file?.endsWith('.jsonl')) this.enqueue([join(this.root, file)]);
      });
      this.fsWatcher.on('error', () => {});
    } catch {
      // Root missing or not watchable: polling still works once it appears.
    }
    this.timer = setInterval(() => void this.scan(), POLL_MS);
    return this.scan();
  }

  dispose() {
    this.fsWatcher?.close();
    clearInterval(this.timer);
  }

  private async scan() {
    await this.enqueue(await listTranscripts(this.root));
  }

  private async enqueue(paths: string[]) {
    for (const p of paths) this.pending.add(p);
    if (this.busy) return;
    this.busy = true;
    try {
      for (const p of this.pending) {
        this.pending.delete(p);
        await this.check(p);
      }
    } finally {
      this.busy = false;
    }
  }

  private async check(path: string) {
    let mtime: number;
    try {
      mtime = (await stat(path)).mtimeMs;
    } catch {
      return;
    }
    if (mtime === this.mtimes.get(path)) return;
    this.mtimes.set(path, mtime);
    let reader = this.readers.get(path);
    if (!reader) {
      if (Date.now() - mtime > MAX_AGE_MS) return;
      reader = new TranscriptReader(path);
      this.readers.set(path, reader);
    }
    try {
      const events = await reader.readNew();
      if (events.length) this.listener(path, events);
    } catch {
      // File vanished between stat and read; the next change retries.
    }
  }
}

// <root>/<project>/<session>.jsonl and <root>/<project>/<session>/subagents/agent-<id>.jsonl
async function listTranscripts(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const project of await list(root)) {
    const dir = join(root, project);
    for (const entry of await list(dir)) {
      if (entry.endsWith('.jsonl')) {
        out.push(join(dir, entry));
      } else {
        const subDir = join(dir, entry, 'subagents');
        for (const f of await list(subDir)) if (f.endsWith('.jsonl')) out.push(join(subDir, f));
      }
    }
  }
  return out;
}

async function list(dir: string): Promise<string[]> {
  try {
    return await readdir(dir);
  } catch {
    return [];
  }
}
