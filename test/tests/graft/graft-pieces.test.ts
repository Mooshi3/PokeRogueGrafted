import { applyGraftPiece, canGraftPiece, type GraftPiece, getGraftPieces } from "#data/graft";
import { AbilityId } from "#enums/ability-id";
import { GraftKind } from "#enums/graft-kind";
import { MoveId } from "#enums/move-id";
import { Nature } from "#enums/nature";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { Stat } from "#enums/stat";
import { PokemonData } from "#system/pokemon-data";
import { GameManager } from "#test/framework/game-manager";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

describe("Grafts - Pieces", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({
      type: Phaser.HEADLESS,
    });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    game.override
      .battleStyle("single")
      .moveset([MoveId.TACKLE, MoveId.GROWL])
      .nature(Nature.MODEST)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyMoveset(MoveId.SPLASH);
  });

  it("should break a Pokemon down into its moves, ability, types, nature and base stats", async () => {
    game.override.ability(AbilityId.OVERGROW);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();

    const pieces = getGraftPieces(bulbasaur);

    expect(pieces.filter(p => p.kind === GraftKind.MOVE).map(p => p.value)).toEqual([MoveId.TACKLE, MoveId.GROWL]);
    expect(pieces.filter(p => p.kind === GraftKind.ABILITY).map(p => p.value)).toEqual([AbilityId.OVERGROW]);
    expect(pieces.filter(p => p.kind === GraftKind.TYPE).map(p => p.value)).toEqual([
      PokemonType.GRASS,
      PokemonType.POISON,
    ]);
    expect(pieces.filter(p => p.kind === GraftKind.NATURE).map(p => p.value)).toEqual([Nature.MODEST]);
    expect(pieces.filter(p => p.kind === GraftKind.STAT).map(p => [p.stat, p.value])).toEqual([
      [Stat.HP, 45],
      [Stat.ATK, 49],
      [Stat.DEF, 49],
      [Stat.SPATK, 65],
      [Stat.SPDEF, 65],
      [Stat.SPD, 45],
    ]);
  });

  it("should not offer an ability that can't be copied", async () => {
    game.override.ability(AbilityId.DISGUISE);
    await game.classicMode.startBattle(SpeciesId.MIMIKYU);

    const pieces = getGraftPieces(game.field.getPlayerPokemon());

    expect(pieces.some(p => p.kind === GraftKind.ABILITY)).toBe(false);
  });

  it("should graft an ability", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();
    const piece: GraftPiece = { kind: GraftKind.ABILITY, value: AbilityId.INTIMIDATE };

    expect(canGraftPiece(piece, bulbasaur)).toBe(true);
    applyGraftPiece(piece, bulbasaur);

    expect(bulbasaur.getAbility().id).toBe(AbilityId.INTIMIDATE);
    expect(canGraftPiece(piece, bulbasaur)).toBe(false);
    expect(getGraftPieces(bulbasaur).find(p => p.kind === GraftKind.ABILITY)?.value).toBe(AbilityId.INTIMIDATE);
  });

  it("should graft a type into either slot", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const [bulbasaur, charmander] = game.scene.getPlayerParty();
    const steel: GraftPiece = { kind: GraftKind.TYPE, value: PokemonType.STEEL };

    applyGraftPiece(steel, bulbasaur, 0);
    expect(bulbasaur.getTypes()).toEqual([PokemonType.STEEL, PokemonType.POISON]);

    applyGraftPiece(steel, charmander, 1);
    expect(charmander.getTypes()).toEqual([PokemonType.FIRE, PokemonType.STEEL]);
  });

  it("should leave a single type when both slots get the same one", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();

    applyGraftPiece({ kind: GraftKind.TYPE, value: PokemonType.GRASS }, bulbasaur, 1);

    expect(bulbasaur.getTypes()).toEqual([PokemonType.GRASS]);
    expect(canGraftPiece({ kind: GraftKind.TYPE, value: PokemonType.GRASS }, bulbasaur)).toBe(false);
  });

  it("should graft a base stat and recalculate the stat", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();
    const attackBefore = bulbasaur.getStat(Stat.ATK, false);
    const hpBefore = bulbasaur.getMaxHp();

    applyGraftPiece({ kind: GraftKind.STAT, value: 150, stat: Stat.ATK }, bulbasaur);
    applyGraftPiece({ kind: GraftKind.STAT, value: 250, stat: Stat.HP }, bulbasaur);

    expect(bulbasaur.calculateBaseStats()[Stat.ATK]).toBe(150);
    expect(bulbasaur.getStat(Stat.ATK, false)).toBeGreaterThan(attackBefore);
    expect(bulbasaur.getMaxHp()).toBeGreaterThan(hpBefore);
    expect(bulbasaur.hp).toBe(bulbasaur.getMaxHp());
    expect(bulbasaur.calculateBaseStats()[Stat.DEF]).toBe(49);
  });

  it("should graft a nature", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();

    applyGraftPiece({ kind: GraftKind.NATURE, value: Nature.ADAMANT }, bulbasaur);

    expect(bulbasaur.getNature()).toBe(Nature.ADAMANT);
  });

  it("should give a Pokemon grafted with Wonder Guard 1 HP", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();

    applyGraftPiece({ kind: GraftKind.ABILITY, value: AbilityId.WONDER_GUARD }, bulbasaur);

    expect(bulbasaur.getMaxHp()).toBe(1);
  });

  it("should keep its own grafts and take the fused Pokemon's when spliced", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const [bulbasaur, charmander] = game.scene.getPlayerParty();
    applyGraftPiece({ kind: GraftKind.STAT, value: 200, stat: Stat.DEF }, bulbasaur);
    applyGraftPiece({ kind: GraftKind.ABILITY, value: AbilityId.INTIMIDATE }, charmander);
    applyGraftPiece({ kind: GraftKind.STAT, value: 145, stat: Stat.SPD }, charmander);
    applyGraftPiece({ kind: GraftKind.TYPE, value: PokemonType.STEEL }, charmander, 0);

    bulbasaur.fuse(charmander);

    const baseStats = bulbasaur.calculateBaseStats();
    expect(baseStats[Stat.DEF]).toBe(200);
    // Bulbasaur's 45 Speed averaged with Charmander's grafted 145
    expect(baseStats[Stat.SPD]).toBe(95);
    expect(bulbasaur.getAbility().id).toBe(AbilityId.INTIMIDATE);
    expect(bulbasaur.getTypes()).toEqual([PokemonType.GRASS, PokemonType.STEEL]);
  });

  it("should keep grafts through a save and reload", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();
    applyGraftPiece({ kind: GraftKind.ABILITY, value: AbilityId.INTIMIDATE }, bulbasaur);
    applyGraftPiece({ kind: GraftKind.TYPE, value: PokemonType.STEEL }, bulbasaur, 1);
    applyGraftPiece({ kind: GraftKind.STAT, value: 150, stat: Stat.SPD }, bulbasaur);

    const data = new PokemonData(JSON.parse(JSON.stringify(new PokemonData(bulbasaur))));

    expect(data.customPokemonData.graftAbility).toBe(AbilityId.INTIMIDATE);
    expect(data.customPokemonData.graftTypes).toEqual([null, PokemonType.STEEL]);
    expect(data.customPokemonData.graftStats[Stat.SPD]).toBe(150);
    expect(data.customPokemonData.hasGrafts()).toBe(true);
  });
});
