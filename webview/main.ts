import { countedTokens } from '../src/limits';
import type { AgentView, HostMessage, Snapshot } from '../src/types';
import { life, tok, untilHidden } from './format';
import { H, MIN_W, SLEEP_AFTER_MS, Scene, activity } from './scene';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();
const root = document.getElementById('root')!;
let snapshot: Snapshot | undefined;
let selectedId: string | undefined;
const dismissed = new Set<string>();

const FRAME_MS = 33;
const TARGET_W = 200;
const MAX_HEIGHT = 0.65;
const stage = document.createElement('div');
stage.className = 'stage';
const canvas = document.createElement('canvas');
canvas.id = 'scene';
stage.appendChild(canvas);
document.body.insertBefore(stage, root);
const ctx = canvas.getContext('2d')!;
const scene = new Scene(ctx);

// A whole number of CSS pixels per scene pixel, chosen so the scene is about TARGET_W pixels wide
// and at most MAX_HEIGHT of the tab tall; only a tab narrower than MIN_W * 2 scales the scene down.
function fit() {
  const cssW = stage.clientWidth;
  if (!cssW) return;
  const px = Math.max(2, Math.min(Math.round(cssW / TARGET_W), Math.floor((innerHeight * MAX_HEIGHT) / H)));
  const w = Math.max(MIN_W, Math.round(cssW / px));
  const k = Math.max(1, Math.ceil((cssW * devicePixelRatio) / w));
  canvas.width = w * k;
  canvas.height = H * k;
  canvas.style.height = `${(cssW * H) / w}px`;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.imageSmoothingEnabled = false;
  scene.resize(w);
  scene.draw(performance.now());
}
function pick(e: MouseEvent) {
  const r = canvas.getBoundingClientRect();
  return scene.heroAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
}
canvas.addEventListener('mousemove', (e) => {
  const id = pick(e);
  const a = snapshot?.agents.find((x) => x.id === id);
  canvas.style.cursor = a ? 'pointer' : '';
  canvas.title = a ? `${a.name} · ${a.currentTool ?? a.state} · ${tok(countedTokens(a.tokens))} tok · ${usd(a.cost)}` : '';
});
canvas.addEventListener('click', (e) => select(pick(e), true));
root.addEventListener('click', (e) => {
  const x = (e.target as Element).closest<HTMLElement>('[data-dismiss]')?.dataset.dismiss;
  if (x) return dismiss(x);
  const id = (e.target as Element).closest<HTMLElement>('.hero[data-id]')?.dataset.id;
  if (id) select(id, false);
});
// Hides an agent and its subagents until the panel is reloaded.
function dismiss(id: string) {
  if (!snapshot) return;
  dismissed.add(id);
  for (const a of snapshot.agents) if (a.parentId === id) dismissed.add(a.id);
  apply({ ...snapshot, agents: snapshot.agents.filter((a) => !dismissed.has(a.id)) });
}

function apply(next: Snapshot) {
  snapshot = next;
  if (selectedId && !snapshot.agents.some((a) => a.id === selectedId)) {
    selectedId = undefined;
    scene.select();
  }
  scene.setAgents(snapshot.agents);
  render();
}

function select(id: string | undefined, scroll: boolean) {
  selectedId = id === selectedId ? undefined : id;
  scene.select(selectedId);
  render();
  if (scroll) root.querySelector('.hero.selected')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

new ResizeObserver(fit).observe(stage);
window.addEventListener('resize', fit);

new MutationObserver(() => {
  scene.refreshTheme();
  render();
}).observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });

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
  body { font-family: var(--vscode-font-family); font-size: calc(var(--vscode-font-size) * 1.15); color: var(--vscode-foreground); padding: 0 0 24px; }
  .stage { border-bottom: 1px solid var(--vscode-panel-border); }
  #scene { display: block; width: 100%; image-rendering: pixelated; }
  @keyframes alert {
    0%, 100% { box-shadow: 0 0 0 0 transparent; background-color: var(--vscode-editorWidget-background); }
    50% { box-shadow: 0 0 12px 2px var(--vscode-charts-red); background-color: color-mix(in srgb, var(--vscode-charts-red) 28%, var(--vscode-editorWidget-background)); }
  }
  .alert { border-color: var(--vscode-charts-red); animation: alert 1s ease-in-out infinite; }
  .red { color: var(--vscode-charts-red); }
  .muted { color: var(--vscode-descriptionForeground); }
  .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .gold { color: var(--vscode-charts-yellow); }
  .row { display: flex; align-items: center; gap: 8px; }
  .grow { flex: 1; }
  .panel { background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-panel-border); }

  .summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; padding: 16px 20px 4px; }
  .tile { padding: 10px 14px; display: flex; flex-direction: column; gap: 3px; }
  .label { font-size: 0.75em; text-transform: uppercase; letter-spacing: 0.06em; color: var(--vscode-descriptionForeground); }
  .value { font-size: 1.6em; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .value small { font-size: 0.55em; font-weight: normal; color: var(--vscode-descriptionForeground); }
  .tile .bar { flex: none; height: 8px; margin-top: 4px; }

  .layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0 24px; padding: 0 20px; align-items: start; }
  @media (min-width: 900px) { .layout { grid-template-columns: minmax(0, 1fr) minmax(280px, 380px); } }
  h2 { display: flex; align-items: center; gap: 6px; font-size: 0.8em; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;
       margin: 18px 0 10px; padding-bottom: 6px; border-bottom: 1px solid var(--vscode-panel-border); }
  h2 .right { margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: normal; color: var(--vscode-descriptionForeground); }

  .bar { display: block; flex: 1; min-width: 30px; height: 6px; overflow: hidden; background: color-mix(in srgb, var(--vscode-foreground) 14%, transparent); }
  .bar > span { display: block; height: 100%; background: var(--vscode-progressBar-background); transition: width 0.4s; }
  .bar.warn > span, .bar.mid > span { background: var(--vscode-charts-yellow); }
  .bar.full > span, .bar.low > span { background: var(--vscode-charts-red); }
  .bar.high > span { background: var(--vscode-charts-green); }
  .bar.share > span { background: var(--vscode-charts-blue); }
  .meter { display: flex; align-items: center; gap: 8px; font-size: 0.85em; }
  .tag { width: 2.6em; font-size: 0.85em; letter-spacing: 0.04em; color: var(--vscode-descriptionForeground); }

  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 10px; }
  .hero { display: flex; gap: 12px; padding: 12px; cursor: pointer; }
  .hero.selected { outline: 2px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .x { background: none; border: none; color: var(--vscode-descriptionForeground); cursor: pointer; padding: 0 2px; font-size: 1em; }
  .x:hover { color: var(--vscode-charts-red); }
  .detail { display: flex; flex-direction: column; gap: 3px; font-size: 0.85em; padding-top: 6px; border-top: 1px solid var(--vscode-panel-border); }
  .detail .tools { margin: 0; padding: 0; list-style: none; font-family: var(--vscode-editor-font-family); }
  .portrait { width: 60px; height: 68px; flex: none; display: flex; align-items: center; justify-content: center;
              background: color-mix(in srgb, var(--vscode-charts-blue) 12%, var(--vscode-editor-background));
              border: 1px solid color-mix(in srgb, var(--vscode-foreground) 12%, transparent); }
  .portrait canvas { width: 48px; image-rendering: pixelated; }
  .hero.sub .portrait canvas { width: 36px; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
  .name { font-weight: 600; white-space: nowrap; }
  .title { font-size: 0.8em; opacity: 0.85; }
  .chip { font-size: 0.75em; border: 1px solid currentColor; padding: 0 6px; white-space: nowrap; }
  .doing { font-family: var(--vscode-editor-font-family); font-size: 0.88em; }
  .stats { font-size: 0.88em; }

  .meterbox { display: flex; flex-direction: column; gap: 10px; }
  .stack { display: flex; gap: 1px; height: 12px; background: color-mix(in srgb, var(--vscode-foreground) 10%, transparent); }
  .legend { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 14px; font-size: 0.9em; }
  .legend i { width: 10px; height: 10px; flex: none; }
  .projects { display: flex; flex-direction: column; gap: 8px; font-size: 0.9em; }
  .projects .name { width: 40%; font-weight: normal; }
  .empty { padding: 16px; }
`;
document.head.appendChild(style);

window.addEventListener('message', (e: MessageEvent<HostMessage>) => {
  if (e.data?.type !== 'snapshot') return;
  const s = e.data.snapshot;
  apply({ ...s, agents: s.agents.filter((a) => !dismissed.has(a.id)) });
});
setInterval(render, 1000);
vscode.postMessage({ type: 'ready' });

function render() {
  if (!snapshot) return;
  const { agents, summary: s } = snapshot;
  const running = agents.filter((a) => a.state === 'working').length;
  const tokens = agents.reduce((n, a) => n + countedTokens(a.tokens), 0);
  const cost = agents.reduce((n, a) => n + a.cost, 0);
  const names = new Map(agents.map((a) => [a.id, a.name]));
  const needs = agents.filter((a) => a.attention).length;
  root.innerHTML = `
    <div class="summary">
      ${tile('Fighting', `${running}<small> + ${agents.length - running} resting</small>${needs ? `<small class="red"> · ${needs} need you</small>` : ''}`, 'An agent needs you when a tool call is waiting for approval or an answer, or the last reply was an API error', '', needs ? 'alert' : '')}
      ${tile('Damage', tok(tokens), `Visible agents: input + output + cache writes (cache reads excluded), ${usd(cost)}`)}
      ${tile('Cost today', `<span class="gold">${usd(s.today.cost)}</span>`, `${tok(s.today.tokens)} tokens today`)}
      ${tile('5h limit', `${pct(s.limit.ratio)}<small> ${tok(s.limit.tokens)} / ${tok(s.limit.budget)}</small>${s.limit.ratio >= 0.9 ? '<small class="red"> · near limit</small>' : ''}`, 'Estimate: tokens in the last 5 hours vs. agentExtension.limitBudgetTokens', bar(s.limit.ratio, level(s.limit.ratio)), s.limit.ratio >= 0.9 ? 'alert' : '')}
    </div>
    <div class="layout">
      <section>
        <h2>Party <span class="right">${agents.length ? `${agents.length} ${agents.length === 1 ? 'hero' : 'heroes'}` : ''}</span></h2>
        ${agents.length ? `<div class="cards">${party(agents).map((a) => card(a, names, agents)).join('')}</div>` : '<div class="panel empty muted">No agents running. The heroes are asleep in camp.</div>'}
      </section>
      <aside>${fight()}${stats(s)}</aside>
    </div>`;
  for (const c of root.querySelectorAll<HTMLCanvasElement>('canvas[data-id]')) {
    const a = agents.find((x) => x.id === c.dataset.id);
    if (a) scene.drawPortrait(c, a);
  }
}

// Each subagent directly under its parent.
function party(agents: AgentView[]) {
  const ids = new Set(agents.map((a) => a.id));
  const top = agents.filter((a) => !a.parentId || !ids.has(a.parentId));
  return top.flatMap((a) => [a, ...agents.filter((s) => s.parentId === a.id)]);
}

// A pulse in step with the wall clock, so it survives render() replacing the DOM every second.
const pulse = () => `animation-delay:-${Date.now() % 1000}ms`;

function tile(label: string, value: string, title = '', extra = '', cls = '') {
  return `<div class="panel tile ${cls}" style="${pulse()}" title="${esc(title)}"><div class="label">${label}</div><div class="value">${value}</div>${extra}</div>`;
}

function card(a: AgentView, names: Map<string, string>, all: AgentView[]) {
  const now = Date.now();
  const tint = scene.look(a).tint;
  const parent = a.parentId ? `<span class="muted ellipsis grow">↳ ${esc(names.get(a.parentId) ?? 'subagent')}</span>` : `<span class="muted ellipsis grow" title="${esc(a.branch)}">${a.branch ? `⎇ ${esc(a.branch)}` : ''}</span>`;
  const subs = all.filter((s) => s.parentId === a.id).length;
  const doing = a.attention === 'error' ? 'API error, the agent stopped' : a.attention === 'waiting' ? `waiting for you: ${a.currentTool ?? 'tool'}` : a.currentTool ?? (a.state === 'working' ? 'thinking…' : 'waiting for you');
  const file = a.currentFile ? ` <span class="muted" title="${esc(a.currentFile)}">${esc(a.currentFile.split('/').pop() ?? '')}</span>` : '';
  const ctx = a.contextWindow ? a.contextTokens / a.contextWindow : 0;
  const ran = (a.state === 'working' ? now : a.lastActivityAt) - a.startedAt;
  const hp = life(a, now);
  return `<div class="panel hero ${a.parentId ? 'sub' : ''} ${a.id === selectedId ? 'selected' : ''} ${a.attention ? 'alert' : ''}" data-id="${esc(a.id)}" style="${pulse()}">
    <div class="portrait"><canvas data-id="${esc(a.id)}"></canvas></div>
    <div class="info">
      <div class="row"><span class="name">${esc(a.name)}</span>${parent}${subs ? `<span class="chip muted">+${subs} sub</span>` : ''}${chip(a, tint, now)}<button class="x" data-dismiss="${esc(a.id)}" title="Remove from the scene">✕</button></div>
      ${a.title ? `<div class="ellipsis title" title="${esc(a.title)}">${esc(a.title)}</div>` : ''}
      <div class="doing ellipsis">${esc(doing)}${file}</div>
      <div class="meter" title="Idle agents disappear 5 minutes after their last activity"><span class="tag">HP</span>${bar(hp, hp > 0.5 ? 'high' : hp > 0.2 ? 'mid' : 'low')}${a.state === 'idle' ? `<span class="num muted">leaves in ${duration(untilHidden(a, now))}</span>` : ''}</div>
      <div class="meter" title="Context: ${tok(a.contextTokens)} / ${tok(a.contextWindow)}"><span class="tag">CTX</span>${bar(ctx, level(ctx))}<span class="num muted">${pct(ctx)}</span></div>
      <div class="stats muted" title="output ${tok(a.tokens.output)}, cache read ${tok(a.tokens.cacheRead)}">${tok(countedTokens(a.tokens))} tok · ${usd(a.cost)}${a.costEstimated ? '~' : ''} · ${duration(ran)}</div>
      ${a.id === selectedId ? detail(a, now) : ''}
    </div>
  </div>`;
}

function detail(a: AgentView, now: number) {
  const t = a.tokens;
  const tools = [...a.recentTools].reverse().map((r) => `<li class="ellipsis">${esc(r.name)}${r.file ? ` <span class="muted">${esc(r.file.split('/').pop() ?? '')}</span>` : ''} <span class="muted">${duration(now - r.at)} ago</span></li>`).join('');
  return `<div class="detail">
    <div class="muted">${esc(a.model || 'unknown model')} · started ${new Date(a.startedAt).toLocaleTimeString()}</div>
    <div>in ${tok(t.input)} · out ${tok(t.output)} · cache read ${tok(t.cacheRead)} · cache write ${tok(t.cacheWrite5m + t.cacheWrite1h)}</div>
    <ul class="tools">${tools || '<li class="muted">No tool calls yet</li>'}</ul>
  </div>`;
}

function chip(a: AgentView, tint: string, now: number) {
  if (a.attention) return `<span class="chip red">${a.attention === 'error' ? 'Error' : 'Needs you'}</span>`;
  if (a.state === 'idle') return `<span class="chip muted">${now - a.lastActivityAt > SLEEP_AFTER_MS ? 'Sleeping' : 'Resting'}</span>`;
  const label = { think: 'Thinking', read: 'Reading', write: 'Writing', command: 'Running' }[activity(a.currentTool)];
  return `<span class="chip" style="color:${tint}">${label}</span>`;
}

function fight() {
  const { damage, hp, maxHp, monster } = scene.fightReport();
  const total = damage.reduce((n, d) => n + d.damage, 0);
  const tints = new Map((snapshot?.agents ?? []).map((a) => [a.id, scene.look(a).tint]));
  const color = (id: string) => tints.get(id) ?? 'var(--vscode-descriptionForeground)';
  return `<h2>Damage meter <span class="right">vs ${esc(monster)} · HP ${hp}/${maxHp}</span></h2>
    <div class="meterbox">${damage.length ? `
      <div class="stack">${damage.map((d) => `<span style="width:${(d.damage / total) * 100}%;background:${color(d.id)}"></span>`).join('')}</div>
      <div class="legend">${damage.map((d) => `<div class="row"><i style="background:${color(d.id)}"></i><span class="ellipsis grow">${esc(d.name)}</span><span class="num">${tok(d.damage)}</span></div>`).join('')}</div>`
      : '<span class="muted">No hits yet. Every reply an agent writes is a hit.</span>'}
    </div>`;
}

function stats(s: Snapshot['summary']) {
  const max = Math.max(1, ...s.byProject.map((p) => p.week.tokens));
  return `<h2>7 days by project <span class="right">${usd(s.week.cost)}</span></h2>
    <div class="projects">${s.byProject.map((p) => `
      <div class="row" title="Today ${tok(p.today.tokens)} ${usd(p.today.cost)} · 7 days ${tok(p.week.tokens)}">
        <span class="name ellipsis">${esc(p.project || '?')}</span>${bar(p.week.tokens / max, 'share')}<span class="num muted">${usd(p.week.cost)}</span>
      </div>`).join('')}
    </div>`;
}

function level(ratio: number) {
  return ratio >= 0.9 ? 'full' : ratio >= 0.7 ? 'warn' : '';
}

function bar(ratio: number, kind = '') {
  return `<span class="bar ${kind}"><span style="width:${Math.min(100, Math.max(0, Math.round(ratio * 100)))}%"></span></span>`;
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
