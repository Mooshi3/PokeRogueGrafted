import { PokemonType } from "#enums/pokemon-type";

/**
 * GRAFTED: Recolors a Pokemon's sprite so that its grafted types show.
 *
 * This file is pure color math, with no access to the game:
 * - {@linkcode recolorTypes} decides which of a sprite's colors stand for which type and repaints them.
 *   It is the recolor from Grafted Emerald (`recolor_v3`), kept in the same 5-bit integer math.
 * - {@linkcode computeGraftColors} applies it to a sprite's colors, and for a shiny
 *   puts the new colors through the same shift the shiny gave the colors they replace.
 */

/** A color as red, green and blue channels */
export type Rgb = [r: number, g: number, b: number];

/** One of the colors of a sprite */
export interface SpriteColor {
  /** The color in the Pokemon's normal (non-shiny) palette */
  base: Rgb;
  /** The color it is drawn in; differs from {@linkcode base} on a shiny */
  shown: Rgb;
  /** How many pixels of the sprite's first frame have this color */
  count: number;
  /** How many of those pixels touch transparency */
  edges: number;
}

// #region Tuning

/** The color each type is painted in, in 5-bit channels (the Grafted Emerald table) */
const TYPE_COLORS: Partial<Record<PokemonType, Rgb>> = {
  [PokemonType.NORMAL]: [24, 22, 20],
  [PokemonType.FIGHTING]: [26, 8, 14],
  [PokemonType.FLYING]: [16, 22, 31],
  [PokemonType.POISON]: [18, 4, 30],
  [PokemonType.GROUND]: [25, 20, 12],
  [PokemonType.ROCK]: [20, 19, 17],
  [PokemonType.BUG]: [18, 24, 6],
  [PokemonType.GHOST]: [12, 10, 16],
  [PokemonType.STEEL]: [19, 19, 22],
  [PokemonType.FIRE]: [31, 14, 6],
  [PokemonType.WATER]: [10, 18, 27],
  [PokemonType.GRASS]: [12, 24, 8],
  [PokemonType.ELECTRIC]: [28, 24, 6],
  [PokemonType.PSYCHIC]: [31, 12, 20],
  [PokemonType.ICE]: [14, 24, 27],
  [PokemonType.DRAGON]: [10, 14, 27],
  [PokemonType.DARK]: [8, 6, 10],
  [PokemonType.FAIRY]: [28, 16, 22],
};

/** Darker than this always stays (outlines) */
const OUTLINE_LUM = 4;
/** Near-white: stays unless whites cover much of the sprite */
const WHITE_LUM = 27;
const WHITE_DELTA = 6;
/** Of 16: whites covering this share of the colored + white pixels are a body color */
const WHITE_BODY = 4;
/** A color whose channels are closer together than this is a gray with no usable hue */
const SAT_THRESHOLD = 3;
/** Of 16: a gray whose pixels touch transparency this often is an outline */
const OUTLINE_EDGE = 5;
/** Of 1536: two hue groups this far apart are separate color groups */
const HUE_SPLIT = 96;
/**
 * Of 1536: three hue groups must be this far apart to count as three families.
 * Wider than {@linkcode HUE_SPLIT}, or one color's highlights and shadows pass for two families.
 */
const HUE_SPLIT_THREE = 256;
/** Of 16: a group must cover this share of the pixels to stand for a type */
const MIN_OWNER = 2;
/** The choices that differ between Grafted Emerald's recolor and this game's */
export interface RecolorRules {
  /**
   * How big another color group must be to stand for a type that has no colors of its own:
   * a share of the main group's pixels (of 256), and a share of all the sprite's pixels (of 1000).
   * Below either, that type takes the main group's shadows or highlights instead.
   */
  secondMinOfMain: number;
  secondMinOfSprite: number;
  /** How many hue families a sprite's colors can be sorted into (a body, a shell and a crest are three) */
  maxHueGroups: 2 | 3;
  /** Whether a type that wasn't grafted is repainted too when its colors don't look like it */
  repaintKept: boolean;
  /** Whether a group is passed over when repainting it in the grafted type's color would hardly show */
  skipLookalike: boolean;
}

/**
 * Grafted Emerald's rules, made for 15-color palettes:
 * small parts rarely have a color of their own there, so a type without colors mostly takes the body's shading,
 * and both types are made to show even if that means repainting the one that wasn't grafted.
 */
export const EMERALD_RULES: RecolorRules = {
  secondMinOfMain: 32,
  secondMinOfSprite: 0,
  maxHueGroups: 2,
  repaintKept: true,
  skipLookalike: false,
};

/**
 * This game's rules: only the grafted type's part changes, and a type without colors of its own
 * goes on a small part with its own color (cheeks, eyes, claws) when there is one big enough to notice.
 */
export const GRAFT_RULES: RecolorRules = {
  secondMinOfMain: 0,
  secondMinOfSprite: 22,
  maxHueGroups: 3,
  repaintKept: false,
  skipLookalike: true,
};

/**
 * How far repainting must move a group's average hue and saturation for the change to show:
 * a lot on a small part (red eyes turning orange doesn't show), less on a big one (a tan belly turning salmon does).
 */
const SHOW_DIST_SMALL = 150;
const SHOW_DIST_BIG = 25;
/** Of 16: a group covering this share of the sprite's pixels is a big one */
const SHOW_BIG = 2;
/** Of 16: the share of the main group's pixels (its shadows) a type without a group takes */
const SPLIT = 6;
/** A main group darker than this gives its highlights instead (dark shadows can't show a color) */
const DARK_MON_LUM = 12;
/** A type color darker than this (Dark) pulls harder toward its own brightness, to read as dark */
const DARK_TYPE_LUM = 9;
const DARK_PULL = 12;
/** Of 16: how far a region's mean brightness moves toward the type color's */
const LUM_PULL = 6;
/** A kept type's region looks like it within this hue/saturation distance... */
const REC_DIST = 120;
/** ...and this brightness difference */
const REC_LUM = 9;
/** A type color this close to gray and this bright (Normal, Steel, Rock) can be shown by whites */
const NEUTRAL_CHROMA = 40;
const NEUTRAL_MIN_LUM = 15;

/** How far a shiny may fade or boost the saturation of a grafted color, so that it still reads as a color */
const SHINY_SAT_MIN = 0.35;
const SHINY_SAT_MAX = 1;
/** The most vivid a grafted color gets on a shiny; a turned hue at full strength glares */
const SHINY_SAT_CAP = 0.68;
/** A part of the sprite whose normal colors are duller than this has no hue for a shiny to turn */
const SHINY_GRAY_SAT = 0.15;

// #endregion Tuning

// #region Emerald recolor (5-bit integer math)

/** C integer division (rounds toward zero) */
function cdiv(a: number, b: number): number {
  return Math.trunc(a / b);
}

function lum5([r, g, b]: Rgb): number {
  return (77 * r + 151 * g + 28 * b) >> 8;
}

/** @returns The hue of a color out of 1536, or `null` for a gray */
function hue5([r, g, b]: Rgb): number | null {
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  if (d < SAT_THRESHOLD) {
    return null;
  }
  let h: number;
  if (mx === r) {
    h = Math.trunc(((g - b) * 256) / d);
  } else if (mx === g) {
    h = 512 + Math.trunc(((b - r) * 256) / d);
  } else {
    h = 1024 + Math.trunc(((r - g) * 256) / d);
  }
  return ((h % 1536) + 1536) % 1536;
}

function chroma([r, g, b]: Rgb): [number, number] {
  return [r - g, Math.floor((r + g) / 2) - b];
}

function dist(c1: Rgb, c2: Rgb): number {
  const [a1, b1] = chroma(c1);
  const [a2, b2] = chroma(c2);
  return (a1 - a2) ** 2 + (b1 - b2) ** 2;
}

/** For matching a group to a type: hue/saturation, plus a little brightness */
function matchDist(c1: Rgb, c2: Rgb): number {
  const dl = lum5(c1) - lum5(c2);
  return dist(c1, c2) + Math.floor((dl * dl) / 4);
}

function hdist(a: number, b: number): number {
  const d = Math.abs(a - b) % 1536;
  return Math.min(d, 1536 - d);
}

function hmean(hues: [hue: number, weight: number][]): number {
  const h0 = hues[0][0];
  let total = 0;
  let acc = 0;
  for (const [h, w] of hues) {
    total += w;
    acc += (((((h - h0 + 768) % 1536) + 1536) % 1536) - 768) * w;
  }
  return (h0 + cdiv(acc, Math.max(1, total)) + 1536) % 1536;
}

function sum(indices: readonly number[], values: readonly number[]): number {
  return indices.reduce((total, i) => total + values[i], 0);
}

/**
 * Sort a sprite's hued colors into three hue families with a weighted 3-means,
 * for sprites whose colors really do fall into three (a green bulb on a teal body with a red mouth).
 * @returns The three groups, biggest first, or `null` if the colors only make one or two families
 */
function threeHueGroups(
  colored: readonly [hue: number, index: number][],
  counts: readonly number[],
): number[][] | null {
  if (colored.length < 3) {
    return null;
  }
  // Start from the two hues furthest apart, and the one furthest from both
  let centers = [colored[0][0], colored[0][0]];
  let furthest = -1;
  for (const [ha] of colored) {
    for (const [hb] of colored) {
      if (hdist(ha, hb) > furthest) {
        furthest = hdist(ha, hb);
        centers = [ha, hb];
      }
    }
  }
  let third = -1;
  for (const [h] of colored) {
    const d = Math.min(hdist(h, centers[0]), hdist(h, centers[1]));
    if (d > third) {
      third = d;
      centers[2] = h;
    }
  }
  if (third < HUE_SPLIT_THREE) {
    return null;
  }

  let clusters: (typeof colored)[] = [];
  for (let pass = 0; pass < 4; pass++) {
    clusters = centers.map(() => []);
    for (const entry of colored) {
      let nearest = 0;
      for (let c = 1; c < centers.length; c++) {
        if (hdist(entry[0], centers[c]) < hdist(entry[0], centers[nearest])) {
          nearest = c;
        }
      }
      (clusters[nearest] as [number, number][]).push(entry as [number, number]);
    }
    if (clusters.some(cluster => cluster.length === 0)) {
      return null;
    }
    centers = clusters.map(cluster => hmean(cluster.map(([h, i]) => [h, counts[i]])));
  }
  // Three families only if they all stand apart
  for (let a = 0; a < 3; a++) {
    for (let b = a + 1; b < 3; b++) {
      if (hdist(centers[a], centers[b]) < HUE_SPLIT_THREE) {
        return null;
      }
    }
  }
  return clusters.map(cluster => cluster.map(([, i]) => i)).sort((a, b) => sum(b, counts) - sum(a, counts));
}

/**
 * Sort a sprite's colors into groups, biggest hue group first:
 * up to 2 hue groups, the grays, then the whites if they're a body color.
 * @returns The groups, as lists of palette indices, and the index of the whites' group or `-1`
 */
function groupsOf(
  pal: readonly Rgb[],
  counts: readonly number[],
  edges: readonly number[],
  maxHueGroups: 2 | 3 = 2,
): [number[][], number] {
  const colored: [hue: number, index: number][] = [];
  const grays: number[] = [];
  const whites: number[] = [];
  for (let i = 0; i < pal.length; i++) {
    const l = lum5(pal[i]);
    const d = Math.max(...pal[i]) - Math.min(...pal[i]);
    if (l < OUTLINE_LUM || counts[i] === 0) {
      continue;
    }
    if (l >= WHITE_LUM && d < WHITE_DELTA) {
      whites.push(i);
      continue;
    }
    const h = hue5(pal[i]);
    if (h === null) {
      if (edges[i] * 16 < counts[i] * OUTLINE_EDGE) {
        grays.push(i);
      }
    } else {
      colored.push([h, i]);
    }
  }

  const out: number[][] = [];
  const threeGroups = maxHueGroups === 3 ? threeHueGroups(colored, counts) : null;
  if (threeGroups) {
    out.push(...threeGroups);
  } else if (colored.length > 0) {
    // Start from the two hues furthest apart, then settle with a weighted 2-means
    let ca = colored[0][0];
    let cb = colored[0][0];
    let furthest = -1;
    for (const [ha] of colored) {
      for (const [hb] of colored) {
        if (hdist(ha, hb) > furthest) {
          furthest = hdist(ha, hb);
          ca = ha;
          cb = hb;
        }
      }
    }
    let ga = colored;
    let gb: typeof colored = [];
    for (let pass = 0; pass < 4; pass++) {
      ga = colored.filter(([h]) => hdist(h, ca) <= hdist(h, cb));
      gb = colored.filter(([h]) => hdist(h, ca) > hdist(h, cb));
      if (gb.length === 0) {
        break;
      }
      ca = hmean(ga.map(([h, i]) => [h, counts[i]]));
      cb = hmean(gb.map(([h, i]) => [h, counts[i]]));
    }
    if (gb.length > 0 && hdist(ca, cb) >= HUE_SPLIT) {
      const a = ga.map(([, i]) => i);
      const b = gb.map(([, i]) => i);
      out.push(...(sum(b, counts) > sum(a, counts) ? [b, a] : [a, b]));
    } else {
      out.push(colored.map(([, i]) => i));
    }
  }
  if (grays.length > 0) {
    out.push(grays);
  }
  const whiteSum = sum(whites, counts);
  if (whites.length > 0 && whiteSum * 16 >= (whiteSum + sum(out.flat(), counts)) * WHITE_BODY) {
    out.push(whites);
    return [out, out.length - 1];
  }
  return [out, -1];
}

function mean(pal: readonly Rgb[], group: readonly number[]): Rgb {
  return [0, 1, 2].map(c => Math.floor(group.reduce((total, i) => total + pal[i][c], 0) / group.length)) as Rgb;
}

/** A type color at the given brightness */
function shade(t: Rgb, l: number): Rgb {
  const lt = Math.max(1, lum5(t));
  if (l <= lt) {
    return t.map(c => Math.floor((c * l) / lt)) as Rgb;
  }
  return t.map(c => c + Math.floor(((31 - c) * (l - lt)) / Math.max(1, 31 - lt))) as Rgb;
}

/** Repaint a group in a type color, keeping each color's brightness */
function paint(pal: readonly Rgb[], out: Rgb[], group: readonly number[], t: Rgb, painted?: number[][]): void {
  if (group.length === 0) {
    return;
  }
  painted?.push(group.slice());
  const lt = lum5(t);
  const lums = group.map(i => lum5(pal[i]));
  const pull = lt < DARK_TYPE_LUM ? DARK_PULL : LUM_PULL;
  const shift = cdiv((lt - Math.floor(lums.reduce((a, b) => a + b, 0) / lums.length)) * pull, 16);
  group.forEach((i, k) => {
    out[i] = shade(t, Math.max(OUTLINE_LUM, Math.min(30, lums[k] + shift)));
  });
}

/**
 * Split off the darkest (or brightest) colors of a group, covering about {@linkcode SPLIT}/16 of its pixels.
 * Shadows run along edges and read as shading; highlights are local and read as spots.
 * @returns The rest of the group, and the part split off
 */
function split(pal: readonly Rgb[], group: readonly number[], counts: readonly number[], bright = false): number[][] {
  const sorted = group.slice().sort((a, b) => (bright ? lum5(pal[b]) - lum5(pal[a]) : lum5(pal[a]) - lum5(pal[b])));
  const target = sum(sorted, counts) * SPLIT;
  const part: number[] = [];
  let acc = 0;
  for (const i of sorted) {
    if (part.length > 0 && Math.abs((acc + counts[i]) * 16 - target) >= Math.abs(acc * 16 - target)) {
      break;
    }
    part.push(i);
    acc += counts[i];
  }
  if (part.length === sorted.length) {
    part.pop();
  }
  return [sorted.filter(i => !part.includes(i)), part];
}

/** Whether repainting a group in a type color would change its colors enough to notice. */
function shows(pal: readonly Rgb[], counts: readonly number[], group: readonly number[], t: Rgb): boolean {
  const repainted = pal.map(c => c.slice() as Rgb);
  paint(pal, repainted, group, t);
  const pixels = Math.max(1, sum(group, counts));
  const average = (colors: readonly Rgb[]): Rgb =>
    [0, 1, 2].map(c => Math.round(group.reduce((total, i) => total + colors[i][c] * counts[i], 0) / pixels)) as Rgb;
  const isBig = pixels * 16 >= counts.reduce((a, b) => a + b, 0) * SHOW_BIG;
  return dist(average(pal), average(repainted)) >= (isBig ? SHOW_DIST_BIG : SHOW_DIST_SMALL);
}

function isNeutral(t: Rgb): boolean {
  const [a, b] = chroma(t);
  return a * a + b * b <= NEUTRAL_CHROMA && lum5(t) >= NEUTRAL_MIN_LUM;
}

function recognizable(pal: readonly Rgb[], group: readonly number[], t: Rgb): boolean {
  const m = mean(pal, group);
  return dist(m, t) <= REC_DIST && Math.abs(lum5(m) - lum5(t)) <= REC_LUM;
}

/**
 * Repaint a palette so that both of a Pokemon's effective types show.
 *
 * Each effective type gets a region of the sprite: the color group that shows the species' type in that slot,
 * or for a type with no group of its own, the next color group, else part of the main group (the shadows for a
 * darker type, the highlights for a lighter one). A region is repainted in its type's color when that type was
 * replaced, or when its colors don't look like the type (a kept type stays only if it's recognizable).
 * @param pal - The sprite's colors, in 5-bit channels
 * @param counts - For each color, its pixel count in the sprite's first frame
 * @param edges - For each color, how many of those pixels touch transparency
 * @param speciesTypes - The species' own type in each slot (the same type twice for a single-type species)
 * @param effectiveTypes - The type the Pokemon has in each slot after its grafts
 * @param painted - If given, the regions that get repainted are added to it, as lists of palette indices
 * @param rules - The rules to follow; Grafted Emerald's by default
 * @returns The repainted palette, in 5-bit channels
 */
export function recolorTypes(
  pal: readonly Rgb[],
  counts: readonly number[],
  edges: readonly number[],
  speciesTypes: readonly [PokemonType, PokemonType],
  effectiveTypes: readonly [PokemonType, PokemonType],
  painted?: number[][],
  rules: RecolorRules = EMERALD_RULES,
): Rgb[] {
  const out = pal.map(c => c.slice() as Rgb);
  const species = speciesTypes.slice();
  const eff = effectiveTypes.slice();
  const changed = [eff[0] !== species[0], eff[1] !== species[1]];
  if (!changed[0] && !changed[1]) {
    return out;
  }
  const col = (t: PokemonType): Rgb => TYPE_COLORS[t] ?? TYPE_COLORS[PokemonType.NORMAL]!;

  const [groups, white] = groupsOf(pal, counts, edges, rules.maxHueGroups);
  if (groups.length === 0) {
    return out;
  }
  const weights = groups.map(g => sum(g, counts));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const big = groups.map((_, j) => j).filter(j => weights[j] * 16 >= totalWeight * MIN_OWNER);

  const ownerOf = (t: PokemonType): number => {
    let candidates = big.filter(j => j !== white || isNeutral(col(t)));
    if (candidates.length === 0) {
      candidates = [0];
    }
    return candidates.reduce((best, j) =>
      matchDist(mean(pal, groups[j]), col(t)) < matchDist(mean(pal, groups[best]), col(t)) ? j : best,
    );
  };

  const owner = [ownerOf(species[0]), ownerOf(species[1])];
  if (species[0] !== species[1] && owner[0] === owner[1]) {
    // Both types point at the same group: it shows the closer one; the other gets what's left
    const m = mean(pal, groups[owner[0]]);
    if (matchDist(m, col(species[1])) < matchDist(m, col(species[0]))) {
      species.reverse();
      eff.reverse();
      changed.reverse();
    }
  }

  let regions: (number[] | null)[] = [groups[owner[0]], null];
  if (species[0] !== species[1] && owner[0] !== owner[1]) {
    regions[1] = groups[owner[1]];
  } else {
    // The next biggest group big enough to see (whites only for a whitish type)
    const others = groups
      .map((_, j) => j)
      .filter(j => j !== owner[0] && (j !== white || isNeutral(col(eff[1]))))
      .filter(j => !(rules.skipLookalike && changed[1] && !shows(pal, counts, groups[j], col(eff[1]))))
      .sort((a, b) => weights[b] - weights[a]);
    if (
      others.length > 0
      && weights[others[0]] * 256 >= weights[owner[0]] * rules.secondMinOfMain
      && weights[others[0]] * 1000 >= counts.reduce((a, b) => a + b, 0) * rules.secondMinOfSprite
    ) {
      regions[1] = groups[others[0]];
    }
  }

  if (eff[0] === eff[1]) {
    if (rules.repaintKept || (changed[0] && changed[1])) {
      // One type in both slots: all of it
      for (const group of groups) {
        paint(pal, out, group, col(eff[0]), painted);
      }
    } else {
      // The Pokemon lost one of its two types: only that type's part takes the other one's color
      const lost = regions[changed[0] ? 0 : 1];
      if (lost) {
        paint(pal, out, lost, col(eff[0]), painted);
      }
    }
    return out;
  }

  if (regions[1] === null) {
    const main = regions[0]!;
    // The shadows, unless they're too dark to show a color, or the highlights would leave the rest
    // looking like the kept type (a hued group only), or the kept type doesn't look right on the main group
    // and gets repainted anyway (then the highlights take the second type instead of clashing shading)
    const bright =
      lum5(mean(pal, main)) < DARK_MON_LUM
      || (rules.repaintKept && !changed[0] && !recognizable(pal, main, col(eff[0])));
    regions = split(pal, main, counts, bright);
    if (
      !bright
      && !changed[0]
      && !recognizable(pal, regions[0]!, col(eff[0]))
      && main.every(i => hue5(pal[i]) !== null)
    ) {
      const alt = split(pal, main, counts, true);
      if (recognizable(pal, alt[0], col(eff[0]))) {
        regions = alt;
      }
    }
    // The part shows the second type; the rest shows the first
    if (changed[1] || rules.repaintKept) {
      paint(pal, out, regions[1]!, col(eff[1]), painted);
    }
    if (changed[0] || (rules.repaintKept && !recognizable(pal, regions[0]!, col(eff[0])))) {
      paint(pal, out, regions[0]!, col(eff[0]), painted);
    }
    return out;
  }

  for (let k = 0; k < 2; k++) {
    if (changed[k] || (rules.repaintKept && !recognizable(pal, regions[k]!, col(eff[k])))) {
      paint(pal, out, regions[k]!, col(eff[k]), painted);
    }
  }
  return out;
}

// #endregion Emerald recolor

// #region Shiny shift

function to5([r, g, b]: Rgb): Rgb {
  return [r >> 3, g >> 3, b >> 3];
}

function to8([r, g, b]: Rgb): Rgb {
  return [(r << 3) | (r >> 2), (g << 3) | (g >> 2), (b << 3) | (b >> 2)];
}

function sameColor(a: Rgb, b: Rgb): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** @returns Hue (0-1), saturation (0-1) and lightness (0-1) */
function toHsl([r, g, b]: Rgb): [number, number, number] {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const mx = Math.max(rf, gf, bf);
  const mn = Math.min(rf, gf, bf);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d === 0) {
    return [0, 0, l];
  }
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (mx === rf) {
    h = ((gf - bf) / d + 6) % 6;
  } else if (mx === gf) {
    h = (bf - rf) / d + 2;
  } else {
    h = (rf - gf) / d + 4;
  }
  return [h / 6, Math.min(1, s), l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((h % 1) + 1) % 1) * 6;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][Math.min(5, Math.floor(hp))];
  return [r, g, b].map(v => Math.round(Math.min(1, Math.max(0, v + m)) * 255)) as Rgb;
}

/** How bright a color looks (0-255): green counts for much more than blue */
function luma([r, g, b]: Rgb): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Find the color of the given hue and saturation that looks as bright as `target` (0-255). */
function atLuma(hue: number, sat: number, target: number): Rgb {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 12; step++) {
    const mid = (low + high) / 2;
    if (luma(fromHsl(hue, sat, mid)) < target) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return fromHsl(hue, sat, (low + high) / 2);
}

/**
 * Put the grafted colors of one part of a sprite through the change a shiny made to that part.
 *
 * Where the part has a hue on the normal sprite, the grafted colors' hue turns as far as the shiny turned it.
 * Where the part is gray, there is no hue to turn, so the grafted colors take on the tint the shiny gave the gray.
 * Either way each color gets as much brighter or darker, and more or less vivid, as the shiny made the color it replaces.
 * @param colors - The colors of that part of the sprite
 * @param painted - The color the graft gives each of them on the normal sprite
 * @returns The color to draw each of them in on the shiny
 */
function shinyShift(colors: readonly SpriteColor[], painted: readonly Rgb[]): Rgb[] {
  const pixels = colors.reduce((total, color) => total + color.count, 0);
  const baseSat = colors.reduce((total, color) => total + toHsl(color.base)[1] * color.count, 0) / Math.max(1, pixels);

  // How far the shiny turned the hue of this part: the pixel-weighted circular mean of each color's own turn
  let x = 0;
  let y = 0;
  for (const color of colors) {
    const [hb, sb] = toHsl(color.base);
    const [hs, ss] = toHsl(color.shown);
    const weight = color.count * Math.min(sb, ss);
    x += Math.cos((hs - hb) * 2 * Math.PI) * weight;
    y += Math.sin((hs - hb) * 2 * Math.PI) * weight;
  }
  const turnsHue = baseSat >= SHINY_GRAY_SAT && Math.hypot(x, y) > 1e-6;
  const hueShift = turnsHue ? Math.atan2(y, x) / (2 * Math.PI) : 0;

  return colors.map((color, i) => {
    // Brightness is judged by eye, since a turned hue changes how bright a color looks
    const target = Math.min(245, Math.max(10, luma(painted[i]) + luma(color.shown) - luma(color.base)));
    if (!turnsHue) {
      // Add the shiny's tint: the difference between its color and the gray it replaces
      const tinted = painted[i].map((channel, c) =>
        Math.min(255, Math.max(0, channel + color.shown[c] - color.base[c])),
      ) as Rgb;
      const [h, s] = toHsl(tinted);
      return atLuma(h, Math.min(SHINY_SAT_CAP, s), target);
    }
    const [hp, sp] = toHsl(painted[i]);
    const sb = toHsl(color.base)[1];
    const ss = toHsl(color.shown)[1];
    const satRatio = sb > 0.05 ? Math.min(SHINY_SAT_MAX, Math.max(SHINY_SAT_MIN, ss / sb)) : 1;
    return atLuma(hp + hueShift, Math.min(SHINY_SAT_CAP, sp * satRatio), target);
  });
}

// #endregion Shiny shift

/**
 * Work out the color each of a sprite's colors is drawn in once its Pokemon's type grafts are counted.
 *
 * The recolor is worked out on the normal palette. A shiny keeps its own colors wherever the graft changes nothing,
 * and where it does, the new color goes through the same shift the shiny gave the old one.
 * So every shiny tier of a grafted Pokemon looks different, the way the tiers themselves do.
 * @param colors - The sprite's colors
 * @param speciesTypes - The species' own type in each slot (the same type twice for a single-type species)
 * @param effectiveTypes - The type the Pokemon has in each slot after its grafts
 * @returns For each color, in the same order, the color to draw it in (8-bit channels)
 */
export function computeGraftColors(
  colors: readonly SpriteColor[],
  speciesTypes: readonly [PokemonType, PokemonType],
  effectiveTypes: readonly [PokemonType, PokemonType],
  rules: RecolorRules = GRAFT_RULES,
): Rgb[] {
  const pal = colors.map(c => to5(c.base));
  const regions: number[][] = [];
  const recolored = recolorTypes(
    pal,
    colors.map(c => c.count),
    colors.map(c => c.edges),
    speciesTypes,
    effectiveTypes,
    regions,
    rules,
  );

  const drawn = colors.map(color => color.shown);
  const isShiny = colors.some(c => !sameColor(c.base, c.shown));
  for (const region of regions) {
    const painted = region.map(i => to8(recolored[i]));
    const shifted = isShiny
      ? shinyShift(
          region.map(i => colors[i]),
          painted,
        )
      : painted;
    region.forEach((i, k) => {
      drawn[i] = shifted[k];
    });
  }
  return drawn;
}

/** A sprite frame's pixels, as RGBA bytes */
export interface FramePixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function pixelKey(data: Uint8ClampedArray, offset: number): number {
  return (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
}

function keyToRgb(key: number): Rgb {
  return [(key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff];
}

/**
 * Count the pixels of each color in a sprite frame, and how many of them touch transparency or the frame's edge.
 * @param frame - The frame's pixels
 * @param into - Counts from another frame of the same sprite (its back, say) to add to
 * @returns The counts, keyed by color (`0xRRGGBB`)
 */
export function countFrameColors(
  frame: FramePixels,
  into: Map<number, { count: number; edges: number }> = new Map(),
): Map<number, { count: number; edges: number }> {
  const { data, width, height } = frame;
  const isClear = (x: number, y: number) =>
    x < 0 || y < 0 || x >= width || y >= height || data[(y * width + x) * 4 + 3] === 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] === 0) {
        continue;
      }
      const key = pixelKey(data, offset);
      let entry = into.get(key);
      if (!entry) {
        entry = { count: 0, edges: 0 };
        into.set(key, entry);
      }
      entry.count++;
      if (isClear(x + 1, y) || isClear(x - 1, y) || isClear(x, y + 1) || isClear(x, y - 1)) {
        entry.edges++;
      }
    }
  }
  return into;
}

/**
 * Match the colors of a shiny sprite to those of the normal sprite, pixel for pixel.
 * Works for shinies that are the same drawing in other colors; a redrawn shiny has no such match.
 * @param shiny - The first frame of the shiny sprite
 * @param normal - The first frame of the normal sprite
 * @param into - Votes from another pair of frames of the same sprite to add to
 * @returns For each shiny color, how often each normal color sits in the same place;
 *   or `null` if the two frames aren't the same size
 */
export function matchShinyColors(
  shiny: FramePixels,
  normal: FramePixels,
  into: Map<number, Map<number, number>> = new Map(),
): Map<number, Map<number, number>> | null {
  if (shiny.width !== normal.width || shiny.height !== normal.height) {
    return null;
  }
  for (let offset = 0; offset < shiny.data.length; offset += 4) {
    if (shiny.data[offset + 3] === 0 || normal.data[offset + 3] === 0) {
      continue;
    }
    const shinyKey = pixelKey(shiny.data, offset);
    let votes = into.get(shinyKey);
    if (!votes) {
      votes = new Map();
      into.set(shinyKey, votes);
    }
    const normalKey = pixelKey(normal.data, offset);
    votes.set(normalKey, (votes.get(normalKey) ?? 0) + 1);
  }
  return into;
}

/**
 * Build the list of a sprite's colors for {@linkcode computeGraftColors}.
 * @param textureColors - The pixel counts of the sprite as it is stored, from {@linkcode countFrameColors}
 * @param toShown - For a shiny stored in its normal colors: the palette swap that makes it shiny
 * @param toBase - For a shiny stored in its shiny colors: the matches from {@linkcode matchShinyColors}
 * @returns The colors, most common first, with the color each one has in the stored sprite
 */
export function buildSpriteColors(
  textureColors: Map<number, { count: number; edges: number }>,
  toShown?: Map<number, Rgb>,
  toBase?: Map<number, Map<number, number>> | null,
): { stored: Rgb; color: SpriteColor }[] {
  const out: { stored: Rgb; color: SpriteColor }[] = [];
  for (const [key, { count, edges }] of textureColors) {
    const stored = keyToRgb(key);
    let base = stored;
    let shown = stored;
    if (toShown) {
      shown = toShown.get(key) ?? stored;
    } else if (toBase) {
      const votes = toBase.get(key);
      if (votes) {
        let best = -1;
        for (const [normalKey, n] of votes) {
          if (n > best) {
            best = n;
            base = keyToRgb(normalKey);
          }
        }
      }
    }
    out.push({ stored, color: { base, shown, count, edges } });
  }
  return out.sort((a, b) => b.color.count - a.color.count);
}
