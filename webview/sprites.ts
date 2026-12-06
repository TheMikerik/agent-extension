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

export const MONSTER: Sprite = [
  '.k..............k.',
  '.kk............kk.',
  '..kkggggggggggkk..',
  '...gGGgggggggggg..',
  '..gGGgggggggggggg.',
  '..gGggeeggggeeggg.',
  '.gggggpeggggpegggg',
  '.gggggeeggggeegggg',
  '.ggggggggggggggggg',
  'ggggoooooooooggggg',
  'ggggowowowowoggggg',
  'ggggoooooooooggggg',
  'gggggggggggggggggg',
  '.gggggggggggggggg.',
];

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
