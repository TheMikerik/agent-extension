import type { AgentView } from '../src/types';
import { life, tok } from './format';
import { BONES, FIRE, HEROES, ICONS, LOG_SEAT, MONSTERS, SKULL, SMALL_HERO, TENT, clearSpriteCache, drawSprite, pixelText, size, type HeroFrames, type Palette } from './sprites';

// The scene is H pixels tall; its width follows the tab (see main.ts).
export const H = 120;
export const MIN_W = 160;
const GROUND_Y = 66;
const FIRE_X = 40;
const FIRE_Y = 96;
const MONSTER_Y = 96;
const SPEED = 40;
const MONSTER_HP = 12;
const RESPAWN_MS = 2500;
const SPAWN_MS = 500;
const FLOAT_MS = 1200;
export const SLEEP_AFTER_MS = 60_000;
const FIGHT_IDLE_MS = 5 * 60_000;
const BIG_HIT = 2000;
const GRAVITY = 160;
const CAMP_SLEEPERS = [[22, 106, 0], [58, 104, 1], [40, 114, 2]] as const;
const SKIN = '#f1c27d';
const BONE = '#e8e0c8';
const HAIR = ['#c9ced4', '#e8e2d0', '#6b3e26'];
const OUTLINE = 'rgba(0, 0, 0, 0.85)';
const SHADOW = 'rgba(0, 0, 0, 0.25)';

export type Activity = 'think' | 'read' | 'write' | 'command';

interface Hero {
  agent: AgentView;
  x: number;
  y: number;
  tx: number;
  ty: number;
  facing: 1 | -1;
  walking: boolean;
  output: number;
  attackUntil: number;
}

interface Floater {
  text: string;
  big: boolean;
  x: number;
  y: number;
  born: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  color: string;
}

export interface Look {
  key: string;
  frames: HeroFrames;
  palette: Palette;
  tint: string;
}

type Theme = ReturnType<typeof readTheme>;

export class Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private w = MIN_W;
  private heroes = new Map<string, Hero>();
  private floaters: Floater[] = [];
  private particles: Particle[] = [];
  private monster = { hp: MONSTER_HP, flashUntil: 0, diedAt: 0, spawnedAt: -SPAWN_MS, kind: 0 };
  private theme: Theme = readTheme();
  private backdrop?: HTMLCanvasElement;
  private started = false;
  private fight = new Map<string, { name: string; damage: number }>();
  private lastHitAt = 0;
  private selected?: string;
  private projectTints = new Map<string, number>();

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  private get monsterX() {
    return this.w - 34;
  }

  resize(w: number) {
    if (w === this.w) return;
    const dx = w - this.w;
    this.w = w;
    this.backdrop = undefined;
    this.layout();
    // Battle positions hang off the right edge, so shift heroes with it instead of making them walk.
    for (const h of this.heroes.values()) if (h.agent.state === 'working') h.x += dx;
  }

  refreshTheme() {
    clearSpriteCache();
    this.theme = readTheme();
    this.backdrop = undefined;
  }

  select(id?: string) {
    this.selected = id;
  }

  // fx and fy are the pointer position as a fraction of the scene.
  heroAt(fx: number, fy: number): string | undefined {
    const x = fx * this.w;
    const y = fy * H;
    let best: Hero | undefined;
    for (const h of this.heroes.values()) {
      const sub = !!h.agent.parentId;
      if (Math.abs(x - h.x) <= (sub ? 6 : 8) && y <= h.y + 2 && y >= h.y - (sub ? 14 : 18) && (!best || h.y > best.y)) best = h;
    }
    return best?.agent.id;
  }

  // The colour follows the project and the class follows the number in the name; a subagent is a squire in a lighter shade.
  look(a: AgentView): Look {
    const t = this.theme;
    const n = Math.max(0, parseInt(a.name.match(/(\d+)$/)?.[1] ?? '1', 10) - 1);
    const tintIndex = this.projectTints.get(a.project) ?? hash(a.project) % t.tints.length;
    if (a.parentId) {
      const tint = t.squireTints[tintIndex];
      return { key: `s-${tintIndex}`, frames: SMALL_HERO, palette: hero(tint, HAIR[2]), tint };
    }
    const cls = n % HEROES.length;
    const tint = t.tints[tintIndex];
    return { key: `h${cls}-${tintIndex}`, frames: HEROES[cls], palette: hero(tint, HAIR[cls]), tint };
  }

  // Every visible project gets its own colour while there are enough; a hash picks the first try so it is stable.
  private assignTints(agents: AgentView[]) {
    const projects = new Set(agents.map((a) => a.project));
    for (const p of this.projectTints.keys()) if (!projects.has(p)) this.projectTints.delete(p);
    const count = this.theme.tints.length;
    for (const p of [...projects].sort()) {
      if (this.projectTints.has(p)) continue;
      const taken = new Set(this.projectTints.values());
      let i = hash(p) % count;
      for (let k = 0; k < count && taken.has(i); k++) i = (i + 1) % count;
      this.projectTints.set(p, i);
    }
  }

  setAgents(agents: AgentView[]) {
    this.assignTints(agents);
    const now = performance.now();
    const ids = new Set(agents.map((a) => a.id));
    for (const id of this.heroes.keys()) if (!ids.has(id)) this.heroes.delete(id);
    const added: Hero[] = [];
    for (const agent of agents) {
      const h = this.heroes.get(agent.id);
      if (!h) {
        const hero: Hero = { agent, x: 0, y: 0, tx: 0, ty: 0, facing: 1, walking: false, output: agent.tokens.output, attackUntil: 0 };
        this.heroes.set(agent.id, hero);
        added.push(hero);
        continue;
      }
      if (agent.tokens.output > h.output) this.hit(h, agent.tokens.output - h.output, now);
      h.output = agent.tokens.output;
      h.agent = agent;
    }
    this.layout();
    // On first load heroes start in place; later ones appear at their parent or by the fire and walk.
    for (const h of added) {
      const parent = h.agent.parentId ? this.heroes.get(h.agent.parentId) : undefined;
      [h.x, h.y] = parent && !added.includes(parent) ? [parent.x, parent.y] : this.started ? [FIRE_X, FIRE_Y + 8] : [h.tx, h.ty];
    }
    this.started = true;
  }

  step(dt: number, now: number) {
    for (const h of this.heroes.values()) {
      const dx = h.tx - h.x;
      const dy = h.ty - h.y;
      const dist = Math.hypot(dx, dy);
      h.walking = dist > 0.5;
      if (h.walking) {
        const s = Math.min(1, (SPEED * dt) / dist);
        h.x += dx * s;
        h.y += dy * s;
        if (Math.abs(dx) > 0.5) h.facing = dx > 0 ? 1 : -1;
      } else {
        h.x = h.tx;
        h.y = h.ty;
        h.facing = h.agent.state === 'working' || h.x < FIRE_X ? 1 : -1;
      }
    }
    const m = this.monster;
    if (m.diedAt && now - m.diedAt > RESPAWN_MS) {
      Object.assign(m, { diedAt: 0, hp: MONSTER_HP, kind: m.kind + 1, spawnedAt: now });
      this.fight.clear();
    }
    for (const p of this.particles) {
      p.vy += GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    this.particles = this.particles.filter((p) => now - p.born < p.life);
    this.floaters = this.floaters.filter((f) => now - f.born < FLOAT_MS);
    this.draw(now);
  }

  draw(now: number) {
    const { ctx, theme: t } = this;
    this.backdrop ??= renderBackdrop(t, this.w, this.monsterX);
    ctx.drawImage(this.backdrop, 0, 0);

    this.drawFireGlow(now);
    const f = Math.floor(now / 150) % FIRE.length;
    drawSprite(ctx, `fire${f}`, FIRE[f], t.fire, FIRE_X - 4, FIRE_Y - FIRE[f].length);
    if (Math.random() < 0.06) this.particles.push({ x: FIRE_X + Math.random() * 4 - 2, y: FIRE_Y - 9, vx: Math.random() * 6 - 3, vy: -22, born: now, life: 900, color: t.ember });

    const heroes = [...this.heroes.values()].sort((a, b) => a.y - b.y);
    for (const h of heroes) shadow(ctx, h.x, h.y, h.agent.parentId ? 6 : 8);
    this.drawLinks();
    this.drawMonster(now);
    for (const h of heroes) this.drawHero(h, now);
    if (!this.heroes.size) for (const [x, y, v] of CAMP_SLEEPERS) this.drawSleeper(x, y, v, now);

    for (const p of this.particles) {
      ctx.globalAlpha = clamp(1 - (now - p.born) / p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), 1, 1);
    }
    if (t.dark) this.drawFireflies(now);
    ctx.globalAlpha = 1;
    this.drawFloaters(now);
  }

  // Output tokens per agent since the current monster spawned; resets after 5 min without a hit.
  fightReport(now = performance.now()) {
    if (now - this.lastHitAt > FIGHT_IDLE_MS) this.fight.clear();
    const damage = [...this.fight.entries()].map(([id, f]) => ({ id, ...f })).sort((a, b) => b.damage - a.damage);
    return { damage, hp: Math.max(0, this.monster.hp), maxHp: MONSTER_HP, monster: monsterName(this.monster.kind) };
  }

  // Draws the hero's standing sprite into a small canvas; CSS scales it up with pixelated rendering.
  drawPortrait(canvas: HTMLCanvasElement, a: AgentView) {
    const look = this.look(a);
    const [w, h] = size(look.frames.stand);
    canvas.width = w + 2;
    canvas.height = h + 2;
    const g = canvas.getContext('2d')!;
    drawSprite(g, `${look.key}-stand`, look.frames.stand, look.palette, 1, 1);
  }

  private layout() {
    const zone = (h: Hero) => (h.agent.state === 'working' ? 'battle' : 'camp');
    // A subagent stays with its parent when both are in the same zone.
    const leaderOf = (h: Hero) => {
      const p = h.agent.parentId ? this.heroes.get(h.agent.parentId) : undefined;
      return p && zone(p) === zone(h) ? p : undefined;
    };
    const all = [...this.heroes.values()];
    const leaders = all.filter((h) => !leaderOf(h));
    const squires = new Map<Hero, Hero[]>();
    for (const h of all) {
      const p = leaderOf(h);
      if (p) squires.set(p, [...(squires.get(p) ?? []), h]);
    }
    const battle = leaders.filter((h) => zone(h) === 'battle');
    const camp = leaders.filter((h) => zone(h) === 'camp');
    // Squires stand two to a column, so a column of leaders needs room for the widest group.
    const colW = 20 + 11 * Math.max(0, ...battle.map((h) => Math.ceil((squires.get(h)?.length ?? 0) / 2)));
    battle.forEach((h, i) => {
      const row = i % 3;
      h.tx = this.monsterX - 26 - Math.floor(i / 3) * colW - (row === 1 ? 0 : 8);
      h.ty = 83 + row * 13;
    });
    camp.forEach((h, i) => {
      const a = Math.PI + ((i + 0.5) / camp.length) * 2 * Math.PI;
      h.tx = Math.round(FIRE_X + Math.cos(a) * (20 + camp.length * 2));
      h.ty = Math.round(FIRE_Y + 4 + Math.sin(a) * 12);
    });
    for (const [p, group] of squires) {
      // Behind the leader in battle, away from the fire in camp.
      const dir = zone(p) === 'battle' || p.tx < FIRE_X ? -1 : 1;
      group.forEach((h, j) => {
        h.tx = Math.max(8, p.tx + dir * (12 + Math.floor(j / 2) * 11));
        h.ty = p.ty + (j % 2 ? 5 : -5);
      });
    }
  }

  private hit(h: Hero, tokens: number, now: number) {
    h.attackUntil = now + 300;
    if (now - this.lastHitAt > FIGHT_IDLE_MS) this.fight.clear();
    this.lastHitAt = now;
    const f = this.fight.get(h.agent.id);
    if (f) f.damage += tokens;
    else this.fight.set(h.agent.id, { name: h.agent.name, damage: tokens });
    const big = tokens >= BIG_HIT;
    const mx = this.monsterX;
    this.floaters.push({ text: big ? `${tok(tokens)}!` : tok(tokens), big, x: mx + Math.random() * 14 - 7, y: MONSTER_Y - 26, born: now });
    const m = this.monster;
    if (m.diedAt) return;
    this.burst(mx - 8, MONSTER_Y - 12, big ? 10 : 5, [this.theme.damage, this.theme.ember, '#ffffff'], now);
    m.flashUntil = now + 150;
    if (--m.hp <= 0) {
      m.diedAt = now;
      const body = this.theme.monsters[m.kind % this.theme.monsters.length];
      this.burst(mx, MONSTER_Y - 10, 28, [body.g, body.d, body.G, BONE], now);
    }
  }

  private burst(x: number, y: number, n: number, colors: string[], now: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 20 + Math.random() * 40;
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, born: now, life: 400 + Math.random() * 400, color: colors[i % colors.length] });
    }
  }

  private drawFireGlow(now: number) {
    const { ctx, theme: t } = this;
    const flicker = Math.sin(now / 90) + Math.sin(now / 37);
    ctx.fillStyle = t.ember;
    for (const [r, a] of [[28, 0.03], [19, 0.04], [11, 0.05]]) {
      ctx.globalAlpha = (a + flicker * 0.002) * t.glow;
      disc(ctx, FIRE_X, FIRE_Y - 4, r + Math.round(flicker * 0.5));
    }
    ctx.globalAlpha = 1;
  }

  private drawFireflies(now: number) {
    const { ctx, theme: t } = this;
    ctx.fillStyle = t.firefly;
    for (let i = 0; i < 7; i++) {
      const x = Math.round(FIRE_X - 6 + i * 4 + 22 * Math.sin(now / 2300 + i * 1.7));
      const y = Math.round(FIRE_Y - 18 + 9 * Math.sin(now / 1700 + i * 2.3));
      const glow = 0.5 + 0.5 * Math.sin(now / 400 + i);
      ctx.globalAlpha = 0.25 * glow;
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
      ctx.globalAlpha = glow;
      ctx.fillRect(x, y, 1, 1);
    }
  }

  private drawMonster(now: number) {
    const { ctx, theme: t, monster: m } = this;
    const since = now - m.diedAt;
    if (m.diedAt && (since > 600 || Math.floor(since / 80) % 2)) return;
    const kind = MONSTERS[m.kind % MONSTERS.length];
    const colour = m.kind % t.monsters.length;
    const flash = now < m.flashUntil;
    const blinking = now % 3700 < 140;
    const sprite = blinking ? kind.frames.blink : kind.frames.open;
    const [w, h] = size(sprite);
    const spawn = clamp((now - m.spawnedAt) / SPAWN_MS);
    const knock = flash ? 2 : 0;
    const bob = Math.floor(now / 500) % 2;
    const mx = this.monsterX;
    const left = mx - w / 2 + knock;
    const top = MONSTER_Y - h + bob + Math.round((1 - spawn) * 8);
    shadow(ctx, mx, MONSTER_Y, w - 2);
    ctx.globalAlpha = spawn;
    const frame = blinking ? 'b' : 'o';
    drawSprite(ctx, flash ? `m${kind.name}-flash-${frame}` : `m${kind.name}-${colour}-${frame}`, sprite, flash ? t.flash : t.monsters[colour], left, top);
    ctx.globalAlpha = 1;
    const barW = 26;
    bar(ctx, Math.round(mx - barW / 2), MONSTER_Y - h - 6, barW, Math.max(0, m.hp) / MONSTER_HP, t.hp, t.hpBack);
  }

  private drawHero(h: Hero, now: number) {
    const { ctx, theme: t } = this;
    const a = h.agent;
    const look = this.look(a);
    const frames = look.frames;
    const sleeping = a.state === 'idle' && !h.walking && Date.now() - a.lastActivityAt > SLEEP_AFTER_MS;
    const attacking = now < h.attackUntil;
    const frame: keyof HeroFrames = sleeping ? 'sleep' : attacking ? 'attack' : h.walking && Math.floor(now / 140) % 2 ? 'walk' : 'stand';
    const sprite = frames[frame];
    const [w, sh] = size(sprite);
    const [bodyW, bodyH] = size(frames.stand);
    const left = sleeping ? h.x - w / 2 : (h.facing > 0 ? h.x - bodyW / 2 : h.x + bodyW / 2 - w) + (attacking ? 2 * h.facing : 0);
    const top = h.y - sh;
    const pulse = a.attention ? (Math.sin(now / 160) + 1) / 2 : 0;
    if (a.attention) {
      ctx.fillStyle = t.alert;
      ctx.globalAlpha = 0.15 + 0.4 * pulse;
      disc(ctx, Math.round(h.x), Math.round(h.y - bodyH / 2), Math.round(10 + 3 * pulse));
      ctx.globalAlpha = 1;
    }
    drawSprite(ctx, `${look.key}-${frame}`, sprite, look.palette, left, top, h.facing < 0);
    if (attacking) this.drawSlash(h.x + h.facing * (bodyW / 2 + 4), h.y - bodyH / 2 - 1, h.facing);

    const lifeLeft = life(a);
    const barW = a.parentId ? 7 : 10;
    const barY = Math.round(top - 4);
    const color = lifeLeft > 0.5 ? t.lifeHigh : lifeLeft > 0.2 ? t.lifeMid : t.lifeLow;
    bar(ctx, Math.round(h.x - barW / 2), barY, barW, lifeLeft, color, t.hpBack);

    if (a.attention) {
      const mark = pixelText(a.attention === 'error' ? '!' : '?');
      ctx.globalAlpha = 0.5 + 0.5 * pulse;
      drawSprite(ctx, `mark-${a.attention}`, mark, { n: t.alert, outline: OUTLINE }, Math.round(h.x - 1), barY - 9);
      ctx.globalAlpha = 1;
    }
    if (this.selected === a.id) {
      const ay = Math.round(barY - (a.attention ? 16 : 9)) + (Math.floor(now / 250) % 2);
      const x = Math.round(h.x);
      for (const [pad, color] of [[1, OUTLINE], [0, t.fg]] as const) {
        ctx.fillStyle = color;
        for (let i = 0; i < 3; i++) ctx.fillRect(x - 2 + i - pad, ay + i - pad, 5 - 2 * i + 2 * pad, 1 + 2 * pad);
      }
    }

    if (sleeping) {
      this.drawZ(left + w - 2, barY, now);
    } else if (a.state === 'working' && !h.walking) {
      const act = activity(a.currentTool);
      const n = Math.floor(now / 400) % ICONS.think.length;
      const icon = act === 'think' ? ICONS.think[n] : ICONS[act];
      const [, ih] = size(icon);
      drawSprite(ctx, `icon-${act}-${n}`, icon, t.icon, Math.round(h.x + barW / 2 + 3), Math.round(barY + 1 - ih / 2));
    }
  }

  // A dotted line ties every squire to its leader.
  private drawLinks() {
    const { ctx } = this;
    for (const h of this.heroes.values()) {
      const p = h.agent.parentId ? this.heroes.get(h.agent.parentId) : undefined;
      if (!p) continue;
      const dist = Math.hypot(p.x - h.x, p.y - h.y);
      if (dist < 4 || dist > 60) continue;
      ctx.fillStyle = this.look(h.agent).tint;
      ctx.globalAlpha = 0.7;
      for (let d = 0; d < dist; d += 4) {
        const k = d / dist;
        ctx.fillRect(Math.round(h.x + (p.x - h.x) * k), Math.round(h.y - 3 + (p.y - h.y) * k), 1, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawSlash(x: number, y: number, facing: number) {
    const { ctx, theme: t } = this;
    ctx.fillStyle = t.slash;
    for (const [dx, dy] of [[0, -4], [1, -3], [2, -1], [2, 0], [2, 1], [1, 3], [0, 4]]) ctx.fillRect(Math.round(x + dx * facing), Math.round(y + dy), 1, 1);
  }

  private drawFloaters(now: number) {
    const { ctx, theme: t } = this;
    for (const fl of this.floaters) {
      const p = clamp((now - fl.born) / FLOAT_MS);
      const rise = (1 - (1 - p) ** 2) * 18;
      const sprite = pixelText(fl.text);
      const [w] = size(sprite);
      const color = fl.big ? t.crit : t.damage;
      ctx.globalAlpha = Math.min(1, (1 - p) * 3);
      drawSprite(ctx, `txt-${fl.text}-${fl.big}`, sprite, { n: color, outline: OUTLINE }, fl.x - w / 2, fl.y - rise);
    }
    ctx.globalAlpha = 1;
  }

  private drawSleeper(x: number, y: number, variant: number, now: number) {
    const t = this.theme;
    const frames = HEROES[variant % HEROES.length];
    const tint = t.tints[variant % t.tints.length];
    const [w, h] = size(frames.sleep);
    shadow(this.ctx, x, y, 12);
    drawSprite(this.ctx, `h${variant}-${variant}-sleep`, frames.sleep, hero(tint, HAIR[variant % HAIR.length]), x - w / 2, y - h);
    this.drawZ(x + w / 2 - 2, y - h - 2, now + variant * 900);
  }

  private drawZ(x: number, y: number, now: number) {
    const z = (now / 700) % 3;
    this.ctx.globalAlpha = 1 - z / 3;
    drawSprite(this.ctx, 'txt-z', pixelText('z'), { n: this.theme.fg, outline: OUTLINE }, x + z * 2, y - 5 - z * 3);
    this.ctx.globalAlpha = 1;
  }
}

export function activity(tool?: string): Activity {
  if (!tool || tool === 'Task' || tool === 'Agent') return 'think';
  if (/^(Read|Grep|Glob|LS|NotebookRead|WebFetch|WebSearch)$/.test(tool)) return 'read';
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(tool)) return 'write';
  return 'command';
}

function hero(t: string, h: string): Palette {
  return { h, t, s: SKIN, e: '#1e1e1e', m: '#c9ced4', g: '#e5c07b', c: '#6b4423', b: '#4a3020', outline: OUTLINE };
}

function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

function clamp(v: number) {
  return Math.min(1, Math.max(0, v));
}

function monsterName(kind: number) {
  return `${MONSTERS[kind % MONSTERS.length].name} Lv${kind + 1}`;
}

function shadow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  ctx.fillStyle = SHADOW;
  ctx.fillRect(Math.round(x - w / 2), Math.round(y - 1), Math.round(w), 2);
  ctx.fillRect(Math.round(x - w / 2 + 2), Math.round(y + 1), Math.round(w - 4), 1);
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, ratio: number, color: string, back: string) {
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(x - 1, y - 1, w + 2, 3);
  ctx.fillStyle = back;
  ctx.fillRect(x, y, w, 1);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.round(w * ratio), 1);
}

function disc(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  for (let dy = -r; dy <= r; dy++) {
    const half = Math.floor(Math.sqrt(r * r - dy * dy + r * 0.8));
    g.fillRect(cx - half, cy + dy, half * 2 + 1, 1);
  }
}

// Deterministic noise, so the backdrop looks the same after every theme change.
function rand(i: number) {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function renderBackdrop(t: Theme, w: number, monsterX: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = H;
  const g = c.getContext('2d')!;
  const px = (x: number, y: number, pw = 1, ph = 1) => g.fillRect(Math.round(x), Math.round(y), pw, ph);

  // Sky bands, each blending into the one above with a two-row dither.
  const bh = Math.ceil((GROUND_Y + 2) / t.sky.length);
  t.sky.forEach((color, i) => {
    g.fillStyle = color;
    px(0, i * bh, w, bh + 1);
    if (!i) return;
    for (let x = 0; x < w; x++) {
      if (x % 4 === (i % 2) * 2) px(x, i * bh - 2);
      if (x % 2 === 0) px(x + (i % 2), i * bh - 1);
    }
  });
  if (t.dark) {
    for (let i = 0; i < w / 4; i++) {
      const x = rand(i) * w;
      const y = rand(i + 50) * (GROUND_Y - 18);
      if (rand(i + 900) > 0.88) {
        g.fillStyle = t.fg;
        px(x - 1, y, 3, 1);
        px(x, y - 1, 1, 3);
      } else {
        g.fillStyle = t.star;
        px(x, y);
      }
    }
  }
  const moonX = w - 30;
  g.fillStyle = t.moon;
  g.globalAlpha = 0.06;
  disc(g, moonX, 16, 16);
  g.globalAlpha = 0.08;
  disc(g, moonX, 16, 11);
  g.globalAlpha = 1;
  disc(g, moonX, 16, 6);
  g.fillStyle = t.moonShade;
  px(moonX - 3, 13, 2, 2);
  px(moonX + 2, 18, 2, 1);
  px(moonX - 1, 20);

  const far = (x: number) => Math.round(GROUND_Y + 2 - (13 + 8 * Math.sin(x * 0.05 + 1) + 5 * Math.sin(x * 0.13 + 2) + 2 * Math.sin(x * 0.37)));
  for (let x = 0; x < w; x++) {
    const y = far(x);
    g.fillStyle = t.mountainFar;
    px(x, y, 1, GROUND_Y + 2 - y);
    // Slopes facing the moon catch light; peaks get snow.
    if (far(x + 1) > y) {
      g.fillStyle = t.mountainLit;
      px(x, y, 1, 2 + (x % 3));
    }
    if (y < GROUND_Y - 15) {
      g.fillStyle = t.snow;
      px(x, y, 1, Math.min(GROUND_Y - 15 - y, 2 + (x % 2)) + 1);
    }
  }
  g.fillStyle = t.mountainNear;
  for (let x = 0; x < w; x++) {
    const y = Math.round(GROUND_Y + 3 - (4 + 3 * Math.sin(x * 0.07 + 3) + 2 * Math.sin(x * 0.19)));
    px(x, y, 1, GROUND_Y + 2 - y);
  }
  for (let x = -3, i = 0; x < w + 3; x += 4 + Math.floor(rand(x + 1000) * 6), i++) {
    const th = 8 + Math.floor(rand(i + 1100) * 9);
    const base = GROUND_Y + 1 + Math.floor(rand(i + 1200) * 2);
    for (let j = 0; j < th; j++) {
      const half = Math.floor(j * 0.32 + (j % 4) * 0.5);
      g.fillStyle = t.pine;
      px(x - half, base - th + j, half * 2 + 1, 1);
      g.fillStyle = t.pineLit;
      px(x + half, base - th + j);
    }
  }

  g.fillStyle = t.ground;
  px(0, GROUND_Y, w, H - GROUND_Y);
  g.fillStyle = t.groundFar;
  px(0, GROUND_Y, w, 3);
  g.fillStyle = t.clearing;
  ellipse(g, FIRE_X, FIRE_Y + 2, 30, 16);
  g.fillStyle = t.scorch;
  ellipse(g, monsterX - 14, MONSTER_Y + 2, 40, 18);
  for (let x = FIRE_X + 18; x < monsterX - 30; x++) {
    const y = 106 + 3 * Math.sin(x * 0.06);
    g.fillStyle = t.path;
    px(x, y - 2, 1, 4);
    if (rand(x) > 0.6) {
      g.fillStyle = t.pathLit;
      px(x, y + (rand(x + 1) > 0.5 ? 1 : -2));
    }
  }
  for (let i = 0; i < w * 0.8; i++) {
    const x = rand(i + 200) * w;
    const y = GROUND_Y + 5 + rand(i + 400) * (H - GROUND_Y - 8);
    g.fillStyle = rand(i + 600) > 0.5 ? t.grassLight : t.grassDark;
    px(x, y);
    px(x + 2, y);
    px(x + 1, y - 1);
  }
  g.fillStyle = t.pebble;
  for (let i = 0; i < w / 10; i++) px(rand(i + 800) * w, GROUND_Y + 8 + rand(i + 850) * (H - GROUND_Y - 10), 2, 1);

  drawSprite(g, 'tent', TENT, { t: t.tent, T: t.tentShade, l: '#6b4423', o: '#24160c', outline: OUTLINE }, 2, 66);
  drawSprite(g, 'log', LOG_SEAT, t.fire, FIRE_X - 18, FIRE_Y + 10);
  const bone = { k: t.bone, o: '#111111', w: '#111111' };
  drawSprite(g, 'bones', BONES, bone, monsterX + 18, 110);
  drawSprite(g, 'skull', SKULL, { ...bone, outline: OUTLINE }, monsterX - 52, 112);

  g.fillStyle = t.grassDark;
  for (let x = 0; x < w; x++) {
    if (rand(x + 1300) < 0.45) continue;
    const gh = 1 + Math.floor(rand(x + 1400) * 3);
    px(x, H - gh, 1, gh);
  }
  return c;
}

function ellipse(g: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) {
  for (let y = -ry; y <= ry; y++) {
    const half = Math.round(rx * Math.sqrt(1 - (y / ry) ** 2));
    g.fillRect(Math.round(cx - half), Math.round(cy + y), half * 2, 1);
  }
}

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;

function rgb(color: string): [number, number, number] {
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = '#000';
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function mix(a: string, b: string, k: number) {
  const [x, y] = [rgb(a), rgb(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`;
}

function readTheme() {
  const style = getComputedStyle(document.body);
  const v = (name: string, fallback: string) => style.getPropertyValue(`--vscode-${name}`).trim() || fallback;
  const red = v('charts-red', '#f14c4c');
  const orange = v('charts-orange', '#d18616');
  const yellow = v('charts-yellow', '#cca700');
  const green = v('charts-green', '#89d185');
  const blue = v('charts-blue', '#3794ff');
  const purple = v('charts-purple', '#b180d7');
  const cyan = v('terminal-ansiCyan', '#11a8cd');
  const magenta = v('terminal-ansiMagenta', '#bc3fbc');
  const bg = v('editor-background', '#1e1e1e');
  const fg = v('foreground', '#cccccc');
  const [r, g, b] = rgb(bg);
  const dark = 0.299 * r + 0.587 * g + 0.114 * b < 128;
  const ground = mix(v('editorWidget-background', '#252526'), green, dark ? 0.14 : 0.3);
  const mountainFar = mix(bg, blue, dark ? 0.18 : 0.16);
  const pine = dark ? mix(ground, '#000000', 0.25) : mix(green, '#1e3a24', 0.45);
  const tints = [blue, orange, purple, green, cyan, yellow, magenta];
  const monster = (c: string): Palette => ({ g: c, d: mix(c, '#000000', 0.4), G: mix(c, '#ffffff', 0.35), k: BONE, y: '#ffd84a', e: '#ffffff', p: '#111111', o: '#2a0a0a', w: '#ffffff', outline: OUTLINE });
  return {
    dark,
    fg,
    tints,
    squireTints: tints.map((c) => mix(c, '#ffffff', 0.35)),
    sky: (dark ? [0.1, 0.16, 0.22, 0.3, 0.38] : [0.3, 0.24, 0.18, 0.12, 0.06]).map((k) => mix(bg, blue, k)),
    star: mix(bg, fg, 0.5),
    moon: dark ? mix(fg, yellow, 0.2) : mix(yellow, '#ffffff', 0.3),
    moonShade: dark ? mix(fg, '#000000', 0.2) : mix(yellow, '#ffffff', 0.6),
    mountainFar,
    mountainLit: mix(mountainFar, dark ? fg : '#ffffff', dark ? 0.12 : 0.3),
    snow: mix(mountainFar, '#ffffff', dark ? 0.5 : 0.75),
    mountainNear: mix(bg, dark ? blue : green, dark ? 0.1 : 0.28),
    pine,
    pineLit: mix(pine, green, 0.25),
    ground,
    groundFar: mix(ground, bg, 0.3),
    clearing: mix(ground, orange, 0.08),
    scorch: mix(ground, '#000000', dark ? 0.15 : 0.07),
    path: mix(ground, orange, dark ? 0.14 : 0.25),
    pathLit: mix(ground, orange, dark ? 0.24 : 0.4),
    bone: dark ? BONE : mix(BONE, '#000000', 0.25),
    grassLight: mix(ground, green, 0.35),
    grassDark: mix(ground, '#000000', 0.2),
    pebble: mix(ground, fg, 0.3),
    tent: '#c8a26a',
    tentShade: '#9a7848',
    ember: orange,
    glow: dark ? 1 : 0.5,
    firefly: mix(yellow, green, 0.5),
    hp: red,
    hpBack: mix(bg, '#000000', 0.4),
    lifeHigh: green,
    lifeMid: yellow,
    lifeLow: red,
    alert: red,
    damage: yellow,
    crit: orange,
    slash: '#ffffff',
    monsters: [green, purple, red, orange].map(monster),
    flash: Object.fromEntries('gdGkyepow'.split('').map((k) => [k, '#ffffff']).concat([['outline', OUTLINE]])) as Palette,
    fire: { a: red, b: orange, c: yellow, L: '#6b4423', l: '#4a3020', outline: OUTLINE } as Palette,
    icon: { b: blue, w: '#f5f5f5', k: '#1e1e1e', y: yellow, p: '#e88a8a', s: SKIN, g: green, outline: OUTLINE } as Palette,
  };
}
