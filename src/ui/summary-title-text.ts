import { globalScene } from "#app/global-scene";
import { TextStyle } from "#enums/text-style";
import { addTextObject } from "#ui/text";

/*
 * GRAFTED: The summary screen's titles ('STATS', 'ITEMS'...) are images in a small pixel font, so text that
 * should match them is drawn here pixel by pixel. Letters are copied from those images, shadow included
 * (`#` white, `+` shadow); digits were drawn in the same style.
 */

/** Each glyph is 5x7 pixels with a shadow one pixel right and down, in a 6x8 cell. */
const CELL_WIDTH = 6;
const CELL_HEIGHT = 8;
const SPACE_WIDTH = 3;
const WHITE = "#ffffff";
const SHADOW = "#606060";

const LETTERS: Readonly<Record<string, readonly string[]>> = {
  A: [".###+.", "#+++#+", "#+..#+", "#+..#+", "#####+", "#+++#+", "#+..#+", "++..++"],
  B: ["####+.", "#+++#+", "#+..#+", "####+.", "#+++#+", "#+..#+", "####++", "+++++."],
  E: ["#####+", "#+++++", "#+....", "####+.", "#++++.", "#+....", "#####+", "++++++"],
  L: ["#+....", "#+....", "#+....", "#+....", "#+....", "#+....", "#####+", "++++++"],
  O: [".###+.", "#+++#+", "#+..#+", "#+..#+", "#+..#+", "#+..#+", "+###++", ".++++."],
  S: [".###+.", "#+++#+", "#+....", "+###+.", ".+++#+", "#...#+", "+###++", ".++++."],
  T: ["#####+", "++#+++", "..#+..", "..#+..", "..#+..", "..#+..", "..#+..", "..++.."],
};

const DIGITS: readonly (readonly string[])[] = [
  [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  [".###.", "#...#", "....#", "..##.", ".#...", "#....", "#####"],
  [".###.", "#...#", "....#", "..##.", "....#", "#...#", ".###."],
  ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  ["#####", "....#", "...#.", "..#..", "..#..", "..#..", "..#.."],
  [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
];

/** Add the shadow to a 5x7 glyph: one pixel right, down and down-right of every white pixel. */
function withShadow(glyph: readonly string[]): string[] {
  const isWhite = (x: number, y: number) => glyph[y]?.[x] === "#";
  const rows: string[] = [];
  for (let y = 0; y < CELL_HEIGHT; y++) {
    let row = "";
    for (let x = 0; x < CELL_WIDTH; x++) {
      row += isWhite(x, y) ? "#" : isWhite(x - 1, y) || isWhite(x, y - 1) || isWhite(x - 1, y - 1) ? "+" : ".";
    }
    rows.push(row);
  }
  return rows;
}

const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  ...LETTERS,
  ...Object.fromEntries(DIGITS.map((glyph, digit) => [`${digit}`, withShadow(glyph)])),
};

/**
 * Add text in the pixel font of the summary screen's titles.
 * @param x - The x position
 * @param y - The y position
 * @param text - Capital letters among `ABELOST`, digits and spaces
 * @returns The text as an image, or as ordinary text if it can't be drawn (unknown characters, no canvas)
 */
export function addSummaryTitleText(
  x: number,
  y: number,
  text: string,
): Phaser.GameObjects.Image | Phaser.GameObjects.Text {
  const key = `summary_title_text_${text}`;
  try {
    if (!globalScene.textures.exists(key)) {
      const chars = [...text];
      if (chars.some(char => char !== " " && !GLYPHS[char])) {
        throw new Error(`No title glyph for "${text}"`);
      }
      const width = chars.reduce((total, char) => total + (char === " " ? SPACE_WIDTH : CELL_WIDTH), 0);
      const texture = globalScene.textures.createCanvas(key, width, CELL_HEIGHT);
      const context = texture?.getContext();
      if (!texture || !context) {
        throw new Error("No canvas to draw on");
      }
      let left = 0;
      for (const char of chars) {
        if (char === " ") {
          left += SPACE_WIDTH;
          continue;
        }
        GLYPHS[char].forEach((row, top) => {
          [...row].forEach((pixel, column) => {
            if (pixel !== ".") {
              context.fillStyle = pixel === "#" ? WHITE : SHADOW;
              context.fillRect(left + column, top, 1, 1);
            }
          });
        });
        left += CELL_WIDTH;
      }
      texture.refresh();
    }
    return globalScene.add.image(x, y, key);
  } catch {
    return addTextObject(x, y, text, TextStyle.SUMMARY_HEADER);
  }
}
