// Sprites are rows of palette keys; '.' (or any key missing from the palette) is transparent.
export type Sprite = readonly string[];
export type Palette = Record<string, string>;

export interface HeroFrames {
  stand: Sprite;
  walk: Sprite;
  attack: Sprite;
  sleep: Sprite;
}

const HERO_STAND = [
  '...hhhh...',
  '..hhhhhh..',
  '..hhsses.m',
  '..hsssss.m',
  '...ssss..m',
  '..tttttt.m',
  '.ttttttssg',
  '.s.tttt...',
  '...cccc...',
  '...tttt...',
  '...t..t...',
  '...b..b...',
  '..bb.bb...',
];
const HERO_LEGS = ['..t....t..', '..b....b..', '.bb....bb.'];

export const HERO: HeroFrames = {
  stand: HERO_STAND,
  walk: [...HERO_STAND.slice(0, 10), ...HERO_LEGS],
  attack: [
    ...HERO_STAND.slice(0, 2),
    '..hhsses..',
    '..hsssss..',
    '...ssss...',
    '..tttttt..',
    '.ttttttssgmmmm',
    ...HERO_STAND.slice(7, 10),
    ...HERO_LEGS,
  ],
  sleep: lying(HERO_STAND),
};

// Mage and archer reuse the knight's palette keys; they lunge instead of having an attack frame.
const MAGE_STAND = [
  '.....t...g',
  '....ttt..c',
  '...ttttt.c',
  '..tttttttc',
  '..hsses..c',
  '...ssss..c',
  '..tttttssc',
  '..tttttt.c',
  '..tccctt.c',
  '.tttttttt.',
  '.tttttttt.',
  '..b....b..',
  '.bb...bb..',
];

const ARCHER_STAND = [
  '...tttt...',
  '..ttttttc.',
  '..tsses.mc',
  '..tssss.mc',
  '...ssss.mc',
  '..ttttttmc',
  '.ttttttssc',
  '.s.tttt.mc',
  '...cccc.mc',
  '...tttt.c.',
  '...t..t...',
  '...b..b...',
  '..bb.bb...',
];

function classFrames(stand: Sprite): HeroFrames {
  return { stand, walk: [...stand.slice(0, 10), ...HERO_LEGS], attack: stand, sleep: lying(stand) };
}

// Knight, mage, archer: agents take them in turn.
export const HEROES: HeroFrames[] = [HERO, classFrames(MAGE_STAND), classFrames(ARCHER_STAND)];

const SMALL_STAND = [
  '..hhh...',
  '.hhhhh..',
  '.hhses.m',
  '..sss..m',
  '.ttttssg',
  '.tttt...',
  '..cc....',
  '..t.t...',
  '.bb.bb..',
];
const SMALL_LEGS = ['.t...t..', 'bb...bb.'];

export const SMALL_HERO: HeroFrames = {
  stand: SMALL_STAND,
  walk: [...SMALL_STAND.slice(0, 7), ...SMALL_LEGS],
  attack: [...SMALL_STAND.slice(0, 2), '.hhses..', '..sss...', '.ttttsgmmm', ...SMALL_STAND.slice(5, 7), ...SMALL_LEGS],
  sleep: lying(SMALL_STAND),
};

// Left half of a symmetric sprite; the highlight 'G' stays on the left only.
function mirror(half: Sprite): Sprite {
  return half.map((r) => r + [...r].reverse().join('').replace(/G/g, 'g'));
}

const OGRE = mirror([
  '.kk..........',
  '.kkk.........',
  '..kkk........',
  '...kkk..ddddd',
  '....kkddggggg',
  '.....dgGGGggg',
  '....dgGGggggg',
  '....dgGdddggg',
  '....dggyypdgg',
  '....dggyyyggg',
  '....dgggggggd',
  '....dggoooooo',
  '....dgkowowow',
  '....dggkooooo',
  '...ddgggggggg',
  '..dgGGddggggg',
  '.dgGggd.dGggg',
  'dggggd..dgggg',
  'dgggd...dgggg',
  'kkkd....ddggg',
  'k.k.....ddgdd',
  '........dgg..',
  '.......dddd..',
]);

const SLIME = mirror([
  '........ggg',
  '......ggGgg',
  '.....gGGggg',
  '....gGGgggg',
  '...gGgggggg',
  '..gGgeeeggg',
  '..gGgeppggg',
  '.ggggeeeggg',
  '.gggggggggg',
  '.ggggoggggg',
  'gggggoooooo',
  'ggggggggggg',
  'dgggggggggg',
  'ddggggggggd',
  '.dddddddddd',
  '..d....d...',
]);

// Closed eyes: the lowest eye row becomes a dark line, the rows above it skin.
function blink(s: Sprite): Sprite {
  const eye = /[yep]/g;
  const last = s.length - 1 - [...s].reverse().findIndex((r) => /[yep]/.test(r));
  return s.map((r, i) => r.replace(eye, i === last ? 'd' : 'g'));
}

export interface MonsterKind {
  name: string;
  frames: { open: Sprite; blink: Sprite };
}

export const MONSTERS: MonsterKind[] = [
  { name: 'Ogre', frames: { open: OGRE, blink: blink(OGRE) } },
  { name: 'Slime', frames: { open: SLIME, blink: blink(SLIME) } },
];

export const TENT: Sprite = [
  '..........l..........',
  '.........tlt.........',
  '........ttlTT........',
  '.......tttlTTT.......',
  '......ttttoTTTT......',
  '.....tttttooTTTT.....',
  '....ttttttoooTTTT....',
  '...tttttttooooTTTT...',
  '..ttttttttoooooTTTT..',
  '.tttttttttoooooTTTTT.',
  'lttttttttooooooTTTTTl',
];

export const LOG_SEAT: Sprite = ['LlLlLlLlL', 'lLlLlLlLl'];
export const BONES: Sprite = ['k...k', '.k.k.', '..k..', '.k.k.', 'k...k'];
export const SKULL: Sprite = ['.kkk.', 'kokok', 'kkkkk', '.kwk.'];

const LOGS = ['.lLlLlLl.', 'Ll.lLl.lL'];
export const FIRE: Sprite[] = [
  ['....a....', '...aa....', '...aba...', '..abba.a.', '..bccba..', '.abcccba.', '..bcccb..', ...LOGS],
  ['.....a...', '....aa...', '..a.ba...', '..abbaa..', '.abccbb..', '.abcccba.', '..bcccb..', ...LOGS],
  ['...a.....', '...aa..a.', '...aba.a.', '..abbba..', '..bcccba.', '.abcccba.', '..bcccb..', ...LOGS],
];

export const ICONS = {
  read: ['bbb.bbb', 'bwwbwwb', 'bwwbwwb', 'bbbbbbb'],
  write: ['....pp', '...yyp', '..yyy.', '.yyy..', 'syy...', 'k.....'],
  command: ['kkkkkkk', 'kgkkkkk', 'kkgkkkk', 'kgkgggk', 'kkkkkkk'],
  think: [['w'], ['w.w'], ['w.w.w']],
};

const GLYPHS: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001111',
  '.': '000000000000010', '!': '010010010000010', '?': '111001010000010', k: '100101110101101', M: '101111111101101', z: '000111001010111',
};

// A 3x5 pixel font (key 'n') for damage numbers and sleep marks.
export function pixelText(text: string): Sprite {
  const rows = ['', '', '', '', ''];
  for (const ch of text) {
    const g = GLYPHS[ch] ?? '0'.repeat(15);
    for (let r = 0; r < 5; r++) rows[r] += g.slice(r * 3, r * 3 + 3).replace(/1/g, 'n').replace(/0/g, '.') + '.';
  }
  return rows.map((r) => r.slice(0, -1));
}

export function size(s: Sprite): [number, number] {
  return [Math.max(...s.map((r) => r.length)), s.length];
}

// Rotated a quarter turn counter-clockwise (head to the left) with closed eyes.
function lying(s: Sprite): Sprite {
  const rows = s.map((r) => r.replace('e', 's'));
  const [w] = size(rows);
  return Array.from({ length: w }, (_, y) => rows.map((r) => r[w - 1 - y] ?? '.').join(''));
}

const cache = new Map<string, HTMLCanvasElement>();

export function clearSpriteCache() {
  cache.clear();
}

// Draws at logical pixel (x, y); `key` must identify sprite + palette, since rendered images are cached by it.
export function drawSprite(ctx: CanvasRenderingContext2D, key: string, sprite: Sprite, palette: Palette, x: number, y: number, flip = false) {
  const k = `${key}|${flip}`;
  let img = cache.get(k);
  if (!img) cache.set(k, (img = render(sprite, palette, flip)));
  ctx.drawImage(img, Math.round(x) - 1, Math.round(y) - 1);
}

function render(sprite: Sprite, palette: Palette, flip: boolean) {
  const [w, h] = size(sprite);
  const c = document.createElement('canvas');
  c.width = w + 2;
  c.height = h + 2;
  const g = c.getContext('2d')!;
  const each = (fn: (x: number, y: number, color: string) => void) =>
    sprite.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const color = palette[ch];
        if (color) fn(flip ? w - 1 - x : x, y, color);
      }),
    );
  if (palette.outline) {
    g.fillStyle = palette.outline;
    each((x, y) => {
      g.fillRect(x, y + 1, 3, 1);
      g.fillRect(x + 1, y, 1, 3);
    });
  }
  each((x, y, color) => {
    g.fillStyle = color;
    g.clearRect(x + 1, y + 1, 1, 1);
    g.fillRect(x + 1, y + 1, 1, 1);
  });
  return c;
}
