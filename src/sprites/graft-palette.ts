import { globalScene } from "#app/global-scene";
import { Gender } from "#data/gender";
import type { PokemonSpeciesForm } from "#data/pokemon-species";
import type { PokemonType } from "#enums/pokemon-type";
import type { Pokemon } from "#field/pokemon";
import {
  buildSpriteColors,
  computeGraftColors,
  countFrameColors,
  type FramePixels,
  matchShinyColors,
  type Rgb,
} from "#sprites/graft-recolor";
import { variantColorCache } from "#sprites/variant";
import { rgbHexToRgba } from "#utils/color-utils";
import Phaser from "phaser";

/**
 * GRAFTED: Works out the color swap that shows a Pokemon's type grafts on its sprite.
 *
 * The swap goes through the same shader step fusions use, which runs after the shiny swap,
 * so it is given the colors as the Pokemon shows them and the colors to draw instead.
 */

/** The most colors the sprite shader can swap */
const PALETTE_SIZE = 32;

/** The alpha value that tells the shader to replace a color outright instead of blending as it does for fusions */
const REPLACE_ALPHA = 1;

export interface GraftPalette {
  /** The colors to replace, as the sprite shows them (after any shiny swap) */
  spriteColors: number[][];
  /** The colors to draw instead, in the same order */
  graftColors: number[][];
}

/** Get a Pokemon's type in each slot, as its species has them and as it has them after its type grafts. */
function getTypeSlots(
  pokemon: Pokemon,
  speciesForm: PokemonSpeciesForm,
): [[PokemonType, PokemonType], [PokemonType, PokemonType]] | null {
  const [graft1, graft2] = pokemon.customPokemonData.graftTypes;
  if (graft1 == null && graft2 == null) {
    return null;
  }
  const species: [PokemonType, PokemonType] = [speciesForm.type1, speciesForm.type2 ?? speciesForm.type1];
  const first = graft1 ?? speciesForm.type1;
  const effective: [PokemonType, PokemonType] = [first, graft2 ?? speciesForm.type2 ?? first];
  if (effective[0] === species[0] && effective[1] === species[1]) {
    return null;
  }
  return [species, effective];
}

/** Read the pixels of a loaded sprite's first frame. */
function getFramePixels(textureKey: string): FramePixels | null {
  if (!globalScene.textures.exists(textureKey)) {
    return null;
  }
  const texture = globalScene.textures.get(textureKey);
  const frame = texture.frames[texture.firstFrame] as Phaser.Textures.Frame | undefined;
  if (!frame || !frame.cutWidth || !frame.cutHeight) {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = frame.cutWidth;
  canvas.height = frame.cutHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    return null;
  }
  context.drawImage(
    texture.getSourceImage() as CanvasImageSource,
    frame.cutX,
    frame.cutY,
    frame.cutWidth,
    frame.cutHeight,
    0,
    0,
    frame.cutWidth,
    frame.cutHeight,
  );
  const data = context.getImageData(0, 0, frame.cutWidth, frame.cutHeight)?.data;
  return data ? { data, width: frame.cutWidth, height: frame.cutHeight } : null;
}

/** The sprites a Pokemon can be drawn with (front and back), and for a shiny, the normal sprites they come from. */
function getSpriteKeys(pokemon: Pokemon, speciesForm: PokemonSpeciesForm, ignoreOverride?: boolean) {
  const female = pokemon.getGender(ignoreOverride) === Gender.FEMALE;
  const { formIndex } = speciesForm;
  return [false, true].map(back => ({
    key: speciesForm.getSpriteKey(female, formIndex, pokemon.shiny, pokemon.variant, back),
    normalKey: speciesForm.getSpriteKey(female, formIndex, false, 0, back),
    normalPath: speciesForm.getSpriteAtlasPath(female, formIndex, false, 0, back),
  }));
}

/**
 * Get the color swap that shows a Pokemon's type grafts.
 * @param pokemon - The Pokemon
 * @param ignoreOverride - Whether to ignore a Transform or the like and look at the Pokemon itself
 * @returns The swap, or `null` if the Pokemon's sprite should be left as it is
 */
export function getGraftPalette(pokemon: Pokemon, ignoreOverride?: boolean): GraftPalette | null {
  // A transformed Pokemon looks like its target
  if (!ignoreOverride && pokemon.summonData.speciesForm) {
    return null;
  }
  const speciesForm = pokemon.getSpeciesForm(ignoreOverride);
  const types = getTypeSlots(pokemon, speciesForm);
  if (!types) {
    return null;
  }

  const textureColors = new Map<number, { count: number; edges: number }>();
  /** For a shiny stored in normal colors: the palette swap that makes it shiny */
  let toShown: Map<number, Rgb> | undefined;
  /** For a shiny stored in shiny colors: where its colors sit on the normal sprite */
  let toBase: Map<number, Map<number, number>> | undefined;

  for (const { key, normalKey } of getSpriteKeys(pokemon, speciesForm, ignoreOverride)) {
    const frame = getFramePixels(key);
    if (!frame) {
      continue;
    }
    countFrameColors(frame, textureColors);
    if (!pokemon.shiny) {
      continue;
    }
    const variantColors: Record<string, string> | undefined = variantColorCache[key]?.[pokemon.variant];
    if (variantColors) {
      toShown ??= new Map();
      for (const [from, to] of Object.entries(variantColors)) {
        const { r, g, b } = rgbHexToRgba(from);
        const shown = rgbHexToRgba(to);
        toShown.set((r << 16) | (g << 8) | b, [shown.r, shown.g, shown.b]);
      }
    } else if (key !== normalKey) {
      const normalFrame = getFramePixels(normalKey);
      if (normalFrame) {
        toBase = matchShinyColors(frame, normalFrame, toBase) ?? toBase;
      }
    }
  }
  if (textureColors.size === 0) {
    return null;
  }

  const colors = buildSpriteColors(textureColors, toShown, toBase);
  const drawn = computeGraftColors(
    colors.map(c => c.color),
    types[0],
    types[1],
  );

  const palette: GraftPalette = { spriteColors: [], graftColors: [] };
  const seen = new Set<number>();
  colors.forEach(({ color }, i) => {
    const [r, g, b] = color.shown;
    const [dr, dg, db] = drawn[i];
    const shownKey = (r << 16) | (g << 8) | b;
    if ((r === dr && g === dg && b === db) || seen.has(shownKey) || palette.spriteColors.length >= PALETTE_SIZE) {
      return;
    }
    seen.add(shownKey);
    palette.spriteColors.push([r, g, b, 255]);
    palette.graftColors.push([dr, dg, db, REPLACE_ALPHA]);
  });
  return palette.spriteColors.length > 0 ? palette : null;
}

/**
 * Queue the normal sprites a shiny Pokemon's recolor is worked out from, if they aren't loaded.
 * Only shinies stored as their own sprite need them; the loader has to be started by the caller.
 * @returns Whether anything was queued
 */
export function queueGraftSprites(pokemon: Pokemon): boolean {
  if (!pokemon.shiny || !pokemon.customPokemonData.graftTypes.some(type => type != null)) {
    return false;
  }
  let queued = false;
  for (const { key, normalKey, normalPath } of getSpriteKeys(pokemon, pokemon.getSpeciesForm(true), true)) {
    if (key !== normalKey && !variantColorCache[key]?.[pokemon.variant] && !globalScene.textures.exists(normalKey)) {
      globalScene.loadPokemonAtlas(normalKey, normalPath);
      queued = true;
    }
  }
  return queued;
}

/**
 * Show a Pokemon's type grafts on its sprite, loading the sprites that takes first if need be.
 * Call after a type is grafted onto a Pokemon whose sprite is already on screen.
 */
export function refreshGraftPalette(pokemon: Pokemon): void {
  if (queueGraftSprites(pokemon)) {
    globalScene.load.once(Phaser.Loader.Events.COMPLETE, () => pokemon.updateFusionPalette());
    if (!globalScene.load.isLoading()) {
      globalScene.load.start();
    }
    return;
  }
  pokemon.updateFusionPalette();
}
