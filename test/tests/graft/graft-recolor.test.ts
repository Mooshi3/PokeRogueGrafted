import { PokemonType } from "#enums/pokemon-type";
import { computeGraftColors, type Rgb, recolorTypes, type SpriteColor } from "#sprites/graft-recolor";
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
});
