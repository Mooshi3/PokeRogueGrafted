import { globalScene } from "#app/global-scene";
import { getGraftSummary } from "#data/graft";
import { TextStyle } from "#enums/text-style";
import type { Pokemon } from "#field/pokemon";
import { addTextObject } from "#ui/text";
import { addWindow } from "#ui/ui-theme";
import { fixedInt } from "#utils/common";
import i18next from "i18next";

/*
 * GRAFTED: With the "Show Enemy Grafts" setting, an enemy's grafts are listed for a couple of seconds when it
 * enters battle, in a box like the tooltip of its graft icon.
 *
 * The box goes under the enemy info boxes (under the lower one in a double battle) and breaks into columns
 * rather than reach the message box. One list is up at a time, so in a double battle the second enemy's
 * follows the first's, each under the Pokemon's name. A list steps aside while an ability bar or the arena
 * flyout is on screen: both are drawn across the same spot.
 */

/** How long a list stays up, in real time whatever the game speed */
const SHOW_MS = 2500;
/** A list that has waited this long for the ability bar to leave is dropped */
const MAX_WAIT_MS = 8000;
const TICK_MS = 50;
/** How long an enemy info box takes to slide in (game time) */
const SLIDE_MS = 1000;
/** If nothing has happened for this long the queue is stale (the scene was reset under it) */
const STALE_MS = 20000;

/** The field UI counts up from the bottom of a 180-high screen; the message box starts 48 from the bottom */
const MESSAGE_BOX_TOP = -48;
/** The player's info boxes start a little right of this, 320 being the screen's width */
const MAX_RIGHT = 170;
/** The info box image has this much empty space under and to the left of what's drawn */
const BOX_MARGIN_BOTTOM = 6.5;
const BOX_MARGIN_LEFT = 4;
/** The tooltip's layout: a title, then lines of text */
const TITLE_HEIGHT = 31;
const LINE_HEIGHT = 10.5;
const PADDING = 6;
const COLUMN_GAP = 8;

const queue: Pokemon[] = [];
let busySince = 0;

/**
 * List an enemy's grafts once its info box has slid in, after any list already showing.
 * @param pokemon - The enemy entering battle
 */
export function queueEnemyGraftPopup(pokemon: Pokemon): void {
  const now = Date.now();
  if (busySince && now - busySince > STALE_MS) {
    queue.length = 0;
    busySince = 0;
  }
  queue.push(pokemon);
  if (!busySince) {
    busySince = now;
    globalScene.time.addEvent({ delay: SLIDE_MS, callback: showNext });
  }
}

function showNext(): void {
  const pokemon = queue.shift();
  if (!pokemon) {
    busySince = 0;
    return;
  }
  // The list is only decoration: if it can't be drawn, the battle goes on without it
  let popup: Phaser.GameObjects.Container | null = null;
  try {
    popup = createPopup(pokemon);
  } catch (err) {
    console.warn("Could not list an enemy's grafts:", err);
  }
  if (!popup) {
    showNext();
    return;
  }

  busySince = Date.now();
  let shownFor = 0;
  let waited = 0;
  let last = Date.now();
  const timer = globalScene.time.addEvent({
    delay: fixedInt(TICK_MS),
    loop: true,
    callback: () => {
      // Measured, not counted: a slow frame rate fires fewer ticks
      const now = Date.now();
      const elapsed = Math.min(now - last, 250);
      last = now;
      busySince = now;

      // Both of these are drawn where the list is
      const blocked = globalScene.abilityBar.isVisible() || globalScene.arenaFlyout.isShown();
      popup?.setVisible(!blocked);
      if (blocked) {
        waited += elapsed;
      } else {
        shownFor += elapsed;
      }
      if (shownFor >= SHOW_MS || waited >= MAX_WAIT_MS || !isShowingInfo(pokemon)) {
        timer.remove();
        popup?.destroy();
        showNext();
      }
    },
  });
}

function isShowingInfo(pokemon: Pokemon): boolean {
  return pokemon.isOnField() && !!pokemon.getBattleInfo()?.visible;
}

function createPopup(pokemon: Pokemon): Phaser.GameObjects.Container | null {
  const lines = getGraftSummary(pokemon).split("\n").filter(Boolean);
  const enemies = globalScene.getEnemyField().filter(isShowingInfo);
  if (lines.length === 0 || !enemies.includes(pokemon as (typeof enemies)[number])) {
    return null;
  }

  // Under the lowest enemy info box, from the canvas' pixels to the field UI's coordinates
  const { fieldUI } = globalScene;
  const boxes = enemies.map(enemy => enemy.getBattleInfo().getBoxBounds());
  const x = Math.max(2, Math.min(...boxes.map(box => box.left)) / fieldUI.scaleX + BOX_MARGIN_LEFT);
  const y = (Math.max(...boxes.map(box => box.bottom)) - fieldUI.y) / fieldUI.scaleY - BOX_MARGIN_BOTTOM;

  // As many lines per column as fit above the message box
  const roomForLines = Math.floor((MESSAGE_BOX_TOP - 1 - y - TITLE_HEIGHT) / LINE_HEIGHT) + 1;
  const columnCount = Math.ceil(lines.length / Math.max(1, roomForLines));
  const perColumn = Math.ceil(lines.length / columnCount);

  // With two enemies out, the title says whose grafts these are
  const title = addTextObject(
    0,
    4,
    enemies.length > 1 ? pokemon.getNameToRender() : i18next.t("graft:grafts"),
    TextStyle.TOOLTIP_TITLE,
  ).setOrigin(0.5, 0);
  const columns: Phaser.GameObjects.Text[] = [];
  let right = PADDING;
  for (let c = 0; c < columnCount; c++) {
    const column = addTextObject(
      right + (c > 0 ? COLUMN_GAP : 0),
      16,
      lines.slice(c * perColumn, (c + 1) * perColumn).join("\n"),
      TextStyle.TOOLTIP_CONTENT,
    );
    right = column.x + column.displayWidth;
    columns.push(column);
  }
  const width = Math.max(title.displayWidth, right - PADDING) + PADDING * 2;
  const height = TITLE_HEIGHT + LINE_HEIGHT * (perColumn - 1);
  title.setX(width / 2);

  const popup = globalScene.add.container(x, y, [addWindow(0, 0, width, height).setOrigin(0), title, ...columns]);
  // Long names in several columns: squeeze the box rather than reach the player's info boxes
  if (x + width > MAX_RIGHT) {
    popup.setScale((MAX_RIGHT - x) / width, 1);
  }
  fieldUI.add(popup);
  return popup;
}
