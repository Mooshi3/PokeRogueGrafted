import { PokemonType } from "#enums/pokemon-type";
import { computeGraftColors, EMERALD_RULES, type Rgb, recolorTypes, type SpriteColor } from "#sprites/graft-recolor";
import { describe, expect, it } from "vitest";
import fixtures from "./fixtures/recolor-v3.json";

interface RecolorCase {
  pal: Rgb[];
  counts: number[];
  edges: number[];
  species: [string, string];
  eff: [string, string];
  out: Rgb[];
}

describe("Grafts - Recolor", () => {
  const toType = (name: string): PokemonType => PokemonType[name as keyof typeof PokemonType];

  it("should match the Grafted Emerald recolor on its reference cases", () => {
    const cases = fixtures.cases as unknown as RecolorCase[];
    expect(cases.length).toBeGreaterThan(300);

    for (const [index, c] of cases.entries()) {
      const out = recolorTypes(
        c.pal,
        c.counts,
        c.edges,
        [toType(c.species[0]), toType(c.species[1])],
        [toType(c.eff[0]), toType(c.eff[1])],
        undefined,
        EMERALD_RULES,
      );
      expect(out, `case ${index}: ${c.species.join("/")} -> ${c.eff.join("/")}`).toEqual(c.out);
    }
  });

  /** A simple orange body with blue wings */
  const sprite = (shown?: (base: Rgb) => Rgb): SpriteColor[] =>
    (
      [
        [[232, 128, 40], 900, 40],
        [[184, 88, 24], 400, 120],
        [[48, 112, 168], 300, 30],
        [[32, 72, 120], 150, 60],
        [[16, 16, 16], 200, 200],
      ] as [Rgb, number, number][]
    ).map(([base, count, edges]) => ({ base, shown: shown ? shown(base) : base, count, edges }));

  it("should leave a Pokemon without type grafts alone", () => {
    const colors = sprite();
    const out = computeGraftColors(
      colors,
      [PokemonType.FIRE, PokemonType.FLYING],
      [PokemonType.FIRE, PokemonType.FLYING],
    );
    expect(out).toEqual(colors.map(c => c.shown));
  });

  it("should repaint only the replaced type's colors", () => {
    const colors = sprite();
    const out = computeGraftColors(
      colors,
      [PokemonType.FIRE, PokemonType.FLYING],
      [PokemonType.FIRE, PokemonType.GRASS],
    );

    // The orange body and the outline stay; the blue wings turn green
    expect(out[0]).toEqual(colors[0].shown);
    expect(out[1]).toEqual(colors[1].shown);
    expect(out[4]).toEqual(colors[4].shown);
    for (const i of [2, 3]) {
      expect(out[i]).not.toEqual(colors[i].shown);
      expect(out[i][1]).toBeGreaterThan(out[i][0]);
      expect(out[i][1]).toBeGreaterThan(out[i][2]);
    }
  });

  it("should give a shiny its own colors where the graft changes nothing, and a shifted graft color elsewhere", () => {
    // A shiny that swaps red and blue everywhere
    const shiny = sprite(([r, g, b]) => [b, g, r]);
    const normal = sprite();
    const types = [
      [PokemonType.FIRE, PokemonType.FLYING],
      [PokemonType.FIRE, PokemonType.GRASS],
    ] as const;
    const shinyOut = computeGraftColors(shiny, types[0], types[1]);
    const normalOut = computeGraftColors(normal, types[0], types[1]);

    // The body keeps the shiny's colors
    expect(shinyOut[0]).toEqual(shiny[0].shown);
    expect(shinyOut[1]).toEqual(shiny[1].shown);
    // The grafted wings are repainted, but not in the same colors as on the normal sprite
    for (const i of [2, 3]) {
      expect(shinyOut[i]).not.toEqual(shiny[i].shown);
      expect(shinyOut[i]).not.toEqual(normalOut[i]);
    }
  });

  /** A yellow body with small red cheeks covering the given share of the body's pixels */
  const cheeky = (cheekPixels: number): SpriteColor[] =>
    (
      [
        [[248, 208, 72], 700, 30],
        [[200, 152, 40], 300, 90],
        [[224, 56, 48], cheekPixels, 0],
        [[16, 16, 16], 150, 150],
      ] as [Rgb, number, number][]
    ).map(([base, count, edges]) => ({ base, shown: base, count, edges }));
  const isBlue = ([r, , b]: Rgb) => b > r;

  it("should put a type without colors of its own on a small part that has its own color", () => {
    const colors = cheeky(60);
    const out = computeGraftColors(
      colors,
      [PokemonType.ELECTRIC, PokemonType.ELECTRIC],
      [PokemonType.ELECTRIC, PokemonType.WATER],
    );

    // Blue cheeks, and the yellow body left alone
    expect(isBlue(out[2])).toBe(true);
    expect(out[0]).toEqual(colors[0].shown);
    expect(out[1]).toEqual(colors[1].shown);
  });

  it("should use the body's shading when the small part is too small to notice", () => {
    const colors = cheeky(10);
    const out = computeGraftColors(
      colors,
      [PokemonType.ELECTRIC, PokemonType.ELECTRIC],
      [PokemonType.ELECTRIC, PokemonType.WATER],
    );

    expect(out[2]).toEqual(colors[2].shown);
    expect(isBlue(out[1])).toBe(true);
    expect(out[0]).toEqual(colors[0].shown);
  });

  it("should use the body's shading when the small part already looks like the grafted type", () => {
    const colors = cheeky(60);
    const out = computeGraftColors(
      colors,
      [PokemonType.ELECTRIC, PokemonType.ELECTRIC],
      [PokemonType.ELECTRIC, PokemonType.FIRE],
    );

    // Red cheeks wouldn't show a Fire graft
    expect(out[2]).toEqual(colors[2].shown);
    expect(out[1]).not.toEqual(colors[1].shown);
  });

  it("should not repaint the type that wasn't grafted, unlike Grafted Emerald", () => {
    // A red fish that is a Water type, with a pale fin
    const fish = (
      [
        [[248, 112, 80], 500, 20],
        [[224, 80, 56], 300, 40],
        [[176, 56, 40], 300, 100],
        [[240, 232, 200], 200, 20],
        [[16, 16, 16], 150, 150],
      ] as [Rgb, number, number][]
    ).map(([base, count, edges]) => ({ base, shown: base, count, edges }));
    const types = [
      [PokemonType.WATER, PokemonType.WATER],
      [PokemonType.WATER, PokemonType.DRAGON],
    ] as const;

    const out = computeGraftColors(fish, types[0], types[1]);
    const emerald = computeGraftColors(fish, types[0], types[1], EMERALD_RULES);

    // Its main red stays red; under Emerald's rules it turned blue because red doesn't look like Water
    expect(out[0]).toEqual(fish[0].shown);
    expect(isBlue(emerald[0])).toBe(true);
    // The graft still shows somewhere
    expect(out.some((color, i) => color.join() !== fish[i].shown.join())).toBe(true);
  });
});
