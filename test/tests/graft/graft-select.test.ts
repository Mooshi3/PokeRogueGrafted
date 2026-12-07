import type { BattleScene } from "#app/battle-scene";
import { modifierTypes } from "#data/data-lists";
import type { GraftPiece } from "#data/graft";
import { getGraftSummary, hasGrafts } from "#data/graft";
import { AbilityId } from "#enums/ability-id";
import { Button } from "#enums/buttons";
import { GraftKind } from "#enums/graft-kind";
import { MoveId } from "#enums/move-id";
import { PokeballType } from "#enums/pokeball";
import { PokemonType } from "#enums/pokemon-type";
import { SpeciesId } from "#enums/species-id";
import { Stat } from "#enums/stat";
import { UiMode } from "#enums/ui-mode";
import { isGraftPieceModifierType } from "#modifiers/modifier-type";
import { SelectModifierPhase } from "#phases/select-modifier-phase";
import { GameManager } from "#test/framework/game-manager";
import { ModifierSelectUiHandler } from "#ui/modifier-select-ui-handler";
import type { PartyUiHandler } from "#ui/party-ui-handler";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Grafts - Selection", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;
  let scene: BattleScene;

  beforeAll(() => {
    phaserGame = new Phaser.Game({
      type: Phaser.HEADLESS,
    });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
    scene = game.scene;
    game.override
      .battleStyle("single")
      .moveset([MoveId.TACKLE, MoveId.GROWL])
      .startingLevel(50)
      .enemyLevel(5)
      .enemySpecies(SpeciesId.MAGIKARP)
      .enemyMoveset(MoveId.SPLASH);
  });

  function getSelectHandler(): ModifierSelectUiHandler {
    return scene.ui.handlers.find(h => h instanceof ModifierSelectUiHandler) as ModifierSelectUiHandler;
  }

  /** Start a graft selection with the given pieces and wait for it to take input. */
  async function startGraftSelect(pieces: GraftPiece[]): Promise<ModifierSelectUiHandler> {
    scene.phaseManager.unshiftPhase(
      new SelectModifierPhase(0, undefined, { graft: { pieces, splice: false }, rerollMultiplier: -1 }),
    );
    game.move.select(MoveId.TACKLE);
    await game.phaseInterceptor.to("SelectModifierPhase");
    expect(scene.ui.mode).toBe(UiMode.MODIFIER_SELECT);
    const handler = getSelectHandler();
    await vi.waitFor(() => expect(handler["awaitingActionInput"]).toBe(true));
    return handler;
  }

  /** Pick the party member in the given slot, with the first option of its menu. */
  async function selectPartySlot(slot: number): Promise<void> {
    await vi.waitFor(() => expect(scene.ui.mode).toBe(UiMode.PARTY));
    const partyHandler = scene.ui.getHandler() as PartyUiHandler;
    partyHandler.setCursor(slot);
    partyHandler.processInput(Button.ACTION);
    partyHandler.processInput(Button.ACTION);
  }

  it("should start a run without Graft Balls", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);

    expect(scene.pokeballCounts[PokeballType.GRAFT_BALL]).toBe(0);
  });

  it.each([
    { wave: 8, partySize: 2 },
    { wave: 25, partySize: 3 },
  ])("should get 5 Graft Balls from the rival on wave $wave", async ({ wave, partySize }) => {
    game.override.startingWave(wave).startingLevel(2000);
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    expect(scene.getEnemyParty()).toHaveLength(partySize);
    expect(scene.pokeballCounts[PokeballType.GRAFT_BALL]).toBe(0);

    for (let i = 1; i < partySize; i++) {
      game.move.select(MoveId.TACKLE);
      await game.toNextTurn();
    }
    game.move.select(MoveId.TACKLE);
    await game.phaseInterceptor.to("SelectModifierPhase", false);

    expect(scene.pokeballCounts[PokeballType.GRAFT_BALL]).toBe(5);
  });

  it("should offer pieces of a harvested Pokemon instead of catching it", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    scene.pokeballCounts[PokeballType.GRAFT_BALL] = 3;
    const dexEntry = scene.gameData.dexData[SpeciesId.MAGIKARP];
    const dexBefore = { ivs: [...dexEntry.ivs], natureAttr: dexEntry.natureAttr };
    const showCatchInfo = vi.spyOn(scene.pokemonInfoContainer, "show");

    game.doThrowPokeball(PokeballType.GRAFT_BALL);
    await game.phaseInterceptor.to("SelectModifierPhase");

    expect(scene.pokeballCounts[PokeballType.GRAFT_BALL]).toBe(2);
    expect(scene.getPlayerParty()).toHaveLength(1);
    expect(scene.ui.mode).toBe(UiMode.MODIFIER_SELECT);
    const handler = getSelectHandler();
    expect(handler.options).toHaveLength(3);
    expect(handler.options.every(o => isGraftPieceModifierType(o.modifierTypeOption.type))).toBe(true);
    expect(handler.shopOptionsRows.flat()).toHaveLength(0);
    expect(scene.gameData.dexData[SpeciesId.MAGIKARP].caughtAttr).toBe(0n);
    // Nothing is recorded for the starter, so the catch panel that marks IVs, ability and nature as new stays away
    expect(dexEntry.ivs).toEqual(dexBefore.ivs);
    expect(dexEntry.natureAttr).toBe(dexBefore.natureAttr);
    expect(showCatchInfo).not.toHaveBeenCalled();
  });

  it("should graft the chosen piece onto the chosen party member", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER);
    const charmander = scene.getPlayerParty()[1];
    const handler = await startGraftSelect([
      { kind: GraftKind.ABILITY, value: AbilityId.INTIMIDATE },
      { kind: GraftKind.STAT, value: 160, stat: Stat.SPATK },
    ]);
    expect(handler.options).toHaveLength(2);

    handler.setRowCursor(1);
    handler.setCursor(1);
    handler.processInput(Button.ACTION);
    await selectPartySlot(1);
    await game.phaseInterceptor.to("SelectModifierPhase", false);

    expect(charmander.calculateBaseStats()[Stat.SPATK]).toBe(160);
    expect(charmander.getAbility().id).not.toBe(AbilityId.INTIMIDATE);
  });

  it("should ask which type a type piece replaces", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();
    const handler = await startGraftSelect([{ kind: GraftKind.TYPE, value: PokemonType.STEEL }]);

    handler.setRowCursor(1);
    handler.setCursor(0);
    handler.processInput(Button.ACTION);
    await selectPartySlot(0);
    await vi.waitFor(() => expect(scene.ui.mode).toBe(UiMode.OPTION_SELECT));
    // Options: Grass, Poison, Cancel
    scene.ui.getHandler().processInput(Button.DOWN);
    scene.ui.getHandler().processInput(Button.ACTION);
    await game.phaseInterceptor.to("SelectModifierPhase", false);

    expect(bulbasaur.getTypes()).toEqual([PokemonType.GRASS, PokemonType.STEEL]);
  });

  it("should go back to the pieces when the type prompt is cancelled", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR);
    const bulbasaur = game.field.getPlayerPokemon();
    const handler = await startGraftSelect([{ kind: GraftKind.TYPE, value: PokemonType.STEEL }]);

    handler.setRowCursor(1);
    handler.setCursor(0);
    handler.processInput(Button.ACTION);
    await selectPartySlot(0);
    await vi.waitFor(() => expect(scene.ui.mode).toBe(UiMode.OPTION_SELECT));
    scene.ui.getHandler().processInput(Button.CANCEL);

    await vi.waitFor(() => expect(scene.ui.mode).toBe(UiMode.MODIFIER_SELECT));
    await vi.waitFor(() => expect(handler["awaitingActionInput"]).toBe(true));
    expect(bulbasaur.getTypes()).toEqual([PokemonType.GRASS, PokemonType.POISON]);
  });

  it("should teach a move piece to a Pokemon that couldn't learn it otherwise", async () => {
    await game.classicMode.startBattle(SpeciesId.MAGIKARP);
    const magikarp = game.field.getPlayerPokemon();
    const handler = await startGraftSelect([{ kind: GraftKind.MOVE, value: MoveId.FLAMETHROWER }]);

    handler.setRowCursor(1);
    handler.setCursor(0);
    handler.processInput(Button.ACTION);
    await selectPartySlot(0);
    await game.phaseInterceptor.to("LearnMovePhase");
    await game.phaseInterceptor.to("SelectModifierPhase", false);

    expect(magikarp.getMoveset().map(m => m.moveId)).toContain(MoveId.FLAMETHROWER);
    expect(magikarp.usedTMs).toContain(MoveId.FLAMETHROWER);
    // The move is remembered as a graft, and listed by name for its owner
    expect(magikarp.customPokemonData.graftMoves).toEqual([MoveId.FLAMETHROWER]);
    expect(hasGrafts(magikarp)).toBe(true);
    expect(getGraftSummary(magikarp)).toBe("Flamethrower");
  });

  it("should offer every piece of a spliced Pokemon and graft one of them", async () => {
    await game.classicMode.startBattle(SpeciesId.BULBASAUR, SpeciesId.CHARMANDER, SpeciesId.SQUIRTLE);
    const [bulbasaur, charmander] = scene.getPlayerParty();
    const charmanderSpeed = charmander.calculateBaseStats()[Stat.SPD];

    scene.phaseManager.unshiftPhase(
      new SelectModifierPhase(0, undefined, {
        guaranteedModifierTypeFuncs: [modifierTypes.GRAFT_SPLICER],
        rerollMultiplier: -1,
      }),
    );
    game.move.select(MoveId.TACKLE);
    await game.phaseInterceptor.to("SelectModifierPhase");
    let handler = getSelectHandler();
    await vi.waitFor(() => expect(handler["awaitingActionInput"]).toBe(true));

    // Take the Graft Splicer and break Charmander down, after confirming
    handler.setRowCursor(1);
    handler.setCursor(0);
    handler.processInput(Button.ACTION);
    await selectPartySlot(1);
    await vi.waitFor(() => expect(scene.ui.mode).toBe(UiMode.CONFIRM));
    expect(scene.getPlayerParty()).toHaveLength(3);
    scene.ui.getHandler().processInput(Button.ACTION);
    await game.phaseInterceptor.to("SelectModifierPhase");

    expect(scene.getPlayerParty().map(p => p.species.speciesId)).toEqual([SpeciesId.BULBASAUR, SpeciesId.SQUIRTLE]);
    handler = getSelectHandler();
    await vi.waitFor(() => expect(handler["awaitingActionInput"]).toBe(true));
    expect(handler.options).toHaveLength(0);
    const pieceOptions = handler.shopOptionsRows.flat();
    // 2 moves, an ability, a type, a nature and 6 base stats
    expect(pieceOptions).toHaveLength(11);

    // Graft its Speed onto Bulbasaur, which ends the selection
    const speedOption = pieceOptions.find(o => {
      const type = o.modifierTypeOption.type;
      return isGraftPieceModifierType(type) && type.piece.kind === GraftKind.STAT && type.piece.stat === Stat.SPD;
    })!;
    const row = handler.shopOptionsRows.findIndex(r => r.includes(speedOption));
    // The first shop row is the highest row cursor
    handler.setRowCursor(handler.shopOptionsRows.length + 1 - row);
    handler.setCursor(handler.shopOptionsRows[row].indexOf(speedOption));
    handler.processInput(Button.ACTION);
    await selectPartySlot(0);
    await game.phaseInterceptor.to("SelectModifierPhase", false);

    expect(bulbasaur.calculateBaseStats()[Stat.SPD]).toBe(charmanderSpeed);
    expect(scene.phaseManager.hasPhaseOfType("SelectModifierPhase")).toBe(false);
  });
});
