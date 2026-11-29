import { readFile } from "node:fs/promises";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import sharp from "sharp";

const cache = path.resolve(".cache/pcb");
const mix = (a, b, t) => a + (b - a) * t;

async function coverage(side, layer, size) {
  const svg = await readFile(path.join(cache, `${side}.${layer}.svg`));
  const rendered = new Resvg(svg, {
    fitTo: { mode: "width", value: size },
  }).render();
  if (rendered.width !== size || rendered.height !== size)
    throw new Error("Board plots must share a square registration window.");
  const alpha = new Uint8Array(size * size);
  const rgba = rendered.pixels;
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
  return alpha;
}

async function bake(side, size) {
  const [copper, mask, silk] = await Promise.all(
    ["Cu", "Mask", "SilkS"].map((l) => coverage(side, l, size)),
  );
  const color = Buffer.alloc(size * size * 3);
  const orm = Buffer.alloc(color.length);
  const normal = Buffer.alloc(color.length);
  const masked = [39, 48, 44],
    trace = [49, 57, 52],
    plating = [184, 151, 92],
    ink = [225, 229, 217];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x,
        j = i * 3;
      const c = copper[i] / 255,
        m = mask[i] / 255,
        s = silk[i] / 255;
      for (let k = 0; k < 3; k++) {
        color[j + k] = Math.round(
          mix(mix(mix(masked[k], trace[k], c), plating[k], m), ink[k], s),
        );
      }
      orm[j] = 255;
      orm[j + 1] = Math.round(mix(mix(112 - 17 * c, 80, m), 165, s));
      orm[j + 2] = Math.round(248 * m * (1 - s));
      const left = copper[y * size + Math.max(0, x - 1)],
        right = copper[y * size + Math.min(size - 1, x + 1)];
      const above = copper[Math.max(0, y - 1) * size + x],
        below = copper[Math.min(size - 1, y + 1) * size + x];
      normal[j] = Math.round(128 + (left - right) * 0.09);
      normal[j + 1] = Math.round(128 + (below - above) * 0.09);
      normal[j + 2] = 254;
    }
  }
  for (const [name, pixels] of [
    ["color", color],
    ["orm", orm],
    ["normal", normal],
  ]) {
    await sharp(pixels, { raw: { width: size, height: size, channels: 3 } })
      .png()
      .toFile(path.join(cache, `${side}-${name}.png`));
  }
}

await bake("F", 2048);
await bake("B", 1024);

// The driver family comes from the U4 value in the KiCad design.
const marking =
  '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#292a29"/><text x="128" y="136" font-family="sans-serif" font-size="25" letter-spacing="1" text-anchor="middle" fill="#777871">DRV8323S</text></svg>';
await sharp(Buffer.from(marking))
  .png()
  .toFile(path.join(cache, "driver-mark.png"));
