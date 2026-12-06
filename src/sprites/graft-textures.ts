import Phaser from "phaser";

/**
 * GRAFTED: The graft items have no art of their own in the assets repository,
 * so their sprites are made at load time by recoloring existing ones:
 * - the Graft Ball is a green Poke Ball (`gfb` frames in the `pb` atlas, `graft_ball` in the `items` atlas)
 * - the Graft Splicer is a green DNA Splicers (`graft_splicer` in the `items` atlas)
 */

/** The hue (0-1) the recolored sprites are shifted to. */
const GRAFT_HUE = 0.36;

interface RecolorSpec {
  /** The atlas holding the frame */
  readonly texture: string;
  /** The frame to copy */
  readonly from: string;
  /** The name of the recolored frame, added to the same atlas */
  readonly to: string;
  /** Whether to recolor every colored pixel, instead of only the red ones */
  readonly allHues?: boolean;
}

const RECOLOR_SPECS: readonly RecolorSpec[] = [
  { texture: "pb", from: "pb", to: "gfb" },
  { texture: "pb", from: "pb_opening", to: "gfb_opening" },
  { texture: "pb", from: "pb_open", to: "gfb_open" },
  { texture: "items", from: "pb", to: "graft_ball" },
  { texture: "items", from: "dna_splicers", to: "graft_splicer", allHues: true },
];

/**
 * Add the recolored graft sprites to the texture manager.
 * @param scene - A scene whose texture manager has the `pb` and `items` atlases loaded
 */
export function initGraftTextures(scene: Phaser.Scene): void {
  const textureKeys = new Set(RECOLOR_SPECS.map(spec => spec.texture));
  for (const key of textureKeys) {
    const texture = scene.textures.get(key);
    const specs = RECOLOR_SPECS.filter(spec => spec.texture === key && texture.has(spec.from) && !texture.has(spec.to));
    if (specs.length === 0) {
      continue;
    }

    // Draw every recolored frame side by side on one canvas, which becomes an extra source image of the atlas
    const frames = specs.map(spec => texture.get(spec.from));
    const canvas = document.createElement("canvas");
    canvas.width = frames.reduce((width, frame) => width + frame.cutWidth, 0);
    canvas.height = Math.max(...frames.map(frame => frame.cutHeight));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      continue;
    }

    let x = 0;
    const positions: number[] = [];
    for (const [index, frame] of frames.entries()) {
      context.drawImage(
        frame.source.image as CanvasImageSource,
        frame.cutX,
        frame.cutY,
        frame.cutWidth,
        frame.cutHeight,
        x,
        0,
        frame.cutWidth,
        frame.cutHeight,
      );
      const imageData = context.getImageData(x, 0, frame.cutWidth, frame.cutHeight);
      recolor(imageData.data, specs[index].allHues ?? false);
      context.putImageData(imageData, x, 0);
      positions.push(x);
      x += frame.cutWidth;
    }

    const sourceIndex = texture.source.length;
    texture.source.push(new Phaser.Textures.TextureSource(texture, canvas));
    for (const [index, frame] of frames.entries()) {
      const newFrame = texture.add(specs[index].to, sourceIndex, positions[index], 0, frame.cutWidth, frame.cutHeight);
      // Keep the trimming of the original, so the new frame sits exactly where the old one would
      newFrame?.setTrim(frame.realWidth, frame.realHeight, frame.x, frame.y, frame.cutWidth, frame.cutHeight);
    }
  }
}

/**
 * Shift the hue of an image's pixels to {@linkcode GRAFT_HUE}, in place.
 * @param data - The RGBA pixel data
 * @param allHues - Whether to shift every colored pixel, or only the red ones
 */
function recolor(data: Uint8ClampedArray, allHues: boolean): void {
  const hsv = { h: 0, s: 0, v: 0 };
  const rgb = { r: 0, g: 0, b: 0, a: 255, color: 0 };
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) {
      continue;
    }
    Phaser.Display.Color.RGBToHSV(data[i], data[i + 1], data[i + 2], hsv);
    const isRed = hsv.h < 0.08 || hsv.h > 0.92;
    if (hsv.s < 0.2 || !(allHues || isRed)) {
      continue;
    }
    Phaser.Display.Color.HSVToRGB(GRAFT_HUE, hsv.s, hsv.v, rgb);
    data[i] = rgb.r;
    data[i + 1] = rgb.g;
    data[i + 2] = rgb.b;
  }
}
