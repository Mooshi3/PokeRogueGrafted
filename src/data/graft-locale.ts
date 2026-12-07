/**
 * GRAFTED: English text for the graft system.
 *
 * The game's text lives in the `locales` submodule, which this fork doesn't change,
 * so these strings are added to i18next as their own `graft` namespace (see `i18n.ts`).
 * Other languages fall back to English.
 */
export const graftLocaleEn = {
  graftBall: {
    name: "Graft Ball",
    description:
      "Receive {{pokeballName}} ×{{modifierCount}} (Inventory: {{pokeballAmount}}) \nHarvests a piece from a wild Pokémon.",
  },
  graftSplicer: {
    name: "Graft Splicer",
    description: "Breaks down one of your Pokémon for one of its pieces.",
  },
  piece: {
    move: {
      name: "{{moveName}} Graft",
      description: "Teach {{moveName}} to a Pokémon.",
      descriptionWithInfo: "Teach {{moveName}} to a Pokémon\n(Hold C or Shift for more info).",
    },
    ability: {
      name: "{{abilityName}} Graft",
      description: "Changes a Pokémon’s ability to {{abilityName}}.",
    },
    type: {
      name: "{{typeName}} Graft",
      description: "Changes one of a Pokémon’s types to {{typeName}}.",
    },
    nature: {
      name: "{{natureName}} Graft",
      description: "Changes a Pokémon’s nature to {{natureName}}.",
    },
    stat: {
      name: "{{statName}} {{value}} Graft",
      description: "Changes a Pokémon’s base {{statName}} to {{value}}.",
    },
  },
  harvested: "{{pokemonName}} was harvested!",
  spliceConfirm: "Do you really want to break down {{pokemonName}}?",
  spliced: "{{pokemonName}} was broken down!",
  typeSlotQuestion: "Replace which type?",
  typeSlotAdd: "Add as second type",
  grafts: "Grafts",
  // A grafted type in the list of a Pokemon's grafts. "Psychic" alone could also be the move
  summaryType: "{{typeName}} type",
  showEnemyGrafts: "Show Enemy Grafts",
  // Drawn in the summary titles' pixel font: capitals among ABELOST, digits and spaces only
  baseStats: "BASE",
  baseStatTotal: "TOTAL {{total}}",
} as const;
