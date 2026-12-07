import { tmPoolTiers } from "#balance/tm-pool-tiers";
import { allAbilities, allMoves } from "#data/data-lists";
import { getNatureName, getNatureStatMultiplier } from "#data/nature";
import type { CustomPokemonData } from "#data/pokemon-data";
import { AbilityId } from "#enums/ability-id";
import { GraftKind } from "#enums/graft-kind";
import { ModifierTier } from "#enums/modifier-tier";
import { MoveId } from "#enums/move-id";
import type { Nature } from "#enums/nature";
import { PokemonType, type RegularPokemonType } from "#enums/pokemon-type";
import { getShortenedStatKey, getStatKey, PERMANENT_STATS, type PermanentStat, Stat } from "#enums/stat";
import type { Pokemon } from "#field/pokemon";
import type { PokemonMove } from "#moves/pokemon-move";
import { refreshGraftPalette } from "#sprites/graft-palette";
import { randSeedShuffle } from "#utils/common";
import { getPokemonTypeLocaleKey } from "#utils/i18n";
import i18next from "i18next";

/**
 * GRAFTED: A single trait taken from a Pokemon, which can be grafted onto another one.
 *
 * Pieces are never stored: they are offered right after a harvest (Graft Ball) or a splice (Graft Splicer),
 * and whatever is not grafted then is lost.
 */
export interface GraftPiece {
  readonly kind: GraftKind;
  /** The {@linkcode MoveId}, {@linkcode AbilityId}, {@linkcode PokemonType}, {@linkcode Nature} or base stat value */
  readonly value: number;
  /** For {@linkcode GraftKind.STAT} pieces, the stat the value belongs to */
  readonly stat?: PermanentStat;
}

/** The number of pieces a Graft Ball harvest lets the player choose from. */
export const GRAFT_HARVEST_CHOICES = 3;

/** The most stat pieces a harvest offers at once, so the choice isn't all numbers. */
const GRAFT_HARVEST_MAX_STAT_CHOICES = 2;

/**
 * Get every piece a Pokemon can be broken down into:
 * its moves, its ability, each of its types, its nature and its 6 base stats, grafts included.
 * @param pokemon - The Pokemon to break down
 * @returns The pieces, ordered by kind
 */
export function getGraftPieces(pokemon: Pokemon): GraftPiece[] {
  const pieces: GraftPiece[] = [];

  for (const move of pokemon.getMoveset(true)) {
    if (move.moveId !== MoveId.NONE && move.moveId !== MoveId.STRUGGLE && !allMoves[move.moveId].isUnimplemented) {
      pieces.push({ kind: GraftKind.MOVE, value: move.moveId });
    }
  }

  // Abilities that can't be copied (form-change abilities and the like) only work on their own species
  const ability = pokemon.getAbility(true);
  if (ability.id !== AbilityId.NONE && ability.copiable) {
    pieces.push({ kind: GraftKind.ABILITY, value: ability.id });
  }

  const types = pokemon.getTypes({ includeTeraType: false, bypassSummonData: true, ignoreThirdType: true });
  for (const type of types) {
    if (type !== PokemonType.UNKNOWN && type !== PokemonType.STELLAR) {
      pieces.push({ kind: GraftKind.TYPE, value: type });
    }
  }

  pieces.push({ kind: GraftKind.NATURE, value: pokemon.getNature() });

  const baseStats = pokemon.calculateBaseStats(true);
  for (const stat of PERMANENT_STATS) {
    pieces.push({ kind: GraftKind.STAT, value: baseStats[stat], stat });
  }

  return pieces;
}

/**
 * Randomly choose which pieces of a harvested Pokemon are offered to the player.
 * Uses the seeded RNG, so the same wave offers the same pieces after a reload.
 * @param pieces - All the pieces of the Pokemon, from {@linkcode getGraftPieces}
 * @param count - How many to offer; defaults to {@linkcode GRAFT_HARVEST_CHOICES}
 * @returns Up to `count` different pieces, in the same order as `pieces`
 */
export function pickGraftPieces(pieces: readonly GraftPiece[], count = GRAFT_HARVEST_CHOICES): GraftPiece[] {
  const picked: GraftPiece[] = [];
  let statCount = 0;
  for (const piece of randSeedShuffle(pieces.slice())) {
    if (picked.length >= count) {
      break;
    }
    if (piece.kind === GraftKind.STAT) {
      if (statCount >= GRAFT_HARVEST_MAX_STAT_CHOICES) {
        continue;
      }
      statCount++;
    }
    picked.push(piece);
  }
  return pieces.filter(p => picked.includes(p));
}

/**
 * The rarity a piece is shown with on the reward screen.
 * Moves reuse their TM rarity; stats scale with their value.
 */
export function getGraftPieceTier(piece: GraftPiece): ModifierTier {
  switch (piece.kind) {
    case GraftKind.MOVE:
      return tmPoolTiers[piece.value] ?? getMovePowerTier(piece.value);
    case GraftKind.ABILITY:
      return ModifierTier.ROGUE;
    case GraftKind.TYPE:
      return ModifierTier.GREAT;
    case GraftKind.NATURE:
      return ModifierTier.ULTRA;
    case GraftKind.STAT:
      if (piece.value >= 150) {
        return ModifierTier.MASTER;
      }
      if (piece.value >= 120) {
        return ModifierTier.ROGUE;
      }
      if (piece.value >= 90) {
        return ModifierTier.ULTRA;
      }
      if (piece.value >= 60) {
        return ModifierTier.GREAT;
      }
      return ModifierTier.COMMON;
  }
}

function getMovePowerTier(moveId: MoveId): ModifierTier {
  const power = allMoves[moveId].power;
  if (power >= 90) {
    return ModifierTier.ULTRA;
  }
  if (power >= 60) {
    return ModifierTier.GREAT;
  }
  return ModifierTier.COMMON;
}

/** The `items` atlas frame a piece is shown with. */
export function getGraftPieceIcon(piece: GraftPiece): string {
  switch (piece.kind) {
    case GraftKind.MOVE:
      return `tm_${PokemonType[allMoves[piece.value].type].toLowerCase()}`;
    case GraftKind.ABILITY:
      return "ability_capsule";
    case GraftKind.TYPE:
      return `${PokemonType[piece.value].toLowerCase()}_tera_shard`;
    case GraftKind.NATURE: {
      const boosted = PERMANENT_STATS.find(s => getNatureStatMultiplier(piece.value as Nature, s) > 1);
      return `mint_${boosted === undefined ? "neutral" : Stat[boosted].toLowerCase()}`;
    }
    case GraftKind.STAT:
      return ["hp_up", "protein", "iron", "calcium", "zinc", "carbos"][piece.stat ?? Stat.HP];
  }
}

function getTypeName(type: PokemonType): string {
  return i18next.t(getPokemonTypeLocaleKey(type));
}

/** The name of a piece, as shown on the reward screen. */
export function getGraftPieceName(piece: GraftPiece): string {
  switch (piece.kind) {
    case GraftKind.MOVE:
      return i18next.t("graft:piece.move.name", { moveName: allMoves[piece.value].name });
    case GraftKind.ABILITY:
      return i18next.t("graft:piece.ability.name", { abilityName: allAbilities[piece.value].name });
    case GraftKind.TYPE:
      return i18next.t("graft:piece.type.name", { typeName: getTypeName(piece.value) });
    case GraftKind.NATURE:
      return i18next.t("graft:piece.nature.name", { natureName: getNatureName(piece.value) });
    case GraftKind.STAT:
      return i18next.t("graft:piece.stat.name", {
        statName: i18next.t(getStatKey(piece.stat ?? Stat.HP)),
        value: piece.value,
      });
  }
}

/** The description of a piece, as shown on the reward screen. */
export function getGraftPieceDescription(piece: GraftPiece): string {
  switch (piece.kind) {
    case GraftKind.MOVE:
      return i18next.t("graft:piece.move.description", { moveName: allMoves[piece.value].name });
    case GraftKind.ABILITY:
      return i18next.t("graft:piece.ability.description", { abilityName: allAbilities[piece.value].name });
    case GraftKind.TYPE:
      return i18next.t("graft:piece.type.description", { typeName: getTypeName(piece.value) });
    case GraftKind.NATURE:
      return i18next.t("graft:piece.nature.description", {
        natureName: getNatureName(piece.value, true, true, true),
      });
    case GraftKind.STAT:
      return i18next.t("graft:piece.stat.description", {
        statName: i18next.t(getStatKey(piece.stat ?? Stat.HP)),
        value: piece.value,
      });
  }
}

/**
 * Check whether grafting a piece onto a Pokemon would change anything.
 * @param piece - The piece to graft
 * @param pokemon - The Pokemon to graft it onto
 * @returns Whether the graft can go ahead
 */
export function canGraftPiece(piece: GraftPiece, pokemon: Pokemon): boolean {
  switch (piece.kind) {
    case GraftKind.MOVE:
      return !pokemon.getMoveset(true).some(m => m.moveId === piece.value);
    case GraftKind.ABILITY: {
      // Abilities that can't be replaced (Multitype, Disguise...) are part of what their species is
      const ability = pokemon.getAbility(true);
      return ability.id !== piece.value && ability.replaceable;
    }
    case GraftKind.TYPE: {
      const types = pokemon.getTypes({ includeTeraType: false, bypassSummonData: true, ignoreThirdType: true });
      return !(types.length === 1 && types[0] === piece.value);
    }
    case GraftKind.NATURE:
      return pokemon.getNature() !== piece.value;
    case GraftKind.STAT:
      return pokemon.calculateBaseStats(true)[piece.stat ?? Stat.HP] !== piece.value;
  }
}

/**
 * Graft a piece onto a Pokemon and update its stats.
 *
 * Move pieces are not handled here: they go through the `LearnMovePhase`,
 * since the Pokemon may have to forget a move first.
 * @param piece - The piece to graft
 * @param pokemon - The Pokemon to graft it onto
 * @param typeSlot - For {@linkcode GraftKind.TYPE} pieces, the type slot (0 or 1) the new type goes in
 */
export function applyGraftPiece(piece: GraftPiece, pokemon: Pokemon, typeSlot = 1): void {
  const data: CustomPokemonData = pokemon.customPokemonData;
  switch (piece.kind) {
    case GraftKind.MOVE:
      return;
    case GraftKind.ABILITY:
      data.graftAbility = piece.value;
      break;
    case GraftKind.TYPE:
      setGraftType(pokemon, piece.value as RegularPokemonType, typeSlot);
      refreshGraftPalette(pokemon);
      break;
    case GraftKind.NATURE:
      pokemon.setCustomNature(piece.value);
      data.graftNature = true;
      break;
    case GraftKind.STAT: {
      const stat = piece.stat ?? Stat.HP;
      while (data.graftStats.length < PERMANENT_STATS.length) {
        data.graftStats.push(-1);
      }
      data.graftStats[stat] = piece.value;
      break;
    }
  }
  pokemon.calculateStats();
  // The info box (graft icon, types, HP) was drawn before the graft: an enemy's is made with the Pokemon,
  // and grafts are rolled afterwards
  void pokemon.updateInfo(true);
}

/**
 * Put a grafted type in one of a Pokemon's type slots.
 * Grafting the type the Pokemon already has in its other slot leaves it with that single type.
 */
function setGraftType(pokemon: Pokemon, type: RegularPokemonType, typeSlot: number): void {
  const data = pokemon.customPokemonData;
  const slot = typeSlot === 0 ? 0 : 1;
  const current = getGraftTypeSlots(pokemon);
  const graftTypes: (RegularPokemonType | null)[] = [data.graftTypes[0] ?? null, data.graftTypes[1] ?? null];
  graftTypes[slot] = type;
  if (current[1 - slot] === type) {
    // Same type in both slots: pin the other slot too, so a form change or fusion can't bring a second type back
    graftTypes[1 - slot] = type;
  }
  data.graftTypes = graftTypes;
}

/**
 * Get the type in each of a Pokemon's two type slots, ignoring Terastallization and battle effects.
 * @returns A tuple of the first type and the second type (`null` if the Pokemon has a single type)
 */
export function getGraftTypeSlots(pokemon: Pokemon): [PokemonType, PokemonType | null] {
  const types = pokemon.getTypes({ includeTeraType: false, bypassSummonData: true, ignoreThirdType: true });
  return [types[0], types.length > 1 ? types[1] : null];
}

/**
 * What a piece would replace on a Pokemon, for its party slot while the piece's target is being picked.
 * @param piece - The piece being grafted
 * @param pokemon - The Pokemon that could take it
 * @returns The Pokemon's ability, types or nature, or its base stat next to the piece's (`65 → 120`);
 * `null` for a move piece
 */
export function getGraftPieceComparison(piece: GraftPiece, pokemon: Pokemon): string | null {
  switch (piece.kind) {
    case GraftKind.ABILITY:
      return pokemon.getAbility(true).name;
    case GraftKind.TYPE:
      return getGraftTypeSlots(pokemon)
        .filter(type => type !== null)
        .map(type => getTypeName(type))
        .join("/");
    case GraftKind.NATURE:
      return getNatureName(pokemon.getNature());
    case GraftKind.STAT:
      return `${pokemon.calculateBaseStats(true)[piece.stat!]} → ${piece.value}`;
    default:
      return null;
  }
}

/** The moves grafted onto a Pokemon that it still knows. */
export function getGraftedMoves(pokemon: Pokemon): PokemonMove[] {
  const { graftMoves } = pokemon.customPokemonData;
  if (graftMoves.length === 0) {
    return [];
  }
  return pokemon.getMoveset(true).filter(move => graftMoves.includes(move.moveId));
}

/** Whether a Pokemon has any graft: an ability, a type, a nature, a base stat, or a move it still knows. */
export function hasGrafts(pokemon: Pokemon): boolean {
  return pokemon.customPokemonData.hasGrafts() || getGraftedMoves(pokemon).length > 0;
}

/**
 * Remember that a move a Pokemon just learned was grafted, and show the graft icon.
 * @param pokemon - The Pokemon that learned the move
 * @param moveId - The grafted move
 */
export function recordGraftMove(pokemon: Pokemon, moveId: MoveId): void {
  const { graftMoves } = pokemon.customPokemonData;
  if (!graftMoves.includes(moveId)) {
    graftMoves.push(moveId);
  }
  void pokemon.updateInfo(true);
}

/**
 * List a Pokemon's grafts, one per line: ability, types, nature, base stats, then moves.
 * An enemy's grafted move is `???` until it has used it, like the moves in its move list.
 */
export function getGraftSummary(pokemon: Pokemon): string {
  const data = pokemon.customPokemonData;
  const lines: string[] = [];
  if (data.graftAbility !== -1) {
    lines.push(allAbilities[data.graftAbility].name);
  }
  const types = data.graftTypes.filter(type => type != null);
  if (types.length > 0) {
    const typeName = [...new Set(types)].map(type => getTypeName(type)).join("/");
    lines.push(i18next.t("graft:summaryType", { typeName }));
  }
  if (data.graftNature) {
    lines.push(getNatureName(pokemon.getNature()));
  }
  for (const stat of PERMANENT_STATS) {
    const value = data.graftStats[stat];
    if (value != null && value >= 0) {
      lines.push(`${i18next.t(getShortenedStatKey(stat))} ${value}`);
    }
  }
  for (const move of getGraftedMoves(pokemon)) {
    lines.push(pokemon.isEnemy() && move.ppUsed === 0 ? "???" : move.getName());
  }
  return lines.join("\n");
}
