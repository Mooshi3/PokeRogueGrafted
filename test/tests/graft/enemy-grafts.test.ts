import { allAbilities } from "#data/data-lists";
import { applyGraftPiece } from "#data/graft";
import { AbilityAttr } from "#enums/ability-attr";
import { AbilityId } from "#enums/ability-id";
import { BattleType } from "#enums/battle-type";
import { BiomeId } from "#enums/biome-id";
import { GameModes } from "#enums/game-modes";
import { GraftKind } from "#enums/graft-kind";
import { MoveId } from "#enums/move-id";
import { PokeballType } from "#enums/pokeball";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { PERMANENT_STATS, Stat } from "#enums/stat";
import { TrainerType } from "#enums/trainer-type";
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

  it("should show the graft icon as soon as a Pokemon is grafted", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    const enemy = game.field.getEnemyPokemon();
    // The test double keeps the icon's state on the sprite it wraps
    const graftIcon = enemy.getBattleInfo()["graftIcon"] as unknown as { phaserSprite: { visible: boolean } };
    expect(enemy.customPokemonData.hasGrafts()).toBe(false);
    expect(graftIcon.phaserSprite.visible).toBe(false);

    // Enemy grafts are rolled after the info box is made, so the icon must not wait for the next redraw
    applyGraftPiece({ kind: GraftKind.STAT, value: 200, stat: Stat.ATK }, enemy);
    expect(graftIcon.phaserSprite.visible).toBe(true);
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

  it("should give a Gym Leader one off-type Pokemon grafted into their specialty", async () => {
    game.override.startingWave(20).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.BROCK });
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    const party = game.scene.getEnemyParty();
    const grafted = party.filter(p => !p.species.isOfType(PokemonType.ROCK));

    // One Pokemon that isn't a Rock type by nature, but is one now, with a Rock attack
    expect(grafted).toHaveLength(1);
    expect(grafted[0].customPokemonData.graftTypes).toContain(PokemonType.ROCK);
    expect(grafted[0].isOfType(PokemonType.ROCK)).toBe(true);
    expect(grafted[0].getMoveset().some(m => m.getMove().type === PokemonType.ROCK && m.getMove().power > 0)).toBe(
      true,
    );
    // His signature Pokemon are still there
    expect(party.map(p => p.species.speciesId)).toContain(SpeciesId.ONIX);
  });

  it("should never graft over a specialist's type, and graft one type at most", async () => {
    game.override.startingWave(150).battleType(BattleType.TRAINER).randomTrainer({ trainerType: TrainerType.BROCK });
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    for (const enemy of game.scene.getEnemyParty()) {
      // Brock's Onix evolves into Steelix, which isn't a Rock type to begin with
      if (enemy.species.isOfType(PokemonType.ROCK) || enemy.customPokemonData.graftTypes.includes(PokemonType.ROCK)) {
        expect(enemy.isOfType(PokemonType.ROCK)).toBe(true);
      }
      expect(enemy.customPokemonData.graftTypes.filter(type => type != null).length).toBeLessThanOrEqual(1);
    }
  });

  it("should never graft a type onto a Pokemon that already has it", async () => {
    // The rival's team of 5 gets the full 6 grafts each here
    game.override.startingWave(145);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    const party = game.scene.getEnemyParty();
    expect(party.length).toBeGreaterThan(1);
    for (const enemy of party) {
      const { type1, type2 } = enemy.getSpeciesForm(true);
      for (const graftType of enemy.customPokemonData.graftTypes) {
        if (graftType != null) {
          expect([type1, type2]).not.toContain(graftType);
        }
      }
    }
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

  it("should unlock a caught Pokemon's own ability for the starter and show that one, not the grafted one", async () => {
    game.override.enemySpecies(SpeciesId.TEDDIURSA).enemyLevel(5);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const { gameData, pokemonInfoContainer } = game.scene;
    const teddiursa = game.field.getEnemyPokemon();
    // Quick Feet, with one of Teddiursa's other abilities grafted over it
    teddiursa.abilityIndex = 1;
    applyGraftPiece({ kind: GraftKind.ABILITY, value: AbilityId.PICKUP }, teddiursa);
    expect(teddiursa.getAbility().id).toBe(AbilityId.PICKUP);
    gameData.starterData[SpeciesId.TEDDIURSA].abilityAttr = 0;

    void pokemonInfoContainer.show(teddiursa, true);
    expect(pokemonInfoContainer["pokemonAbilityText"].text).toBe(allAbilities[AbilityId.QUICK_FEET].name);

    await gameData.setPokemonCaught(teddiursa, true, false, false);
    expect(gameData.starterData[SpeciesId.TEDDIURSA].abilityAttr).toBe(AbilityAttr.ABILITY_2);
  });
});
