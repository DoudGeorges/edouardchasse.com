import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { Vector3 } from "three";
import { cache, publish, writeJson } from "./media.mjs";
import { ktxEnv, run } from "./ktx.mjs";

const range = 5,
  baseSize = 128,
  levels = 5;
const up = new Vector3(0, 1, 0);
function softbox(x, y, z, w, h, intensity) {
  const center = new Vector3(x, y, z),
    normal = center.clone().normalize();
  const across = new Vector3().crossVectors(normal, up).normalize();
  return {
    center,
    normal,
    across,
    up: new Vector3().crossVectors(across, normal),
    distance: center.length(),
    w,
    h,
    intensity,
  };
}
const panels = [
  softbox(-2, 3, 1.6, 3.2, 2.2, 4.2),
  softbox(2.4, 1.7, 1.1, 2.2, 2, 1.2),
  softbox(0.6, 1.4, -2.3, 3.5, 0.65, 4.2),
];
const hit = new Vector3();
function radiance(dir, result) {
  result.set(0.065, 0.075, 0.085);
  for (const p of panels) {
    const cosine = dir.dot(p.normal);
    if (cosine <= 0) continue;
    hit
      .copy(dir)
      .multiplyScalar(p.distance / cosine)
      .sub(p.center);
    const edge = Math.max(
      (Math.abs(hit.dot(p.across)) * 2) / p.w,
      (Math.abs(hit.dot(p.up)) * 2) / p.h,
    );
    if (edge >= 1) continue;
    const weight = Math.min(1, (1 - edge) * 12);
    result.x += weight * p.intensity;
    result.y += weight * p.intensity * 0.98;
    result.z += weight * p.intensity * 0.93;
  }
}
function faceNormal(face, u, v, n) {
  switch (face) {
    case 0:
      n.set(1, -v, -u);
      break;
    case 1:
      n.set(-1, -v, u);
      break;
    case 2:
      n.set(u, 1, v);
      break;
    case 3:
      n.set(u, -1, -v);
      break;
    case 4:
      n.set(u, -v, 1);
      break;
    default:
      n.set(-u, -v, -1);
  }
  n.x = -n.x; // Three.js maps file-based cubes to a right-handed world.
  return n.normalize();
}
function radicalInverse(n) {
  let bits = 0,
    factor = 0.5;
  while (n > 0) {
    bits += (n & 1) * factor;
    factor *= 0.5;
    n >>>= 1;
  }
  return bits;
}
function encode(radiance) {
  const v = Math.min(1, radiance / range);
  return Math.round(
    255 * (v < 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055),
  );
}
const dir = new Vector3(),
  n = new Vector3(),
  tangent = new Vector3(),
  bitangent = new Vector3();
const color = new Vector3(),
  sum = new Vector3(),
  pole = new Vector3();
const files = [];
await mkdir(cache, { recursive: true });
for (let lod = 0; lod < levels; lod++) {
  const size = baseSize >> lod,
    roughness = 1 - Math.sqrt(1 - lod / (levels - 1));
  // Importance-sampled GGX reflection with V=N. Precompute the tangent-space directions per mip.
  const samples = [],
    count = lod === 0 ? 1 : 768;
  for (let i = 0; i < count; i++) {
    const xi = radicalInverse(i),
      cosH = Math.sqrt((1 - xi) / (1 + (roughness ** 4 - 1) * xi));
    const sinH = Math.sqrt(Math.max(0, 1 - cosH * cosH)),
      phi = (2 * Math.PI * (i + 0.5)) / count;
    const z = 2 * cosH * cosH - 1;
    if (z > 0)
      samples.push([
        2 * cosH * sinH * Math.cos(phi),
        2 * cosH * sinH * Math.sin(phi),
        z,
      ]);
  }
  for (let face = 0; face < 6; face++) {
    const pixels = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        faceNormal(
          face,
          ((x + 0.5) * 2) / size - 1,
          ((y + 0.5) * 2) / size - 1,
          n,
        );
        if (Math.abs(n.z) < 0.999) pole.set(0, 0, 1);
        else pole.set(0, 1, 0);
        tangent.crossVectors(pole, n).normalize();
        bitangent.crossVectors(n, tangent);
        sum.set(0, 0, 0);
        let weight = 0;
        for (const [sx, sy, sz] of samples) {
          dir
            .copy(n)
            .multiplyScalar(sz)
            .addScaledVector(tangent, sx)
            .addScaledVector(bitangent, sy);
          radiance(dir, color);
          sum.addScaledVector(color, sz);
          weight += sz;
        }
        const j = (y * size + x) * 4;
        pixels[j] = encode(sum.x / weight);
        pixels[j + 1] = encode(sum.y / weight);
        pixels[j + 2] = encode(sum.z / weight);
        pixels[j + 3] = 255;
      }
    const file = path.join(cache, "studio-" + lod + "-" + face + ".png");
    await sharp(pixels, { raw: { width: size, height: size, channels: 4 } })
      .png()
      .toFile(file);
    files.push(file);
  }
}
const output = path.join(cache, "studio.ktx2");
run(
  "ktx",
  [
    "create",
    "--format",
    "R8G8B8A8_SRGB",
    "--assign-tf",
    "srgb",
    "--cubemap",
    "--levels",
    String(levels),
    "--encode",
    "uastc",
    "--zstd",
    "18",
    ...files,
    output,
  ],
  await ktxEnv(),
);
const bytes = await readFile(output);
if (bytes.length > 90000)
  throw new Error("Studio reflection map exceeds its delivery budget");
await writeJson("src/scene/studio.json", {
  url: await publish("studio.ktx2", bytes),
  range,
});
console.log("Prefiltered studio reflections:", bytes.length, "bytes");
