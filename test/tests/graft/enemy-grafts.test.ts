import { applyGraftPiece } from "#data/graft";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BiomeId } from "#enums/biome-id";
import { GameModes } from "#enums/game-modes";
import { GraftKind } from "#enums/graft-kind";
import { MoveId } from "#enums/move-id";
import { PokeballType } from "#enums/pokeball";
import { SpeciesId } from "#enums/species-id";
import { PERMANENT_STATS } from "#enums/stat";
import { GameManager } from "#test/framework/game-manager";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

describe("Grafts - Enemies", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({
      type: Phaser.HEADLESS,
    });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override.battleStyle("single").startingLevel(100).moveset(MoveId.SPLASH);
  });

  it("should give a late boss grafts that only improve it", async () => {
    game.override.startingWave(150).battleType(BattleType.WILD).enemyHealthSegments(3);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    const boss = game.field.getEnemyPokemon();
    expect(boss.isBoss()).toBe(true);

    const data = boss.customPokemonData;
    const speciesStats = boss.getSpeciesForm(true).baseStats;
    const graftedStats = PERMANENT_STATS.filter(stat => (data.graftStats[stat] ?? -1) >= 0);
    // 15 chances at wave 150, half of them guaranteed for a boss
    expect(graftedStats.length).toBeGreaterThan(0);
    for (const stat of graftedStats) {
      expect(data.graftStats[stat]).toBeGreaterThan(speciesStats[stat]);
    }
    expect(boss.hp).toBe(boss.getMaxHp());
    expect(boss.getMoveset().length).toBeLessThanOrEqual(4);
    // A boss keeps its own ability
    expect(data.graftAbility).toBe(-1);
  });

  it("should graft a late trainer's Pokemon", async () => {
    game.override.startingWave(150).battleType(BattleType.TRAINER);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    // 15 chances at wave 150, a quarter of them guaranteed for a trainer's Pokemon
    const enemy = game.field.getEnemyPokemon();
    const speciesStats = enemy.getSpeciesForm(true).baseStats;
    const data = enemy.customPokemonData;
    for (const stat of PERMANENT_STATS) {
      if ((data.graftStats[stat] ?? -1) >= 0) {
        expect(data.graftStats[stat]).toBeGreaterThan(speciesStats[stat]);
      }
    }
    expect(enemy.hp).toBe(enemy.getMaxHp());
  });

  it("should not graft the final boss", async () => {
    game.override.startingWave(200).startingBiome(BiomeId.END);
    await game.runToFinalBossEncounter([SpeciesId.BULBASAUR], GameModes.CLASSIC);

    const eternatus = game.field.getEnemyPokemon();

    expect(eternatus.species.speciesId).toBe(SpeciesId.ETERNATUS);
    expect(eternatus.customPokemonData.hasGrafts()).toBe(false);
  });

  it("should let a caught Pokemon keep its grafts", async () => {
    game.override.enemySpecies(SpeciesId.MAGIKARP).enemyLevel(5);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const magikarp = game.field.getEnemyPokemon();
    applyGraftPiece({ kind: GraftKind.ABILITY, value: AbilityId.INTIMIDATE }, magikarp);

    const caught = magikarp.addToParty(PokeballType.POKEBALL);

    expect(caught?.customPokemonData.graftAbility).toBe(AbilityId.INTIMIDATE);
    expect(caught?.getAbility().id).toBe(AbilityId.INTIMIDATE);
  });
});
