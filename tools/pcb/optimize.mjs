import { run, ktxEnv } from "./ktx.mjs";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import validator from "gltf-validator";
import { cache, publish, writeJson } from "./media.mjs";

const env = await ktxEnv();
const cli = path.resolve("node_modules/@gltf-transform/cli/bin/cli.js");
const custom = process.argv.includes("--custom");
let from = path.join(cache, custom ? "studio.glb" : "studio.gltf");
function geometryStats(bytes) {
  const json =
    bytes.toString("ascii", 0, 4) === "glTF"
      ? bytes.subarray(20, 20 + bytes.readUInt32LE(12))
      : bytes;
  const gltf = JSON.parse(json.toString("utf8"));
  let triangles = 0,
    drawCalls = 0;
  for (const node of gltf.nodes) {
    if (node.mesh === undefined) continue;
    const attrs = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
    const count = attrs ? gltf.accessors[Object.values(attrs)[0]].count : 1;
    for (const prim of gltf.meshes[node.mesh].primitives) {
      if ((prim.mode ?? 4) !== 4)
        throw new Error("The board must contain triangle primitives.");
      triangles +=
        (gltf.accessors[prim.indices ?? prim.attributes.POSITION].count / 3) *
        count;
      drawCalls++;
    }
  }
  return { triangles, drawCalls };
}
const original = geometryStats(await readFile(from));
const stages = [
  ["weld"],
  ...(original.triangles > 140000
    ? [
        [
          "simplify",
          "--ratio",
          String(120000 / original.triangles),
          "--error",
          ".002",
          "--lock-border",
          "true",
        ],
      ]
    : []),
  ["dedup"],
  ["instance", "--min", "2"],
  ...(custom ? [["join"]] : []),
  [
    "uastc",
    "--level",
    "2",
    "--rdo",
    "--rdo-lambda",
    "1.5",
    "--rdo-multithreading",
    "false",
    "--zstd",
    "18",
    "--jobs",
    "2",
  ],
  ["meshopt", "--level", "medium"],
];
for (const [command, ...flags] of stages) {
  const to = path.join(cache, command + ".glb");
  run(process.execPath, [cli, command, from, to, ...flags], env);
  from = to;
}
const bytes = await readFile(from);
const valid = await validator.validateBytes(new Uint8Array(bytes), {
  uri: "moteus-c1.glb",
});
if (valid.issues.numErrors) throw new Error(JSON.stringify(valid.issues));
const { triangles, drawCalls } = geometryStats(bytes);
if (bytes.length > 3 * 1024 ** 2 || triangles > 150000 || drawCalls + 3 > 40)
  throw new Error(
    `Asset budget failed: ${bytes.length} bytes, ${triangles} triangles, ${drawCalls} draws`,
  );

const { ground, polygons } = JSON.parse(
  await readFile(path.join(cache, "shadow.json")),
);
const size = 512;
const shapes = polygons
  .map(
    (p) =>
      '<polygon points="' +
      p
        .map(([x, y]) =>
          [
            (((1 + x) * size) / 2).toFixed(2),
            (((1 - y) * size) / 2).toFixed(2),
          ].join(","),
        )
        .join(" ") +
      '"/>',
  )
  .join("");
const mask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><g fill="black">${shapes}</g></svg>`,
);
const near = await sharp(mask).blur(4).ensureAlpha().raw().toBuffer();
const far = await sharp(mask).blur(15).ensureAlpha().raw().toBuffer();
for (let i = 0; i < near.length; i += 4) {
  near[i] = 39;
  near[i + 1] = 40;
  near[i + 2] = 33;
  near[i + 3] = Math.round(near[i + 3] * 0.16 + far[i + 3] * 0.23);
}
const shadow = await sharp(near, {
  raw: { width: size, height: size, channels: 4 },
})
  .webp({ lossless: true })
  .toBuffer();
await mkdir("public/licenses", { recursive: true });
await copyFile(
  "node_modules/@fontsource-variable/instrument-sans/LICENSE",
  "public/licenses/instrument-sans.txt",
);
await copyFile(
  "node_modules/@fontsource/instrument-serif/LICENSE",
  "public/licenses/instrument-serif.txt",
);
await copyFile("node_modules/three/LICENSE", "public/licenses/three.txt");
await copyFile(
  "node_modules/meshoptimizer/LICENSE.md",
  "public/licenses/meshoptimizer.txt",
);
const name = custom ? "board.glb" : "moteus-c1.glb";
const spec = {
  board: await publish(name, bytes),
  shadow: await publish("shadow.webp", shadow),
  ground,
  bytes: bytes.length,
  triangles,
  drawCalls,
};
await writeJson("src/scene/model.json", spec);
console.log(spec);
