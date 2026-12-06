# PokéRogue Grafted — design notes

A fork of PokéRogue that adds grafting. Decisions are listed here for Mooshi to review; anything marked
**(open)** is a guess that's easy to change.

## Pieces

A Pokémon breaks down into pieces: each move, its ability, each type, its nature, each of its 6 base stats.
Pieces are never stored. They're offered on the reward screen and whatever isn't grafted is gone.

| Piece | Effect | Icon | Rarity shown |
|---|---|---|---|
| Move | Teaches the move to any Pokémon. Relearnable with a Memory Mushroom, like a TM move. | TM of its type | Its TM rarity |
| Ability | Replaces the ability. | Ability Capsule | Rogue |
| Type | Replaces one of the two types, or becomes the second type. Asks which. | Tera Shard of its type | Great |
| Nature | Changes the nature, like a Mint. | Mint | Ultra |
| Stat | Sets that base stat to the donor's value. Vitamins still stack on top. | Vitamin | By value: 60 Great, 90 Ultra, 120 Rogue, 150 Master |

- Abilities that can't be copied by Trace/Role Play (Disguise, Zen Mode...) aren't offered as pieces, and
  abilities that can't be replaced (Multitype...) can't be grafted over. That's PokéRogue's own flag for
  "only works on its own species".
- Grafted ability, types and stats win over a fusion's.
- A grafted Wonder Guard gives 1 HP. That rule was already in PokéRogue.
- No stat budget, no gates.

## Graft Ball

- A sixth ball in the ball menu. Catch rate 1.5x (same as a Great Ball). **(open)**
- A successful throw harvests the Pokémon instead of catching it: 3 random pieces are offered, pick 1.
  At most 2 of the 3 are stats. **(open)**
- A harvest doesn't count as a catch (no Pokédex entry, no starter unlock).
- A run starts with 3. "3x Graft Ball" is a Great-tier reward, same weight as Great Balls. **(open)**
- Bosses follow the normal ball rule (break their shields first).

## Graft Splicer

- Ultra-tier reward, only offered with 2+ Pokémon in the party. **(open: weight 9, a bit under Ultra Balls)**
- Breaks down one of your Pokémon. All its pieces go on the screen and any number can be grafted onto
  the rest of the party. The Pokémon and its held items are lost.

## Not carried over from Grafted Emerald

Graft Bag, Patch/Splice Balls, the Ungrafter, stat budget and badge gates, the settings screen.

## How it's built

- Grafts are saved on the Pokémon in PokéRogue's `customPokemonData`, next to what Mystery Encounters
  already store there, so they survive saves, catching and evolution.
- The piece screen is the normal reward screen. A harvest fills the reward row; a splice fills the shop rows.
- Text is English only and bundled in the code (`src/data/graft-locale.ts`), because the game's text lives
  in a separate repository this fork doesn't change.
- The Graft Ball and Graft Splicer sprites are green recolors of the Poké Ball and DNA Splicers, made when
  the game loads. No new art files.
