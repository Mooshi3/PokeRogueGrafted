import { globalScene } from "#app/global-scene";
import { speciesDataRegistry } from "#app/global-species-data-registry";
import { GREAT_TIER_TM_LEVEL_REQUIREMENT, ULTRA_TIER_TM_LEVEL_REQUIREMENT } from "#balance/moveset-generation";
import { tmPoolTiers } from "#balance/tm-pool-tiers";
import { isDailyFinalBoss } from "#data/daily-seed-utils";
import { allAbilities, allBiomes, allMoves } from "#data/data-lists";
import { applyGraftPiece, canGraftPiece, type GraftPiece, getGraftTypeSlots, recordGraftMove } from "#data/graft";
import type { PokemonSpecies } from "#data/pokemon-species";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BiomeId } from "#enums/biome-id";
import { GraftKind } from "#enums/graft-kind";
import { ModifierTier } from "#enums/modifier-tier";
import { MoveCategory } from "#enums/move-category";
import type { MoveId } from "#enums/move-id";
import type { PokemonType, RegularPokemonType } from "#enums/pokemon-type";
import { PERMANENT_STATS, Stat } from "#enums/stat";
import type { EnemyPokemon } from "#field/pokemon";
import type { Move } from "#moves/move";
import { PokemonMove } from "#moves/pokemon-move";
import { randSeedInt, randSeedItem } from "#utils/common";

/** The most grafts a single enemy Pokemon can have. */
export const MAX_ENEMY_GRAFTS = 6;

/** How many donors are tried for each graft before giving up on it. */
const DONOR_ATTEMPTS = 3;

/**
 * Abilities that hold a Pokemon back, or that do next to nothing in a PokéRogue battle.
 * They're never grafted onto an enemy, and a boss whose own ability is one of them trades it for a graft.
 */
const WEAK_ABILITIES: ReadonlySet<AbilityId> = new Set([
  // Hold it back
  AbilityId.TRUANT,
  AbilityId.SLOW_START,
  AbilityId.DEFEATIST,
  AbilityId.KLUTZ,
  AbilityId.STALL,
  AbilityId.WIMP_OUT,
  AbilityId.EMERGENCY_EXIT,
  AbilityId.RIVALRY,
  // Next to nothing: out of battle, information only, or only for an ally
  AbilityId.RUN_AWAY,
  AbilityId.BALL_FETCH,
  AbilityId.HONEY_GATHER,
  AbilityId.PICKUP,
  AbilityId.ILLUMINATE,
  AbilityId.ANTICIPATION,
  AbilityId.FOREWARN,
  AbilityId.FRISK,
  AbilityId.KEEN_EYE,
  AbilityId.BIG_PECKS,
  AbilityId.TANGLED_FEET,
  AbilityId.SUCTION_CUPS,
  AbilityId.TELEPATHY,
  AbilityId.HEALER,
  AbilityId.MINUS,
  AbilityId.PLUS,
  AbilityId.SYMBIOSIS,
  AbilityId.RECEIVER,
  AbilityId.POWER_OF_ALCHEMY,
  AbilityId.CURIOUS_MEDICINE,
]);

/** Abilities never grafted onto an enemy: the weak ones, and those that would leave the player unable to damage it. */
const UNWANTED_ENEMY_ABILITIES: ReadonlySet<AbilityId> = new Set([...WEAK_ABILITIES, AbilityId.WONDER_GUARD]);

/** From this wave on in Classic (and Challenge runs), donors come from every biome, not just the current one. */
const CLASSIC_ALL_BIOMES_WAVE = 180;
/** In Endless, donors come from every biome once the first Eternatus (wave 250) is behind. */
const ENDLESS_ALL_BIOMES_WAVE = 250;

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
  [GraftKind.TYPE, 2],
  [GraftKind.ABILITY, 1],
] as const;

/**
 * GRAFTED: Give the enemy party its grafts for the current wave.
 *
 * The count is rolled like enemy held items: one chance per 10 waves, with bosses guaranteed half of them
 * and trainers' Pokemon a quarter. Each graft takes a trait from a Pokemon found in the current biome
 * (late in a run, any biome), and never one that makes the enemy worse: a higher base stat,
 * an attack that beats its weakest one, a type in place of the one it attacks with least (or as a second type),
 * or an ability PokéRogue rates highly enough to use as a passive (for a boss, only in place of a weak one).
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
    const donor = rollDonor(waveIndex, enemy.level);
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
      applyGraftPiece(piece, enemy, getEnemyTypeSlot(enemy));
    }
    return;
  }
}

/**
 * Roll the species a graft is taken from: one from the current biome,
 * or late in a run (Classic from wave 180, Endless after the first Eternatus) one from any biome.
 */
function rollDonor(waveIndex: number, level: number): PokemonSpecies {
  const { arena, gameMode } = globalScene;
  const anyBiome = gameMode.isClassic
    ? waveIndex >= CLASSIC_ALL_BIOMES_WAVE
    : gameMode.isEndless && waveIndex > ENDLESS_ALL_BIOMES_WAVE;
  if (!anyBiome) {
    return arena.randomSpecies(waveIndex, level, 0, 0, false);
  }
  // In Classic, the End only hosts the final boss
  const biomes = [...allBiomes.keys()].filter(biomeId => biomeId !== BiomeId.END || !gameMode.isClassic);
  return arena.randomSpeciesInBiome(randSeedItem(biomes), waveIndex, level);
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
      if (enemy.customPokemonData.graftAbility !== -1) {
        return null;
      }
      // A boss's own ability may be what it's built around (Delta Stream), so it only trades a weak one
      if (isBoss && !WEAK_ABILITIES.has(enemy.getAbility(true).id)) {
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
      // One grafted type at most, so an enemy always keeps one of its own
      if (enemy.customPokemonData.graftTypes.some(type => type != null)) {
        return null;
      }
      const ownTypes = getGraftTypeSlots(enemy);
      const types = [donor.type1, donor.type2].filter(type => type !== null && !ownTypes.includes(type));
      if (types.length === 0) {
        return null;
      }
      return { kind, value: randSeedItem(types) as PokemonType };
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
function graftEnemyMove(enemy: EnemyPokemon, moveId: MoveId): void {
  const moveset = enemy.getMoveset(true);
  let index = moveset.length < 4 ? moveset.length : getWeakestMoveIndex(enemy);
  if (index === -1) {
    index = moveset.length - 1;
  }
  enemy.moveset[index] = new PokemonMove(moveId);
  recordGraftMove(enemy, moveId);
}

/**
 * Choose the type slot a grafted type goes in on an enemy.
 * A single-type Pokemon gets it as a second type. Otherwise it replaces the type the Pokemon attacks with least,
 * and never the specialty type of its trainer.
 */
function getEnemyTypeSlot(enemy: EnemyPokemon): number {
  const [type1, type2] = getGraftTypeSlots(enemy);
  if (type2 === null) {
    return 1;
  }

  const trainerConfig = enemy.hasTrainer() ? globalScene.currentBattle?.trainer?.config : undefined;
  if (trainerConfig?.hasSpecialtyType()) {
    if (type1 === trainerConfig.specialtyType) {
      return 1;
    }
    if (type2 === trainerConfig.specialtyType) {
      return 0;
    }
  }

  const countAttacks = (type: PokemonType) =>
    enemy.getMoveset(true).filter(move => {
      const data = allMoves[move.moveId];
      return data.category !== MoveCategory.STATUS && data.type === type;
    }).length;
  const attacks1 = countAttacks(type1);
  const attacks2 = countAttacks(type2);
  if (attacks1 !== attacks2) {
    return attacks1 < attacks2 ? 0 : 1;
  }
  return randSeedInt(2);
}

/**
 * GRAFTED: Graft a trainer's specialty type onto a Pokemon from outside that specialty,
 * and give it an attack of that type if it has none.
 *
 * Used for the one off-type Pokemon that Gym Leaders and the Elite Four field.
 * @param enemy - The Pokemon to graft
 * @param specialtyType - The specialty type of its trainer
 */
export function applySpecialtyGraft(enemy: EnemyPokemon, specialtyType: PokemonType): void {
  const [type1, type2] = getGraftTypeSlots(enemy);
  if (type1 !== specialtyType && type2 !== specialtyType) {
    const piece: GraftPiece = { kind: GraftKind.TYPE, value: specialtyType as RegularPokemonType };
    applyGraftPiece(piece, enemy, getEnemyTypeSlot(enemy));
  }

  const hasSpecialtyAttack = enemy.getMoveset(true).some(move => {
    const data = allMoves[move.moveId];
    return data.category !== MoveCategory.STATUS && data.type === specialtyType;
  });
  if (hasSpecialtyAttack) {
    return;
  }

  // The TM tiers PokéRogue lets an enemy of this level have, and always at least the common ones
  const allowedTiers = new Set<ModifierTier>([ModifierTier.COMMON]);
  if (enemy.level >= GREAT_TIER_TM_LEVEL_REQUIREMENT) {
    allowedTiers.add(ModifierTier.GREAT);
  }
  if (enemy.level >= ULTRA_TIER_TM_LEVEL_REQUIREMENT) {
    allowedTiers.add(ModifierTier.ULTRA);
  }
  const attacks = Object.keys(tmPoolTiers)
    .map(moveId => allMoves[Number(moveId)])
    .filter(
      move =>
        move.type === specialtyType
        && allowedTiers.has(tmPoolTiers[move.id])
        && getMoveScore(enemy, move) > 0
        && !move.isUnimplemented
        && !move.hasAttr("SacrificialAttr"),
    );
  if (attacks.length === 0) {
    return;
  }
  const best = attacks.reduce((a, b) => (getMoveScore(enemy, b) > getMoveScore(enemy, a) ? b : a));
  graftEnemyMove(enemy, best.id);
}
