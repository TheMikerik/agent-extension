import type { AgentView } from '../src/types';
import { tok } from './format';
import { FIRE, HERO, ICONS, MONSTER, SMALL_HERO, clearSpriteCache, drawSprite, size, type HeroFrames, type Palette } from './sprites';

export const W = 320;
export const H = 180;
const GROUND_Y = 56;
const FIRE_X = 74;
const FIRE_Y = 118;
const MONSTER_X = 258;
const MONSTER_Y = 128;
const SPEED = 45;
const MONSTER_HP = 12;
const RESPAWN_MS = 2500;
const FLOAT_MS = 1200;
const SLEEP_AFTER_MS = 60_000;
const SKIN = '#f1c27d';
const OUTLINE = 'rgba(0, 0, 0, 0.85)';
const PEBBLES = [[20, 150], [44, 170], [110, 160], [150, 80], [176, 168], [205, 70], [296, 160], [300, 92], [132, 128], [12, 98], [60, 64], [250, 172]];

type Activity = 'think' | 'read' | 'write' | 'command';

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
  x: number;
  y: number;
  born: number;
}

type Theme = ReturnType<typeof readTheme>;

export class Scene {
  private readonly ctx: CanvasRenderingContext2D;
  private heroes = new Map<string, Hero>();
  private floaters: Floater[] = [];
  private monster = { hp: MONSTER_HP, flashUntil: 0, diedAt: 0, kind: 0 };
  private theme: Theme = readTheme();
  private started = false;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  refreshTheme() {
    clearSpriteCache();
    this.theme = readTheme();
  }

  setAgents(agents: AgentView[]) {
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
      [h.x, h.y] = parent && !added.includes(parent) ? [parent.x, parent.y] : this.started ? [FIRE_X, FIRE_Y + 10] : [h.tx, h.ty];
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
    if (m.diedAt && now - m.diedAt > RESPAWN_MS) Object.assign(m, { diedAt: 0, hp: MONSTER_HP, kind: m.kind + 1 });
    this.floaters = this.floaters.filter((f) => now - f.born < FLOAT_MS);
    this.draw(now);
  }

  draw(now: number) {
    const { ctx, theme: t } = this;
    ctx.fillStyle = t.bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = t.ground;
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);
    ctx.fillStyle = t.pebble;
    for (const [x, y] of PEBBLES) ctx.fillRect(x, y, 2, 1);

    const f = Math.floor(now / 150) % FIRE.length;
    drawSprite(ctx, `fire${f}`, FIRE[f], t.fire, FIRE_X - 4, FIRE_Y - FIRE[f].length);
    this.drawMonster(now);
    for (const h of [...this.heroes.values()].sort((a, b) => a.y - b.y)) this.drawHero(h, now);

    ctx.font = `bold 7px ${t.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 2;
    ctx.strokeStyle = OUTLINE;
    ctx.fillStyle = t.damage;
    for (const fl of this.floaters) {
      const p = (now - fl.born) / FLOAT_MS;
      ctx.globalAlpha = Math.min(1, (1 - p) * 3);
      ctx.strokeText(fl.text, fl.x, fl.y - p * 18);
      ctx.fillText(fl.text, fl.x, fl.y - p * 18);
    }
    ctx.globalAlpha = 1;
  }

  private layout() {
    const zone = (h: Hero) => (h.agent.state === 'working' ? 'battle' : 'camp');
    // A subagent stands next to its parent when both are in the same zone.
    const leaderOf = (h: Hero) => {
      const p = h.agent.parentId ? this.heroes.get(h.agent.parentId) : undefined;
      return p && zone(p) === zone(h) ? p : undefined;
    };
    const all = [...this.heroes.values()];
    const leaders = all.filter((h) => !leaderOf(h));
    const battle = leaders.filter((h) => zone(h) === 'battle');
    const camp = leaders.filter((h) => zone(h) === 'camp');
    battle.forEach((h, i) => {
      const row = i % 4;
      h.tx = 234 - Math.floor(i / 4) * 26 - (row % 2) * 8;
      h.ty = 88 + row * 26;
    });
    camp.forEach((h, i) => {
      const a = Math.PI + ((i + 0.5) / camp.length) * 2 * Math.PI;
      h.tx = Math.round(FIRE_X + Math.cos(a) * (30 + camp.length * 2));
      h.ty = Math.round(FIRE_Y + Math.sin(a) * 24);
    });
    const followers = new Map<Hero, number>();
    for (const h of all) {
      const p = leaderOf(h);
      if (!p) continue;
      const j = followers.get(p) ?? 0;
      followers.set(p, j + 1);
      h.tx = p.tx - 10 - j * 7;
      h.ty = p.ty - 5;
    }
  }

  private hit(h: Hero, tokens: number, now: number) {
    h.attackUntil = now + 300;
    this.floaters.push({ text: tok(tokens), x: MONSTER_X + 9 + Math.random() * 12 - 6, y: MONSTER_Y - 18, born: now });
    const m = this.monster;
    if (m.diedAt) return;
    m.flashUntil = now + 150;
    if (--m.hp <= 0) m.diedAt = now;
  }

  private drawMonster(now: number) {
    const { ctx, theme: t, monster: m } = this;
    const since = now - m.diedAt;
    if (m.diedAt && (since > 900 || Math.floor(since / 90) % 2)) return;
    const [w, h] = size(MONSTER);
    const flash = now < m.flashUntil;
    const kind = m.kind % t.monsters.length;
    const bob = Math.floor(now / 400) % 2;
    drawSprite(ctx, flash ? 'monster-flash' : `monster${kind}`, MONSTER, flash ? t.flash : t.monsters[kind], MONSTER_X, MONSTER_Y - h + bob);
    const top = MONSTER_Y - h - 6;
    ctx.fillStyle = t.hpBack;
    ctx.fillRect(MONSTER_X - 1, top, w + 2, 3);
    ctx.fillStyle = t.hp;
    ctx.fillRect(MONSTER_X, top + 1, Math.round((w * Math.max(0, m.hp)) / MONSTER_HP), 1);
  }

  private drawHero(h: Hero, now: number) {
    const { ctx, theme: t } = this;
    const a = h.agent;
    const small = a.parentId !== undefined;
    const frames: HeroFrames = small ? SMALL_HERO : HERO;
    const variant = Math.max(0, (parseInt(a.name.replace(/\D/g, ''), 10) || 1) - 1) % t.heroes.length;
    const sleeping = a.state === 'idle' && !h.walking && Date.now() - a.lastActivityAt > SLEEP_AFTER_MS;
    const attacking = now < h.attackUntil;
    const frame: keyof HeroFrames = sleeping ? 'sleep' : attacking ? 'attack' : h.walking && Math.floor(now / 140) % 2 ? 'walk' : 'stand';
    const sprite = frames[frame];
    const [w, sh] = size(sprite);
    const [bodyW] = size(frames.stand);
    const left = sleeping ? h.x - w / 2 : (h.facing > 0 ? h.x - bodyW / 2 : h.x + bodyW / 2 - w) + (attacking ? 2 * h.facing : 0);
    const top = h.y - sh;
    drawSprite(ctx, `${small ? 's' : 'h'}-${frame}-${variant}`, sprite, t.heroes[variant], left, top, h.facing < 0);

    if (sleeping) {
      const z = (now / 700) % 3;
      ctx.font = `6px ${t.font}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = t.fg;
      ctx.globalAlpha = 1 - z / 3;
      ctx.fillText('z', left + z * 2, top - 1 - z * 3);
      ctx.globalAlpha = 1;
    } else if (a.state === 'working' && !h.walking) {
      const act = activity(a.currentTool);
      const n = Math.floor(now / 400) % ICONS.think.length;
      const icon = act === 'think' ? ICONS.think[n] : ICONS[act];
      const [iw, ih] = size(icon);
      drawSprite(ctx, `icon-${act}-${n}`, icon, t.icon, Math.round(h.x - iw / 2), top - ih - 3);
    }

    if (!small) {
      ctx.font = `5px ${t.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = t.fg;
      ctx.fillText(a.name, h.x, h.y + 2);
    }
  }
}

function activity(tool?: string): Activity {
  if (!tool || tool === 'Task' || tool === 'Agent') return 'think';
  if (/^(Read|Grep|Glob|LS|NotebookRead|WebFetch|WebSearch)$/.test(tool)) return 'read';
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(tool)) return 'write';
  return 'command';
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
  const hero = (t: string, h: string): Palette => ({ h, t, s: SKIN, e: '#1e1e1e', m: '#c9ced4', g: yellow, c: '#6b4423', b: '#4a3020', outline: OUTLINE });
  const monster = (g: string): Palette => ({ g, G: '#f0f0f0', k: '#e8e0c8', e: '#ffffff', p: '#111111', o: '#2a0a0a', w: '#ffffff', outline: OUTLINE });
  return {
    bg: v('editor-background', '#1e1e1e'),
    ground: v('editorWidget-background', '#252526'),
    fg: v('foreground', '#cccccc'),
    pebble: v('descriptionForeground', '#999999'),
    hp: red,
    hpBack: v('editorWidget-border', '#454545'),
    damage: yellow,
    font: v('editor-font-family', 'monospace'),
    heroes: [hero(blue, '#6b3e26'), hero(green, '#e0c068'), hero(purple, '#2b2b2b')],
    monsters: [green, purple, red, orange].map(monster),
    flash: Object.fromEntries('gGkepow'.split('').map((k) => [k, '#ffffff']).concat([['outline', OUTLINE]])) as Palette,
    fire: { a: red, b: orange, c: yellow, L: '#6b4423', l: '#4a3020', outline: OUTLINE } as Palette,
    icon: { b: blue, w: '#f5f5f5', k: '#1e1e1e', y: yellow, p: '#e88a8a', s: SKIN, g: green, outline: OUTLINE } as Palette,
  };
}
