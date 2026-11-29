import { chromium } from "@playwright/test";
import { mkdir, readFile, readdir, rm, rmdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { createServer } from "vite";
import { cache, publish, writeJson } from "./media.mjs";

const shots = JSON.parse(await readFile("src/scene/shots.json"));
const server = await createServer({
  configFile: false,
  publicDir: "public",
  logLevel: "error",
  cacheDir: ".cache/vite-capture",
  optimizeDeps: {
    include: [
      "three",
      "three/addons/loaders/GLTFLoader.js",
      "three/addons/loaders/KTX2Loader.js",
      "three/addons/libs/meshopt_decoder.module.js",
    ],
  },
  server: { host: "127.0.0.1", port: 0, hmr: false },
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  browser = await chromium.launch({
    channel: "chromium",
    args: ["--enable-unsafe-swiftshader"],
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 960 },
    deviceScaleFactor: 1,
  });
  const issues = [];
  page.on("pageerror", (e) => issues.push(e.message));
  page.on("console", (msg) => {
    if (["error", "warning"].includes(msg.type())) issues.push(msg.text());
  });
  await page.goto(
    "http://127.0.0.1:" + address.port + "/tools/pcb/capture.html",
  );
  await page.waitForFunction(() => typeof window.captureShot === "function");
  const posters = [];
  await mkdir(cache, { recursive: true });
  for (const shot of shots) {
    const calls = await page.evaluate(
      (p) => window.captureShot(p),
      shot.progress,
    );
    const proof = path.join(cache, "proof-" + shot.id + ".png");
    await page.screenshot({ path: proof, animations: "disabled" });
    const encode = async (width) => {
      for (const quality of [85, 80, 75, 70]) {
        const bytes = await sharp(proof)
          .resize({ width })
          .webp({ quality, effort: 6 })
          .toBuffer();
        if (bytes.length <= (width === 640 ? 48000 : 120000))
          return await publish(shot.id + "-" + width + ".webp", bytes);
      }
      throw new Error("Poster exceeds transfer budget: " + shot.id);
    };
    posters.push({ small: await encode(640), large: await encode(1280) });
    console.log(shot.id, calls + " scene draw calls");
  }
  if (issues.length) throw new Error(issues.join("\n"));
  await writeJson("src/scene/assets.json", { posters });
  // Vite inlines these small, server-selected previews into the first HTML response.
  for (const id of ["overview", "rest"]) {
    await sharp(path.join(cache, "proof-" + id + ".png"))
      .resize(160)
      .webp({ quality: 58, effort: 6 })
      .toFile(path.join("src", "assets", "pcb-" + id + ".webp"));
  }
  // Retire only unreferenced files in directories created by the content-hash publisher.
  const model = JSON.parse(await readFile("src/scene/model.json"));
  const studio = JSON.parse(await readFile("src/scene/studio.json"));
  const keep = new Set([
    model.board,
    model.shadow,
    studio.url,
    ...posters.flatMap((p) => [p.small, p.large]),
  ]);
  const generatedName =
    /^(?:board\.glb|moteus-c1\.glb|shadow\.webp|studio\.ktx2|basis_transcoder\.(?:js|wasm)|(?:overview|component-side|plan|rest|profile|intro|work|research|about)-(?:640|1280)\.webp)$/;
  const root = path.resolve("public/media");
  for (const dir of await readdir(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || !/^[a-f0-9]{12}$/.test(dir.name)) continue;
    const sub = path.join(root, dir.name);
    for (const item of await readdir(sub, { withFileTypes: true })) {
      if (
        item.isFile() &&
        generatedName.test(item.name) &&
        !keep.has("/media/" + dir.name + "/" + item.name)
      )
        await rm(path.join(sub, item.name));
    }
    if ((await readdir(sub)).length === 0) await rmdir(sub);
  }
} finally {
  await browser?.close();
  await server.close();
}
