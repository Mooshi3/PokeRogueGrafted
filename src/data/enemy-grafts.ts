import { globalScene } from "#app/global-scene";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { isDailyFinalBoss } from "#data/daily-seed-utils";
import { allAbilities, allMoves } from "#data/data-lists";
import { applyGraftPiece, canGraftPiece, type GraftPiece, getGraftTypeSlots } from "#data/graft";
import type { PokemonSpecies } from "#data/pokemon-species";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { GraftKind } from "#enums/graft-kind";
import { MoveCategory } from "#enums/move-category";
import { PERMANENT_STATS, Stat } from "#enums/stat";
import type { EnemyPokemon } from "#field/pokemon";
import type { Move } from "#moves/move";
import { PokemonMove } from "#moves/pokemon-move";
import { randSeedInt, randSeedItem } from "#utils/common";

/** The most grafts a single enemy Pokemon can have. */
export const MAX_ENEMY_GRAFTS = 6;

/** How many donors are tried for each graft before giving up on it. */
const DONOR_ATTEMPTS = 3;

/** Abilities that would only hold an enemy back, or that would leave the player unable to damage it. */
const UNWANTED_ENEMY_ABILITIES: ReadonlySet<AbilityId> = new Set([
  AbilityId.TRUANT,
  AbilityId.SLOW_START,
  AbilityId.DEFEATIST,
  AbilityId.KLUTZ,
  AbilityId.STALL,
  AbilityId.WIMP_OUT,
  AbilityId.EMERGENCY_EXIT,
  AbilityId.RUN_AWAY,
  AbilityId.WONDER_GUARD,
]);

/** The abilities PokéRogue hands out as passives: its own list of abilities worth having on any Pokemon. */
let passiveAbilities: Set<AbilityId> | undefined;

function isPassiveAbility(abilityId: AbilityId): boolean {
  if (!passiveAbilities) {
    passiveAbilities = new Set();
    for (const species of speciesDataRegistry.getAllSpecies()) {
      const passives = speciesDataRegistry.getSpeciesData(species.speciesId).passives;
      for (const passive of typeof passives === "object" ? Object.values(passives) : [passives]) {
        passiveAbilities.add(passive);
      }
    }
  }
  return passiveAbilities.has(abilityId);
}

/** The relative odds of each kind of graft an enemy can get. */
const ENEMY_GRAFT_WEIGHTS = [
  [GraftKind.STAT, 5],
  [GraftKind.MOVE, 3],
  [GraftKind.ABILITY, 1],
  [GraftKind.TYPE, 1],
] as const;

/**
 * GRAFTED: Give the enemy party its grafts for the current wave.
 *
 * The count is rolled like enemy held items: one chance per 10 waves, with bosses guaranteed half of them
 * and trainers' Pokemon a quarter. Each graft takes a trait from a Pokemon found in the current biome,
 * and never one that makes the enemy worse: a higher base stat, an attack that beats its weakest one,
 * a second type, or (bosses aside) an ability PokéRogue rates highly enough to use as a passive.
 */
export function generateEnemyGrafts(): void {
  const { currentBattle, gameMode } = globalScene;
  // The final bosses are set pieces, and a Daily Run's can have a configured ability
  if (currentBattle.isClassicFinalBoss || isDailyFinalBoss()) {
    return;
  }

  const chances = Math.ceil(gameMode.getWaveForDifficulty(currentBattle.waveIndex) / 10);
  const isTrainer = currentBattle.battleType === BattleType.TRAINER;

  for (const enemy of globalScene.getEnemyParty()) {
    const isBoss = enemy.isBoss() || (isTrainer && !!currentBattle.trainer?.config.isBoss);

    let count = 0;
    for (let c = 0; c < chances; c++) {
      if (!randSeedInt(gameMode.getEnemyModifierChance(isBoss))) {
        count++;
      }
    }
    if (isBoss) {
      count = Math.max(count, Math.floor(chances / 2));
    } else if (isTrainer) {
      count = Math.max(count, Math.floor(chances / 4));
    }
    count = Math.min(count, MAX_ENEMY_GRAFTS);

    for (let g = 0; g < count; g++) {
      rollEnemyGraft(enemy, isBoss);
    }
  }
}

/** Graft one helpful trait from a random Pokemon of the current biome onto an enemy, if one can be found. */
function rollEnemyGraft(enemy: EnemyPokemon, isBoss: boolean): void {
  const waveIndex = globalScene.currentBattle.waveIndex;
  for (let attempt = 0; attempt < DONOR_ATTEMPTS; attempt++) {
    const donor = globalScene.arena.randomSpecies(waveIndex, enemy.level, 0, 0, false);
    const options: { piece: GraftPiece; weight: number }[] = [];
    for (const [kind, weight] of ENEMY_GRAFT_WEIGHTS) {
      const piece = getEnemyPiece(enemy, donor, kind, isBoss);
      if (piece) {
        options.push({ piece, weight });
      }
    }
    if (options.length === 0) {
      continue;
    }

    let roll = randSeedInt(options.reduce((total, option) => total + option.weight, 0));
    const piece = options.find(option => (roll -= option.weight) < 0)!.piece;
    if (piece.kind === GraftKind.MOVE) {
      graftEnemyMove(enemy, piece.value);
    } else {
      applyGraftPiece(piece, enemy, 1);
    }
    return;
  }
}

/**
 * Find the piece of the given kind a donor species could give an enemy.
 * @returns The piece, or `null` if the donor has nothing of that kind that would help
 */
function getEnemyPiece(
  enemy: EnemyPokemon,
  donor: PokemonSpecies,
  kind: GraftKind,
  isBoss: boolean,
): GraftPiece | null {
  switch (kind) {
    case GraftKind.STAT: {
      const baseStats = enemy.calculateBaseStats(true);
      const betterStats = PERMANENT_STATS.filter(stat => donor.baseStats[stat] > baseStats[stat]);
      // An HP graft would do nothing for a Pokemon held at 1 HP
      const stats = enemy.hasAbility(AbilityId.WONDER_GUARD, false, true) ? betterStats.slice(1) : betterStats;
      if (stats.length === 0) {
        return null;
      }
      const stat = randSeedItem(stats);
      return { kind, value: donor.baseStats[stat], stat };
    }
    case GraftKind.MOVE: {
      const known = enemy.getMoveset(true).map(m => m.moveId);
      const attacks = donor
        .getLevelMoves()
        .filter(([level, moveId]) => level <= enemy.level && !known.includes(moveId))
        .map(([, moveId]) => allMoves[moveId])
        .filter(move => getMoveScore(enemy, move) > 0 && !move.isUnimplemented && !move.hasAttr("SacrificialAttr"));
      if (attacks.length === 0) {
        return null;
      }
      const best = attacks.reduce((a, b) => (getMoveScore(enemy, b) > getMoveScore(enemy, a) ? b : a));
      // Only if there's room for it, or it would do more for this Pokemon than its weakest attack
      const weakest = getWeakestMoveIndex(enemy);
      if (
        known.length >= 4
        && (weakest === -1 || getMoveScore(enemy, allMoves[known[weakest]]) >= getMoveScore(enemy, best))
      ) {
        return null;
      }
      return { kind, value: best.id };
    }
    case GraftKind.ABILITY: {
      // There's no telling whether a boss's own ability is better, so bosses keep theirs
      if (isBoss || enemy.customPokemonData.graftAbility !== -1) {
        return null;
      }
      const abilities = [donor.ability1, donor.ability2].filter(
        (id, index, ids) =>
          id !== AbilityId.NONE
          && ids.indexOf(id) === index
          && allAbilities[id].copiable
          && isPassiveAbility(id)
          && !UNWANTED_ENEMY_ABILITIES.has(id),
      );
      if (abilities.length === 0) {
        return null;
      }
      const piece: GraftPiece = { kind, value: randSeedItem(abilities) };
      return canGraftPiece(piece, enemy) ? piece : null;
    }
    case GraftKind.TYPE: {
      // Only as a second type: an enemy never loses a type, so a Gym Leader's team keeps its specialty
      const [type1, type2] = getGraftTypeSlots(enemy);
      if (type2 !== null || donor.type1 === type1) {
        return null;
      }
      return { kind, value: donor.type1 };
    }
    default:
      return null;
  }
}

/**
 * Rate how much damage a move does in an enemy's hands:
 * its expected power per turn, with STAB and the base stat it attacks with.
 * @returns The score, or `0` for status moves and moves without a fixed power
 */
function getMoveScore(enemy: EnemyPokemon, move: Move): number {
  if (move.category === MoveCategory.STATUS) {
    return 0;
  }
  const baseStats = enemy.calculateBaseStats(true);
  const attackStat = baseStats[move.category === MoveCategory.PHYSICAL ? Stat.ATK : Stat.SPATK];
  const stab = enemy.getTypes({ includeTeraType: false, bypassSummonData: true }).includes(move.type) ? 1.5 : 1;
  return move.calculateEffectivePower() * stab * attackStat;
}

/** Get the index of the enemy's weakest damaging move, or `-1` if it has none. */
function getWeakestMoveIndex(enemy: EnemyPokemon): number {
  let weakest = -1;
  let weakestScore = Number.POSITIVE_INFINITY;
  enemy.getMoveset(true).forEach((move, index) => {
    const score = getMoveScore(enemy, allMoves[move.moveId]);
    if (score > 0 && score < weakestScore) {
      weakest = index;
      weakestScore = score;
    }
  });
  return weakest;
}

/** Teach an enemy a grafted move, over its weakest attack if it already knows 4 moves. */
function graftEnemyMove(enemy: EnemyPokemon, moveId: number): void {
  const moveset = enemy.getMoveset(true);
  const index = moveset.length < 4 ? moveset.length : getWeakestMoveIndex(enemy);
  if (index === -1) {
    return;
  }
  enemy.moveset[index] = new PokemonMove(moveId);
}
