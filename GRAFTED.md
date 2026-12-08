# PokéRogue Grafted — design notes

A fork of PokéRogue that adds grafting. Decisions are listed here for Mooshi to review; anything marked
**(open)** is a guess that's easy to change.

## Playing it

Needs [Node.js](https://nodejs.org) 24.9 or newer and Git. In a terminal:

```
git clone -b grafted --recurse-submodules --shallow-submodules https://github.com/Mooshi3/PokeRogueGrafted
cd PokeRogueGrafted
npm install -g pnpm@10.34.5
pnpm install --frozen-lockfile
node desktop/build.mjs
```

That makes `desktop/PokeRogueGrafted/PokeRogueGrafted.exe` (on Linux the same file without `.exe`). Double-click
it to play: no server, no browser, no account. F11 is fullscreen.

- That `desktop/PokeRogueGrafted` folder holds the whole game, so it can be moved anywhere or given a shortcut.
- The cloned folder itself is different: on Windows, moving it breaks the installed packages. `update.bat`
  repairs that (by hand: delete `node_modules` and run `pnpm install --frozen-lockfile` again).
- Saves are kept in `%APPDATA%\PokeRogueGrafted` (Linux: `~/.config/PokeRogueGrafted`), not in that folder, so
  rebuilding or moving it keeps them.
- To update: close the game and double-click `update.bat` in the cloned folder. It pulls the latest version,
  reinstalls the packages if they broke, and rebuilds the app. (By hand: `git pull`, then
  `node desktop/build.mjs`.)
- The app starts in English whatever the system's languages are (the graft text only exists in English).
  Another language can be picked in the game's settings.
- Everything takes about 5 GB of disk (the game's art and music, twice: the source and the built app).

The packages are the ones upstream PokéRogue pins; this fork adds none. `--frozen-lockfile` installs exactly
those versions and nothing newer. The app window is the official Electron runtime, downloaded by the build
script and checked against a fixed SHA-256.

To play in a browser instead, run `pnpm start:dev` and open http://localhost:8000. Browser saves and app saves
are separate.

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

**Comparing before grafting.** Once a piece is picked, each Pokémon on the party screen shows what the piece
would replace: its ability, types or nature, or for a stat piece its base stat next to the piece's
(`65 → 120`). The summary's Stats page has a third view after stats and IVs, **base stats** (grafted ones in
green, with the total); opened from that party screen with a stat piece, it starts on that view with the
piece next to the stat it would replace.

**Seeing grafts.** A grafted Pokémon has a green icon next to its name in battle; hovering it lists the grafts
(ability, types, nature, base stats, moves). A grafted type reads "Psychic type", since "Psychic" alone is
also a move. An enemy's grafted move reads `???` until it has used it, like
the moves in PokéRogue's own enemy move list. On the summary screen a grafted ability and grafted moves are
green. A grafted move stops counting once the Pokémon forgets it.

With **Show Enemy Grafts** on (Settings, Display tab; on by default), an enemy's list also appears by itself
for a couple of seconds when it enters battle. It sits under the enemy info box (under the lower one in a
double battle, one enemy at a time, titled with the Pokémon's name), wraps into columns rather than reach the
message box, and steps aside while an ability bar or the arena flyout is on screen.

## Graft Ball

- A sixth ball in the ball menu. Catch rate 1.5x (same as a Great Ball). **(open)**
- A successful throw harvests the Pokémon instead of catching it: 3 random pieces are offered, pick 1.
  At most 2 of the 3 are stats. **(open)**
- A harvest doesn't count as a catch (no Pokédex entry, no starter unlock).
- So most of the Pokédex stays uncaught. For a seen but uncaught species, its page shows the sprite and types
  of the form it's on (a Mega, a Gigantamax); upstream showed that form's stats with the default form's sprite.
- A run starts with none. "5x Graft Ball" is a Great-tier reward with the same weight as Great Balls:
  measured at wave 25, it's on about 1 reward screen in 12. **(open)**
- The rival hands over 5 after each of the first two fights (waves 8 and 25, with the EXP Shares). Without
  that, about 1 run in 5 saw no Graft Ball in its first 20 waves. Daily Runs have no rival, so they don't get these.
- Bosses follow the normal ball rule (break their shields first).

## Graft Splicer

- Ultra-tier reward, only offered with 2+ Pokémon in the party. Measured at wave 25, it's on about 1 reward
  screen in 60, so around 3 a run. **(open)**
- Breaks down one of your Pokémon. All its pieces go on the screen and one can be grafted onto the rest
  of the party. The Pokémon and its held items are lost.

## Enemy grafts

- Rolled when a wave's enemies are generated, the same way PokéRogue rolls enemy held items: one chance
  per 10 waves, each succeeding 1 in 18 (1 in 6 for bosses; 1 in 12 / 1 in 4 in Endless).
- Guaranteed minimum: bosses and boss trainers (Gym Leaders, Elite Four, rivals...) get half their chances,
  other trainers' Pokémon a quarter, capped at 6 per Pokémon. So a wave-150 trainer Pokémon has at least 3
  grafts and a boss the full 6.
- Played by Mooshi in Classic to level 130 (2026-12) with a 790-total Cinccino (four stat grafts): the
  difficulty felt about the same as regular PokéRogue, so these numbers stay.
- Each graft comes from a random Pokémon of the current biome and is never a downgrade. Late in a run the
  donor comes from any biome instead (a random biome, then a Pokémon of it as that biome would roll one):
  in Classic from wave 180 (the End left out, it only holds the final boss), in Endless after the first
  Eternatus (wave 250). Without it, an Elite Four fought in the Power Plant came out about 70% Electric.
  - Stat (5 in 11): only a base stat higher than the one it has.
  - Move (3 in 11): only an attack that does more for it than its weakest attack, which it replaces. Rated the
    way PokéRogue rates moves for enemy movesets (expected power per turn), times STAB and the base stat it
    attacks with. No self-KO moves.
  - Type (2 in 11, one at most): replaces the type it attacks with least, or becomes the second type of a
    single-type Pokémon. Never replaces the specialty type of a type specialist's Pokémon.
  - Ability (1 in 11, one at most): abilities can't be ranked, so the rule is conservative. Only abilities
    PokéRogue itself uses as passives (its own list of abilities worth having), minus a short list of weak
    ones (Truant, Defeatist, Rivalry, Pickup, Honey Gather, Frisk, Plus/Minus...). A boss or a boss trainer's
    Pokémon only takes one in place of a weak ability of its own, so Ivy's Mega Rayquaza keeps Delta Stream.
    **(open: the weak list)**
- **Gym Leaders and the Elite Four** field one Pokémon from outside their specialty with the specialty type
  grafted on, plus an attack of that type (a TM move allowed at its level) if it has none. It takes the slot
  that has no set Pokémon (the Elite Four's sixth, a late Gym Leader's first); early Gym Leaders only have
  set Pokémon, so it replaces their first one, never the ace. Brock at wave 20 leads with something like a
  Rock-grafted Hitmontop, then Onix. **(open)**
- The final boss (Classic and Daily) is never grafted. Mystery Encounter battles aren't either.
- A grafted Pokémon shows a green splice icon next to its name in battle; hovering it lists the grafts.
  Its extra type shows on its type icons as usual. Catching it keeps its grafts, and harvesting it offers them.
- A catch unlocks the Pokémon's own ability for the starter, never a grafted one (a graft is never the ability
  it already had), and the catch panel names its own ability.

## Type recolor

A Pokémon with a type graft has its sprite recolored (battle, summary, evolution and form-change screens;
not party icons, and not fusions, which keep PokéRogue's fusion colors).

- Colors are grouped into up to three families (plus grays and big whites), and each of the species' types is
  matched to the family that looks most like it. Only the grafted type's part is repainted, in Emerald's type
  colors (not PokéRogue's badge colors), keeping each color's brightness.
- **A kept type is never repainted.** Magikarp stays red when it gets a second type.
- **A type with no colors of its own** (the second type of a single-type Pokémon) goes on a smaller part that
  has its own color, if that part covers about 2% of the sprite and the change shows: Gyarados's belly,
  Machop's crest and feet, Meowth's tail tip. Otherwise it takes the body's shading (Pikachu, Charmander,
  Psyduck, Mightyena).
- **Shinies:** wherever the graft changes nothing, a shiny keeps its own colors. Where it does, the new color
  goes through the same change that shiny made to the colors it replaces: its hue turns as far, and it gets
  as much brighter, darker and more or less vivid (capped, so it doesn't go neon). A part that is gray on the
  normal sprite has no hue to turn, so it takes on the tint the shiny gave the gray. Each shiny tier therefore
  looks different, with no per-tier color tables. Tier 1 shinies and redrawn tier 2/3 shinies are separate
  sprites, so their colors are matched to the normal sprite pixel by pixel.
- It is drawn through the color swap fusions use, which runs after the shiny swap and holds 32 colors.
- The Emerald algorithm (`recolor_v3`) is still in the code as `EMERALD_RULES`, checked against 400 reference
  cases from the Emerald repo; the game uses `GRAFT_RULES` (`src/sprites/graft-recolor.ts`).
- Weak spots: a graft close to the color already there barely shows (Electric on Meowth, Grass on Magikarp);
  a shiny's hue turn can land on the species' normal color (shiny Gyarados with Electric comes out blue).

## Not carried over from Grafted Emerald

Graft Bag, Patch/Splice Balls, the Ungrafter, stat budget and badge gates, the settings screen, follower recolors.

## How it's built

- Grafts are saved on the Pokémon in PokéRogue's `customPokemonData`, next to what Mystery Encounters
  already store there, so they survive saves, catching and evolution.
- The piece screen is the normal reward screen. A harvest fills the reward row; a splice has too
  many pieces for that, so they fill the shop rows.
- Text is English only and bundled in the code (`src/data/graft-locale.ts`), because the game's text lives
  in a separate repository this fork doesn't change.
- The desktop app (`desktop/`) is PokéRogue's own offline build (`pnpm build:app`) inside an Electron window
  that reads the game's files from disk through its own `game://` address. Windows and Linux; no macOS build.
- The Graft Ball and Graft Splicer sprites are green recolors of the Poké Ball and DNA Splicers, made when
  the game loads. No new art files.
