import { audioManager } from "#app/global-audio-manager";
import { globalScene } from "#app/global-scene";
import { getPokemonNameWithAffix } from "#app/messages";
import { activeOverrides } from "#app/overrides";
import type { GraftPiece } from "#data/graft";
import { getGraftTypeSlots } from "#data/graft";
import { GraftKind } from "#enums/graft-kind";
import { ModifierPoolType } from "#enums/modifier-pool-type";
import type { ModifierTier } from "#enums/modifier-tier";
import { PartyUiMode } from "#enums/party-ui-mode";
import { UiMode } from "#enums/ui-mode";
import type { ConsumablePokemonModifier, Modifier } from "#modifiers/modifier";
import {
  ExtraModifierModifier,
  HealShopCostModifier,
  PokemonHeldItemModifier,
  TempExtraModifierModifier,
} from "#modifiers/modifier";
import type { CustomModifierSettings, GraftSelectSettings, ModifierType } from "#modifiers/modifier-type";
import {
  EvolutionItemModifierType,
  FormChangeItemModifierType,
  FusePokemonModifierType,
  GraftMoveModifierType,
  GraftPieceModifierType,
  GraftSplicerModifierType,
  getGraftPieceModifierType,
  getPlayerModifierTypeOptions,
  getPlayerShopModifierTypeOptionsForWave,
  isGraftPieceModifierType,
  ModifierTypeOption,
  PokemonModifierType,
  PokemonMoveModifierType,
  PokemonPpRestoreModifierType,
  PokemonPpUpModifierType,
  RememberMoveModifierType,
  regenerateModifierPoolThresholds,
  TmModifierType,
} from "#modifiers/modifier-type";
import { BattlePhase } from "#phases/battle-phase";
import type { ConfirmModeConfig, OptionSelectItem } from "#types/ui-types";
import type { ModifierSelectUiHandler } from "#ui/modifier-select-ui-handler";
import { SHOP_OPTIONS_ROW_LIMIT } from "#ui/modifier-select-ui-handler";
import { PartyOption, PartyUiHandler } from "#ui/party-ui-handler";
import { NumberHolder } from "#utils/common";
import { getPokemonTypeLocaleKey } from "#utils/i18n";
import i18next from "i18next";

export type ModifierSelectCallback = (rowCursor: number, cursor: number) => boolean;

export class SelectModifierPhase extends BattlePhase {
  public readonly phaseName = "SelectModifierPhase";
  private readonly rerollCount: number;
  private readonly modifierTiers?: ModifierTier[] | undefined;
  private readonly customModifierSettings?: CustomModifierSettings | undefined;
  private readonly isCopy: boolean;

  private typeOptions: ModifierTypeOption[];

  /** GRAFTED: The pieces still on offer, when this screen is a choice of graft pieces */
  private graftPieces: GraftPiece[] = [];
  /** GRAFTED: The pieces shown in the shop rows after a splice */
  private graftShopOptions: ModifierTypeOption[] = [];

  constructor(
    rerollCount = 0,
    modifierTiers?: ModifierTier[],
    customModifierSettings?: CustomModifierSettings,
    isCopy = false,
  ) {
    super();

    this.rerollCount = rerollCount;
    this.modifierTiers = modifierTiers;
    this.customModifierSettings = customModifierSettings;
    this.isCopy = isCopy;
  }

  start() {
    super.start();

    if (!this.isPlayer()) {
      return false;
    }

    if (this.graft && !this.initGraftPieces(this.graft)) {
      globalScene.ui.clearText();
      globalScene.ui.setMode(UiMode.MESSAGE);
      super.end();
      return;
    }

    if (!this.rerollCount && !this.isCopy) {
      this.updateSeed();
    } else if (this.rerollCount) {
      globalScene.reroll = false;
    }

    const party = globalScene.getPlayerParty();
    if (!this.isCopy) {
      regenerateModifierPoolThresholds(party, this.getPoolType(), this.rerollCount);
    }
    const modifierCount = this.getModifierCount();

    this.typeOptions = this.getModifierTypeOptions(modifierCount);

    const modifierSelectCallback = (rowCursor: number, cursor: number) => {
      if (rowCursor < 0 || cursor < 0) {
        const skipRewardConfirmOptions: ConfirmModeConfig = {
          yesHandler: () => {
            globalScene.ui.revertMode();
            globalScene.ui.setMode(UiMode.MESSAGE);
            super.end();
          },
          noHandler: () => this.resetModifierSelect(modifierSelectCallback),
        };
        globalScene.ui.showText(
          i18next.t("battle:skipItemQuestion"), //
          { callback: () => globalScene.ui.setOverlayMode(UiMode.CONFIRM, skipRewardConfirmOptions) },
        );
        return false;
      }

      switch (rowCursor) {
        // Execute one of the options from the bottom row
        case 0:
          switch (cursor) {
            case 0:
              return this.rerollModifiers();
            case 1:
              return this.openModifierTransferScreen(modifierSelectCallback);
            // Check the party, pass a callback to restore the modifier select screen.
            case 2:
              globalScene.ui.setModeWithoutClear(UiMode.PARTY, PartyUiMode.CHECK, -1, () => {
                this.resetModifierSelect(modifierSelectCallback);
              });
              return true;
            case 3:
              return this.toggleRerollLock();
            default:
              return false;
          }
        // Pick an option from the rewards
        case 1:
          return this.selectRewardModifierOption(cursor, modifierSelectCallback);
        // Pick an option from the shop
        default: {
          return this.selectShopModifierOption(rowCursor, cursor, modifierSelectCallback);
        }
      }
    };

    this.resetModifierSelect(modifierSelectCallback);
  }

  // Pick a modifier from among the rewards and apply it
  private selectRewardModifierOption(cursor: number, modifierSelectCallback: ModifierSelectCallback): boolean {
    if (this.typeOptions.length === 0) {
      globalScene.ui.clearText();
      globalScene.ui.setMode(UiMode.MESSAGE);
      super.end();
      return true;
    }
    const modifierType = this.typeOptions[cursor].type;
    return this.applyChosenModifier(modifierType, -1, modifierSelectCallback);
  }

  // Pick a modifier from the shop and apply it
  private selectShopModifierOption(
    rowCursor: number,
    cursor: number,
    modifierSelectCallback: ModifierSelectCallback,
  ): boolean {
    const shopOptions = this.getShopOptions(globalScene.getWaveMoneyAmount(1));
    const shopOption =
      shopOptions[
        rowCursor > 2 || shopOptions.length <= SHOP_OPTIONS_ROW_LIMIT ? cursor : cursor + SHOP_OPTIONS_ROW_LIMIT
      ];
    const modifierType = shopOption.type;
    // Apply Black Sludge to healing item cost
    const healingItemCost = new NumberHolder(shopOption.cost);
    globalScene.applyModifier(HealShopCostModifier, true, healingItemCost);
    const cost = healingItemCost.value;

    if (globalScene.money < cost && !activeOverrides.WAIVE_ROLL_FEE_OVERRIDE) {
      globalScene.ui.playError();
      return false;
    }

    return this.applyChosenModifier(modifierType, cost, modifierSelectCallback);
  }

  // Apply a chosen modifier: do an effect or open the party menu
  private applyChosenModifier(
    modifierType: ModifierType,
    cost: number,
    modifierSelectCallback: ModifierSelectCallback,
  ): boolean {
    if (modifierType instanceof PokemonModifierType) {
      if (modifierType instanceof FusePokemonModifierType) {
        this.openFusionMenu(modifierType, cost, modifierSelectCallback);
      } else if (modifierType instanceof GraftPieceModifierType && modifierType.piece.kind === GraftKind.TYPE) {
        this.openGraftTypeMenu(modifierType, cost, modifierSelectCallback);
      } else if (modifierType instanceof GraftSplicerModifierType) {
        this.openGraftSplicerMenu(modifierType, cost, modifierSelectCallback);
      } else {
        this.openModifierMenu(modifierType, cost, modifierSelectCallback);
      }
    } else {
      this.applyModifier(modifierType.newModifier()!, cost);
    }
    return cost === -1;
  }

  // Reroll rewards
  private rerollModifiers() {
    const rerollCost = this.getRerollCost(globalScene.lockModifierTiers);
    if (rerollCost < 0 || globalScene.money < rerollCost) {
      globalScene.ui.playError();
      return false;
    }
    globalScene.reroll = true;
    globalScene.phaseManager.unshiftNew(
      "SelectModifierPhase",
      this.rerollCount + 1,
      this.typeOptions.map(o => o.type?.tier).filter(t => t !== undefined) as ModifierTier[],
    );
    globalScene.ui.clearText();
    globalScene.ui.setMode(UiMode.MESSAGE).then(() => super.end());
    if (!activeOverrides.WAIVE_ROLL_FEE_OVERRIDE) {
      globalScene.money -= rerollCost;
      globalScene.updateMoneyText();
      globalScene.animateMoneyChanged(false);
    }
    audioManager.playSound("se/buy");
    return true;
  }

  // Transfer modifiers among party pokemon
  private openModifierTransferScreen(modifierSelectCallback: ModifierSelectCallback) {
    const party = globalScene.getPlayerParty();
    globalScene.ui.setModeWithoutClear(
      UiMode.PARTY,
      PartyUiMode.MODIFIER_TRANSFER,
      -1,
      (fromSlotIndex: number, itemIndex: number, itemQuantity: number, toSlotIndex: number) => {
        if (
          toSlotIndex !== undefined
          && fromSlotIndex < 6
          && toSlotIndex < 6
          && fromSlotIndex !== toSlotIndex
          && itemIndex > -1
        ) {
          const itemModifiers = globalScene.findModifiers(
            m => m instanceof PokemonHeldItemModifier && m.isTransferable && m.pokemonId === party[fromSlotIndex].id,
          ) as PokemonHeldItemModifier[];
          const itemModifier = itemModifiers[itemIndex];
          globalScene.tryTransferHeldItemModifier(
            itemModifier,
            party[toSlotIndex],
            true,
            itemQuantity,
            undefined,
            undefined,
            false,
          );
        } else {
          this.resetModifierSelect(modifierSelectCallback);
        }
      },
      PartyUiHandler.FilterItemMaxStacks,
    );
    return true;
  }

  // Toggle reroll lock
  private toggleRerollLock() {
    const rerollCost = this.getRerollCost(globalScene.lockModifierTiers);
    if (rerollCost < 0) {
      // Reroll lock button is also disabled when reroll is disabled
      globalScene.ui.playError();
      return false;
    }
    globalScene.lockModifierTiers = !globalScene.lockModifierTiers;
    const uiHandler = globalScene.ui.getHandler() as ModifierSelectUiHandler;
    uiHandler.setRerollCost(this.getRerollCost(globalScene.lockModifierTiers));
    uiHandler.updateLockRaritiesText();
    uiHandler.updateRerollCostText();
    return false;
  }

  /**
   * Apply the effects of the chosen modifier
   * @param modifier - The modifier to apply
   * @param cost - The cost of the modifier if it was purchased, or -1 if selected as the modifier reward
   * @param playSound - Whether the 'obtain modifier' sound should be played when adding the modifier.
   */
  private applyModifier(modifier: Modifier, cost = -1, playSound = false): void {
    if (this.graft && isGraftPieceModifierType(modifier.type)) {
      this.applyGraftPiece(modifier, modifier.type.piece);
      return;
    }

    const result = globalScene.addModifier(modifier, false, playSound, undefined, undefined, cost);
    // Queue a copy of this phase when applying a TM or Memory Mushroom.
    // If the player selects either of these, then escapes out of consuming them,
    // they are returned to a shop in the same state.
    if (modifier.type instanceof RememberMoveModifierType || modifier.type instanceof TmModifierType) {
      globalScene.phaseManager.unshiftPhase(this.copy());
    }

    if (cost !== -1 && !(modifier.type instanceof RememberMoveModifierType)) {
      if (result) {
        if (!activeOverrides.WAIVE_ROLL_FEE_OVERRIDE) {
          globalScene.money -= cost;
          globalScene.updateMoneyText();
          globalScene.animateMoneyChanged(false);
        }
        audioManager.playSound("se/buy");
        (globalScene.ui.getHandler() as ModifierSelectUiHandler).updateCostText();
      } else {
        globalScene.ui.playError();
      }
    } else {
      globalScene.ui.clearText();
      globalScene.ui.setMode(UiMode.MESSAGE);
      super.end();
    }
  }

  // Opens the party menu specifically for fusions
  private openFusionMenu(
    modifierType: PokemonModifierType,
    cost: number,
    modifierSelectCallback: ModifierSelectCallback,
  ): void {
    const party = globalScene.getPlayerParty();
    globalScene.ui.setModeWithoutClear(
      UiMode.PARTY,
      PartyUiMode.SPLICE,
      -1,
      (fromSlotIndex: number, spliceSlotIndex: number) => {
        if (
          spliceSlotIndex !== undefined
          && fromSlotIndex < 6
          && spliceSlotIndex < 6
          && fromSlotIndex !== spliceSlotIndex
        ) {
          globalScene.ui.setMode(UiMode.MODIFIER_SELECT, this.isPlayer()).then(() => {
            const modifier = modifierType.newModifier(party[fromSlotIndex], party[spliceSlotIndex])!; //TODO: is the bang correct?
            this.applyModifier(modifier, cost, true);
          });
        } else {
          this.resetModifierSelect(modifierSelectCallback);
        }
      },
      modifierType.selectFilter,
    );
  }

  // #region Grafts

  /** GRAFTED: The settings that turn this screen into a choice of graft pieces, if any */
  private get graft(): GraftSelectSettings | undefined {
    return this.customModifierSettings?.graft;
  }

  /** GRAFTED: Whether this screen is a choice of graft pieces rather than of items. */
  public isGraftSelect(): boolean {
    return !!this.graft;
  }

  /**
   * GRAFTED: Go back to the selection screen after a prompt shown over it was declined,
   * and put the highlighted option's description back in the message box.
   */
  private returnToModifierSelect(modifierSelectCallback: ModifierSelectCallback): void {
    this.resetModifierSelect(modifierSelectCallback);
    const handler = globalScene.ui.handlers[UiMode.MODIFIER_SELECT] as ModifierSelectUiHandler;
    handler.setCursor(handler.getCursor());
  }

  /**
   * GRAFTED: Opens the party menu for the Graft Splicer, then asks for confirmation,
   * since the chosen Pokemon is lost.
   */
  private openGraftSplicerMenu(
    modifierType: GraftSplicerModifierType,
    cost: number,
    modifierSelectCallback: ModifierSelectCallback,
  ): void {
    const party = globalScene.getPlayerParty();
    globalScene.ui.setModeWithoutClear(
      UiMode.PARTY,
      PartyUiMode.MODIFIER,
      -1,
      (slotIndex: number, _option: PartyOption) => {
        if (slotIndex >= 6) {
          this.resetModifierSelect(modifierSelectCallback);
          return;
        }

        const pokemon = party[slotIndex];
        const confirmOptions: ConfirmModeConfig = {
          yesHandler: () => {
            globalScene.ui.revertMode();
            this.applyModifier(modifierType.newModifier(pokemon)!, cost, true);
          },
          noHandler: () => this.returnToModifierSelect(modifierSelectCallback),
        };
        globalScene.ui.setMode(UiMode.MODIFIER_SELECT, this.isPlayer()).then(() => {
          globalScene.ui.showText(
            i18next.t("graft:spliceConfirm", { pokemonName: getPokemonNameWithAffix(pokemon, false) }),
            { callback: () => globalScene.ui.setOverlayMode(UiMode.CONFIRM, confirmOptions) },
          );
        });
      },
      modifierType.selectFilter,
    );
  }

  /**
   * GRAFTED: Work out which pieces are still on offer.
   * @param graft - The graft settings of this phase
   * @returns Whether there is anything left to choose
   */
  private initGraftPieces(graft: GraftSelectSettings): boolean {
    this.graftPieces = graft.pieces.slice();

    // A move piece was handed to the `LearnMovePhase`: it is only used up if the Pokemon did learn the move
    const pending = graft.pendingMove;
    if (pending) {
      const pokemon = globalScene.getPlayerParty().find(p => p.id === pending.pokemonId);
      if (pokemon?.getMoveset(true).some(m => m.moveId === pending.piece.value)) {
        this.graftPieces = [];
      }
    }

    this.graftShopOptions = graft.splice
      ? this.graftPieces.map(piece => new ModifierTypeOption(getGraftPieceModifierType(piece), 0, 0))
      : [];

    return this.graftPieces.length > 0;
  }

  /**
   * GRAFTED: Graft the chosen piece and end the selection.
   * @param modifier - The modifier that grafts the piece
   * @param piece - The piece being grafted
   */
  private applyGraftPiece(modifier: Modifier, piece: GraftPiece): void {
    const graft = this.graft!;
    globalScene.addModifier(modifier, false, true);

    // A move is only grafted once the `LearnMovePhase` (queued by the modifier) is over,
    // so the same pieces are queued again and the next selection checks how it went.
    if (piece.kind === GraftKind.MOVE) {
      globalScene.phaseManager.unshiftNew(
        "SelectModifierPhase",
        0,
        undefined,
        {
          graft: {
            pieces: this.graftPieces,
            splice: graft.splice,
            pendingMove: { pokemonId: (modifier as ConsumablePokemonModifier).pokemonId, piece },
          },
          rerollMultiplier: -1,
        },
        true,
      );
    }

    globalScene.ui.clearText();
    globalScene.ui.setMode(UiMode.MESSAGE);
    super.end();
  }

  /**
   * GRAFTED: Opens the party menu for a type piece, then asks which of the Pokemon's types it replaces.
   */
  private openGraftTypeMenu(
    modifierType: GraftPieceModifierType,
    cost: number,
    modifierSelectCallback: ModifierSelectCallback,
  ): void {
    const party = globalScene.getPlayerParty();
    const pieceType = modifierType.piece.value;

    globalScene.ui.setModeWithoutClear(
      UiMode.PARTY,
      PartyUiMode.MODIFIER,
      -1,
      (slotIndex: number, _option: PartyOption) => {
        if (slotIndex >= 6) {
          this.resetModifierSelect(modifierSelectCallback);
          return;
        }

        const pokemon = party[slotIndex];
        const typeSlots = getGraftTypeSlots(pokemon);
        const options: OptionSelectItem[] = [];
        typeSlots.forEach((slotType, typeSlot) => {
          // Putting a type where the Pokemon already has it changes nothing
          if (slotType === pieceType) {
            return;
          }
          options.push({
            label: slotType === null ? i18next.t("graft:typeSlotAdd") : i18next.t(getPokemonTypeLocaleKey(slotType)),
            handler: () => {
              globalScene.ui.revertMode();
              this.applyModifier(modifierType.newModifier(pokemon, typeSlot)!, cost, true);
              return true;
            },
          });
        });
        options.push({
          label: i18next.t("menu:cancel"),
          handler: () => {
            this.returnToModifierSelect(modifierSelectCallback);
            return true;
          },
        });

        globalScene.ui.setMode(UiMode.MODIFIER_SELECT, this.isPlayer()).then(() => {
          globalScene.ui.showText(
            i18next.t("graft:typeSlotQuestion", { typeName: i18next.t(getPokemonTypeLocaleKey(pieceType)) }),
            { callback: () => globalScene.ui.setOverlayMode(UiMode.OPTION_SELECT, { options }) },
          );
        });
      },
      modifierType.selectFilter,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      modifierType.piece,
    );
  }

  /**
   * Get the options shown in the shop rows of the selection screen.
   * @param baseCost - The base cost of the wave's shop items
   * @returns The shop options; GRAFTED: after a splice, the spliced Pokemon's pieces
   */
  public getShopOptions(baseCost: number): ModifierTypeOption[] {
    if (this.graft) {
      return this.graftShopOptions;
    }
    return getPlayerShopModifierTypeOptionsForWave(globalScene.currentBattle.waveIndex, baseCost);
  }

  /** Whether the selection screen has shop rows. */
  public hasShop(): boolean {
    if (this.graft) {
      return this.graft.splice;
    }
    return globalScene.gameMode.getShopStatus();
  }

  // #endregion Grafts

  // Opens the party menu to apply one of various modifiers
  private openModifierMenu(
    modifierType: PokemonModifierType,
    cost: number,
    modifierSelectCallback: ModifierSelectCallback,
  ): void {
    const party = globalScene.getPlayerParty();
    const pokemonModifierType = modifierType as PokemonModifierType;
    const isMoveModifier = modifierType instanceof PokemonMoveModifierType;
    const isTmModifier = modifierType instanceof TmModifierType;
    const isRememberMoveModifier = modifierType instanceof RememberMoveModifierType;
    const isEvolutionItemModifier = modifierType instanceof EvolutionItemModifierType;
    const isFormChangeItemModifier = modifierType instanceof FormChangeItemModifierType;
    const isPpRestoreModifier =
      modifierType instanceof PokemonPpRestoreModifierType || modifierType instanceof PokemonPpUpModifierType;
    const partyUiMode = isMoveModifier
      ? PartyUiMode.MOVE_MODIFIER
      : isTmModifier
        ? PartyUiMode.TM_MODIFIER
        : isRememberMoveModifier
          ? PartyUiMode.REMEMBER_MOVE_MODIFIER
          : isEvolutionItemModifier
            ? PartyUiMode.EVOLUTION_ITEM_MODIFIER
            : isFormChangeItemModifier
              ? PartyUiMode.FORM_CHANGE_ITEM_MODIFIER
              : PartyUiMode.MODIFIER;
    const tmMoveId = isTmModifier ? (modifierType as TmModifierType).moveId : undefined;
    const modifierItemId = isEvolutionItemModifier
      ? (modifierType as EvolutionItemModifierType).evolutionItem
      : isFormChangeItemModifier
        ? (modifierType as FormChangeItemModifierType).formChangeItem
        : undefined;
    globalScene.ui.setModeWithoutClear(
      UiMode.PARTY,
      partyUiMode,
      -1,
      (slotIndex: number, option: PartyOption) => {
        if (slotIndex < 6) {
          globalScene.ui.setMode(UiMode.MODIFIER_SELECT, this.isPlayer()).then(() => {
            const modifier = isMoveModifier
              ? modifierType.newModifier(party[slotIndex], option - PartyOption.MOVE_1)
              : isRememberMoveModifier
                ? modifierType.newModifier(party[slotIndex], option as number)
                : modifierType.newModifier(party[slotIndex]);
            this.applyModifier(modifier!, cost, true); // TODO: is the bang correct?
          });
        } else {
          this.resetModifierSelect(modifierSelectCallback);
        }
      },
      pokemonModifierType.selectFilter,
      modifierType instanceof PokemonMoveModifierType
        ? (modifierType as PokemonMoveModifierType).moveSelectFilter
        : undefined,
      tmMoveId,
      isPpRestoreModifier,
      modifierItemId,
      modifierType instanceof GraftMoveModifierType,
      isGraftPieceModifierType(modifierType) ? modifierType.piece : undefined,
    );
  }

  // Function that determines how many reward slots are available
  private getModifierCount(): number {
    const modifierCountHolder = new NumberHolder(3);
    globalScene.applyModifiers(ExtraModifierModifier, true, modifierCountHolder);
    globalScene.applyModifiers(TempExtraModifierModifier, true, modifierCountHolder);

    if (this.graft) {
      return this.graft.splice ? 0 : this.graftPieces.length;
    }

    // If custom modifiers are specified, overrides default item count
    if (this.customModifierSettings) {
      const newItemCount =
        (this.customModifierSettings.guaranteedModifierTiers?.length ?? 0)
        + (this.customModifierSettings.guaranteedModifierTypeOptions?.length ?? 0)
        + (this.customModifierSettings.guaranteedModifierTypeFuncs?.length ?? 0);
      if (this.customModifierSettings.fillRemaining) {
        const originalCount = modifierCountHolder.value;
        modifierCountHolder.value = originalCount > newItemCount ? originalCount : newItemCount;
      } else {
        modifierCountHolder.value = newItemCount;
      }
    }

    return modifierCountHolder.value;
  }

  // Function that resets the reward selection screen,
  // e.g. after pressing cancel in the party ui or while learning a move
  private resetModifierSelect(modifierSelectCallback: ModifierSelectCallback) {
    globalScene.ui.setMode(
      UiMode.MODIFIER_SELECT,
      this.isPlayer(),
      this.typeOptions,
      modifierSelectCallback,
      this.getRerollCost(globalScene.lockModifierTiers),
    );
  }

  updateSeed(): void {
    globalScene.resetSeed();
  }

  isPlayer(): boolean {
    return true;
  }

  getRerollCost(lockRarities: boolean): number {
    let baseValue = 0;
    if (activeOverrides.WAIVE_ROLL_FEE_OVERRIDE) {
      return baseValue;
    }
    if (lockRarities) {
      const tierValues = [50, 125, 300, 750, 2000];
      for (const opt of this.typeOptions) {
        baseValue += tierValues[opt.type.tier ?? 0];
      }
    } else {
      baseValue = 250;
    }

    let multiplier = 1;
    if (this.customModifierSettings?.rerollMultiplier != null) {
      if (this.customModifierSettings.rerollMultiplier < 0) {
        // Completely overrides reroll cost to -1 and early exits
        return -1;
      }

      // Otherwise, continue with custom multiplier
      multiplier = this.customModifierSettings.rerollMultiplier;
    }

    const baseMultiplier = Math.min(
      Math.ceil(globalScene.currentBattle.waveIndex / 10) * baseValue * 2 ** this.rerollCount * multiplier,
      Number.MAX_SAFE_INTEGER,
    );

    // Apply Black Sludge to reroll cost
    const modifiedRerollCost = new NumberHolder(baseMultiplier);
    globalScene.applyModifier(HealShopCostModifier, true, modifiedRerollCost);
    return modifiedRerollCost.value;
  }

  getPoolType(): ModifierPoolType {
    return ModifierPoolType.PLAYER;
  }

  getModifierTypeOptions(modifierCount: number): ModifierTypeOption[] {
    if (this.graft) {
      // After a harvest, the pieces themselves are the rewards
      return this.graft.splice
        ? []
        : this.graftPieces.map(piece => new ModifierTypeOption(getGraftPieceModifierType(piece), 0));
    }
    return getPlayerModifierTypeOptions(
      modifierCount,
      globalScene.getPlayerParty(),
      globalScene.lockModifierTiers ? this.modifierTiers : undefined,
      this.customModifierSettings,
    );
  }

  copy(): SelectModifierPhase {
    return globalScene.phaseManager.create(
      "SelectModifierPhase",
      this.rerollCount,
      this.modifierTiers,
      {
        guaranteedModifierTypeOptions: this.typeOptions,
        rerollMultiplier: this.customModifierSettings?.rerollMultiplier,
        allowLuckUpgrades: false,
      },
      true,
    );
  }

  addModifier(modifier: Modifier): boolean {
    return globalScene.addModifier(modifier, false, true);
  }
}
