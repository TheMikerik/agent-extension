import type { AgentView, HostMessage, Snapshot } from '../src/types';
import { tok } from './format';
import { H, Scene, W } from './scene';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();
const root = document.getElementById('root')!;
let snapshot: Snapshot | undefined;

const FRAME_MS = 33;
const canvas = document.createElement('canvas');
canvas.id = 'scene';
document.body.insertBefore(canvas, root);
const ctx = canvas.getContext('2d')!;
const scene = new Scene(ctx);

// The backing store is an integer multiple of the logical size, so sprite pixels stay crisp at any width.
new ResizeObserver(() => {
  const k = Math.max(1, Math.ceil((canvas.clientWidth * devicePixelRatio) / W));
  canvas.width = W * k;
  canvas.height = H * k;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingEnabled = false;
  scene.draw(performance.now());
}).observe(canvas);

new MutationObserver(() => scene.refreshTheme()).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });

let raf = 0;
let last = 0;
function frame(t: number) {
  if (document.hidden) {
    raf = 0;
    return;
  }
  if (t - last >= FRAME_MS) {
    scene.step(Math.min(0.1, (t - last) / 1000), t);
    last = t;
  }
  raf = requestAnimationFrame(frame);
}
function startLoop() {
  if (raf || document.hidden) return;
  last = performance.now();
  raf = requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', startLoop);
startLoop();

const style = document.createElement('style');
style.textContent = `
  #scene { display: block; width: 100%; max-width: calc(70vh * 16 / 9); aspect-ratio: 16 / 9; image-rendering: pixelated; }
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
  h2 { font-size: 1.1em; margin: 1.2em 0 0.4em; }
  table { border-collapse: collapse; width: 100%; }
  th, td { text-align: left; padding: 3px 8px; border-bottom: 1px solid var(--vscode-panel-border); white-space: nowrap; }
  th { color: var(--vscode-descriptionForeground); font-weight: normal; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .muted { color: var(--vscode-descriptionForeground); }
  .working { color: var(--vscode-charts-green); }
  .bar { display: inline-block; width: 60px; height: 6px; background: var(--vscode-editorWidget-border); vertical-align: middle; margin-right: 6px; }
  .bar > span { display: block; height: 100%; background: var(--vscode-progressBar-background); }
`;
document.head.appendChild(style);

window.addEventListener('message', (e: MessageEvent<HostMessage>) => {
  if (e.data?.type !== 'snapshot') return;
  snapshot = e.data.snapshot;
  scene.setAgents(snapshot.agents);
  render();
});
setInterval(render, 1000);
vscode.postMessage({ type: 'ready' });

function render() {
  if (!snapshot) return;
  const { agents, summary: s } = snapshot;
  const running = agents.filter((a) => a.state === 'working').length;
  const names = new Map(agents.map((a) => [a.id, a.name]));
  root.innerHTML = `
    <p>
      <b>${running}</b> running · 5h limit ${bar(s.limit.ratio)}${pct(s.limit.ratio)} (${tok(s.limit.tokens)} / ${tok(s.limit.budget)}, ${usd(s.limit.cost)})
      · today ${tok(s.today.tokens)} ${usd(s.today.cost)} · 7 days ${tok(s.week.tokens)} ${usd(s.week.cost)}
    </p>
    <h2>Agents</h2>
    ${agents.length ? agentTable(agents, names) : '<p class="muted">No agents running.</p>'}
    <h2>Projects</h2>
    <table>
      <tr><th>Project</th><th class="num">Today</th><th class="num">7 days</th></tr>
      ${s.byProject.map((p) => `<tr><td>${esc(p.project)}</td><td class="num">${usd(p.today.cost)}</td><td class="num">${usd(p.week.cost)}</td></tr>`).join('')}
    </table>`;
}

function agentTable(agents: AgentView[], names: Map<string, string>) {
  const now = Date.now();
  const rows = agents.map((a) => {
    const parent = a.parentId ? ` <span class="muted">↳ ${esc(names.get(a.parentId) ?? 'subagent')}</span>` : '';
    const file = a.currentFile ? ` <span title="${esc(a.currentFile)}">${esc(a.currentFile.split('/').pop() ?? '')}</span>` : '';
    const ctx = a.contextWindow ? a.contextTokens / a.contextWindow : 0;
    return `<tr>
      <td>${esc(a.name)}${parent}</td>
      <td class="${a.state}">${a.state}</td>
      <td>${esc(a.project)}</td>
      <td class="muted">${esc(a.title)}</td>
      <td>${esc(a.currentTool ?? (a.state === 'working' ? 'thinking' : ''))}${file}</td>
      <td class="num">${tok(a.tokens.output)}</td>
      <td class="num">${usd(a.cost)}${a.costEstimated ? '~' : ''}</td>
      <td>${bar(ctx)}${tok(a.contextTokens)}</td>
      <td class="num">${duration(a.lastActivityAt - a.startedAt)}</td>
      <td class="num muted">${duration(now - a.lastActivityAt)} ago</td>
    </tr>`;
  });
  return `<table>
    <tr><th>Agent</th><th>State</th><th>Project</th><th>Title</th><th>Doing</th><th class="num">Output</th><th class="num">Cost</th><th>Context</th><th class="num">Ran</th><th class="num">Last</th></tr>
    ${rows.join('')}
  </table>`;
}

function bar(ratio: number) {
  return `<span class="bar"><span style="width:${Math.min(100, Math.round(ratio * 100))}%"></span></span>`;
}

const pct = (r: number) => `${Math.round(r * 100)}%`;
const usd = (n: number) => `$${n.toFixed(2)}`;

function duration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
