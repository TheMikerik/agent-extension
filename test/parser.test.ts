import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFile, copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLine, TranscriptReader, type TranscriptEvent, type Usage } from '../src/parser.ts';

const fixture = (name: string) => join(import.meta.dirname, 'fixtures', name);

function sumUsage(events: TranscriptEvent[]): Usage {
  const total: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 };
  for (const e of events) {
    if (e.type !== 'usage') continue;
    for (const k of Object.keys(total) as (keyof Usage)[]) total[k] += e.usage[k];
  }
  return total;
}

test('sums usage once per message id', async () => {
  const events = await new TranscriptReader(fixture('session.jsonl')).readNew();
  assert.deepEqual(events.filter((e) => e.type === 'usage').map((e) => e.messageId), ['msg_A', 'msg_B', 'msg_C']);
  assert.deepEqual(sumUsage(events), { input: 6, output: 514, cacheRead: 182677, cacheWrite5m: 500, cacheWrite1h: 7516 });
});

test('extracts tools with file_path, thinking, title and turn end', async () => {
  const events = await new TranscriptReader(fixture('session.jsonl')).readNew();
  const tools = events.filter((e) => e.type === 'tool');
  assert.deepEqual(tools.map((t) => [t.name, t.filePath]), [
    ['Read', '/home/demo/project/src/app.ts'],
    ['Edit', '/home/demo/project/src/app.ts'],
  ]);
  assert.equal(events.filter((e) => e.type === 'thinking').length, 1);
  assert.deepEqual(events.find((e) => e.type === 'title'), { type: 'title', title: 'Fix the bug in app' });
  const usage = events.filter((e) => e.type === 'usage');
  assert.equal(usage.at(-1)?.stopReason, 'end_turn');
  assert.deepEqual(events.find((e) => e.type === 'meta'), {
    type: 'meta', timestamp: '2026-11-26T11:49:00.000Z', cwd: '/home/demo/project', gitBranch: 'main', agentId: undefined,
  });
});

test('ignores unknown types and invalid JSON without throwing', () => {
  assert.deepEqual(parseLine('{"type":"data-flow-records","records":[]}'), []);
  assert.deepEqual(parseLine('{"this is not json'), []);
  assert.deepEqual(parseLine('null'), []);
  assert.deepEqual(parseLine('{"type":"assistant","message":{"content":"oops"}}').map((e) => e.type), ['meta']);
});

test('emits prompt only for text typed by the user', () => {
  const user = (content: string, extra = '') => parseLine(`{"type":"user"${extra},"message":{"role":"user","content":${content}},"timestamp":"t"}`).map((e) => e.type);
  assert.deepEqual(user('[{"type":"text","text":"Fix the bug"}]'), ['meta', 'prompt']);
  assert.deepEqual(user('"Find the config"'), ['meta', 'prompt']);
  assert.deepEqual(user('[{"type":"tool_result","tool_use_id":"x","content":"ok"}]'), ['meta', 'toolResult']);
  assert.deepEqual(user('"<system-reminder>x</system-reminder>"'), ['meta']);
  assert.deepEqual(user('"Caveat"', ',"isMeta":true'), ['meta']);
});

test('detects a user interruption as turn end', () => {
  const line = '{"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user]"}]},"timestamp":"t"}';
  assert.deepEqual(parseLine(line).map((e) => e.type), ['meta', 'interrupted']);
});

test('reads subagent transcripts with agentId', async () => {
  const events = await new TranscriptReader(fixture('subagent.jsonl')).readNew();
  const meta = events.find((e) => e.type === 'meta');
  assert.equal(meta?.type === 'meta' && meta.agentId, 'a1cf2d895acf72cca');
  assert.deepEqual(sumUsage(events), { input: 10, output: 30, cacheRead: 0, cacheWrite5m: 2000, cacheWrite1h: 0 });
});

test('leaves an incomplete last line for the next read', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-ext-'));
  const path = join(dir, 't.jsonl');
  await copyFile(fixture('truncated.jsonl'), path);
  const reader = new TranscriptReader(path);

  const first = await reader.readNew();
  assert.deepEqual(first.filter((e) => e.type !== 'meta').map((e) => e.type), ['usage', 'title']);
  assert.deepEqual(await reader.readNew(), []);

  await appendFile(path, 'age","role":"assistant","content":[{"type":"text","text":"Bye"}],"stop_reason":"end_turn","usage":{"input_tokens":1,"output_tokens":2}},"type":"assistant","timestamp":"2026-11-26T13:00:05.000Z"}\n');
  const second = await reader.readNew();
  const usage = second.find((e) => e.type === 'usage');
  assert.equal(usage?.type === 'usage' && usage.messageId, 'msg_T2');
});

test('dedupes a message id split across separate reads', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-ext-'));
  const path = join(dir, 's.jsonl');
  const lines = (await readFile(fixture('session.jsonl'), 'utf8')).split('\n');
  await writeFile(path, lines.slice(0, 3).join('\n') + '\n');
  const reader = new TranscriptReader(path);
  const first = await reader.readNew();
  await appendFile(path, lines.slice(3).join('\n'));
  const second = await reader.readNew();
  assert.deepEqual(sumUsage([...first, ...second]).output, 514);
});

test('starts over when the file shrinks', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agent-ext-'));
  const path = join(dir, 'r.jsonl');
  await copyFile(fixture('session.jsonl'), path);
  const reader = new TranscriptReader(path);
  await reader.readNew();
  await copyFile(fixture('subagent.jsonl'), path);
  assert.equal(sumUsage(await reader.readNew()).output, 30);
});

test('reports tool results with their error flag and API errors', () => {
  const result = (extra: string) => parseLine(`{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"x"${extra}}]},"timestamp":"t"}`).filter((e) => e.type === 'toolResult');
  assert.deepEqual(result(''), [{ type: 'toolResult', error: false, timestamp: 't' }]);
  assert.deepEqual(result(',"is_error":true'), [{ type: 'toolResult', error: true, timestamp: 't' }]);
  const api = parseLine('{"type":"assistant","isApiErrorMessage":true,"message":{"role":"assistant","content":[{"type":"text","text":"API Error"}]},"timestamp":"t"}');
  assert.deepEqual(api.map((e) => e.type), ['meta', 'apiError']);
});
