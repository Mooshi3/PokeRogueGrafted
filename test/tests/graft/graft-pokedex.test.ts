import { speciesDataRegistry } from "#app/global-species-data-registry";
import { DexAttr } from "#enums/dex-attr";
import { SpeciesId } from "#enums/species-id";
import { UiMode } from "#enums/ui-mode";
import { GameManager } from "#test/framework/game-manager";
import { PokedexPageUiHandler } from "#ui/pokedex-page-ui-handler";
import Phaser from "phaser";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("Grafts - Pokedex", () => {
  let phaserGame: Phaser.Game;
  let game: GameManager;

  beforeAll(() => {
    phaserGame = new Phaser.Game({
      type: Phaser.HEADLESS,
    });
  });

  beforeEach(() => {
    game = new GameManager(phaserGame);
  });

  // A harvest isn't a catch, so most species stay uncaught
  it.each([
    { name: "Gigantamax Snorlax", speciesId: SpeciesId.SNORLAX, formIndex: 1 },
    { name: "Mega Charizard Y", speciesId: SpeciesId.CHARIZARD, formIndex: 2 },
  ])("should show the sprite of an uncaught $name", async ({ speciesId, formIndex }) => {
    await game.runToTitle();
    const species = speciesDataRegistry.getSpecies(speciesId);
    const dexEntry = game.scene.gameData.dexData[speciesId];
    dexEntry.seenAttr = DexAttr.NON_SHINY | DexAttr.MALE | DexAttr.DEFAULT_VARIANT | DexAttr.DEFAULT_FORM;
    dexEntry.caughtAttr = 0n;
    const loadAssets = vi.spyOn(species, "loadAssets");

    await game.scene.ui.setOverlayMode(UiMode.POKEDEX_PAGE, species, { formIndex });

    const handler = game.scene.ui.getHandler() as PokedexPageUiHandler;
    expect(handler).toBeInstanceOf(PokedexPageUiHandler);
    expect(handler["isCaught"]()).toBeFalsy();
    expect(handler["formIndex"]).toBe(formIndex);
    // The sprite that gets loaded is the form's, not the default form's
    expect(loadAssets).toHaveBeenCalled();
    expect(loadAssets.mock.lastCall?.[1]).toBe(formIndex);
  });
});
