import { expect, test } from "@playwright/test";
import sharp from "sharp";
import {
  Box3,
  Matrix3,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { BoardCamera } from "../src/scene/camera";
import assets from "../src/scene/assets.json" with { type: "json" };
import model from "../src/scene/model.json" with { type: "json" };
import shots from "../src/scene/shots.json" with { type: "json" };

declare global {
  interface Window {
    framingShifts: { total: number };
  }
}

test("both XT30 elbows in the published model follow their CAD arcs with outward normals", async ({
  request,
}) => {
  test.skip(
    !model.board.endsWith("/moteus-c1.glb"),
    "These dimensions belong to the moteus-c1.",
  );
  const response = await request.get(model.board);
  expect(response.ok()).toBe(true);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const material = new MeshBasicMaterial();
  loader.register(() => ({
    name: "geometry-only",
    loadMaterial: async () => material,
  }));
  const { scene } = await loader.parseAsync(
    Uint8Array.from(await response.body()).buffer,
    "",
  );
  scene.updateMatrixWorld(true);

  // STEP dimensions in board space. The board is 38 mm wide. The two 1 mm
  // radius pins turn around 1 mm centerlines on a 5 mm pitch.
  const widthMm = 38;
  for (const pinX of [-6.075 - 2.5, -6.075 + 2.5]) {
    for (const bend of [0, 15, 30, 45, 60, 75, 90]) {
      const t = (bend * Math.PI) / 180;
      const center = new Vector3(pinX, 1.635 + Math.cos(t), 7 - Math.sin(t));
      for (const section of [-60, 0, 60, 120, 150, 210, 240]) {
        const a = (section * Math.PI) / 180;
        const normal = new Vector3(
          -Math.sin(a),
          Math.cos(a) * Math.cos(t),
          -Math.cos(a) * Math.sin(t),
        );
        const origin = center
          .clone()
          .addScaledVector(normal, 1.1)
          .divideScalar(widthMm);
        const probe = new Raycaster(
          origin,
          normal.clone().negate(),
          0,
          0.22 / widthMm,
        );
        const hit = probe.intersectObject(scene)[0];
        expect(
          hit?.normal,
          `Pin ${pinX}, bend ${bend}, section ${section}`,
        ).toBeDefined();
        expect(Math.abs(hit!.distance * widthMm - 0.1)).toBeLessThan(0.04);
        const worldNormal = hit!
          .normal!.clone()
          .applyNormalMatrix(
            new Matrix3().getNormalMatrix(hit!.object.matrixWorld),
          );
        expect(worldNormal.dot(normal)).toBeGreaterThan(0.995);
      }
    }
  }
});

test("the camera passes continuously through the composed views and settles at the endpoints", () => {
  const rig = new BoardCamera(
    new Box3(new Vector3(-0.5, -0.12, -0.5), new Vector3(0.5, 0.22, 0.5)),
  );
  const camera = new PerspectiveCamera(),
    direction = new Vector3();
  let lastYaw = -Infinity,
    lastElevation = -Infinity,
    largestReversal = 0;
  for (let step = 0; step <= 1000; step++) {
    rig.frame(camera, step / 1000);
    camera.getWorldDirection(direction).negate();
    const yaw = Math.atan2(direction.x, direction.z),
      elevation = Math.asin(direction.y);
    largestReversal = Math.max(
      largestReversal,
      lastYaw - yaw,
      lastElevation - elevation,
    );
    lastYaw = yaw;
    lastElevation = elevation;
  }
  expect(largestReversal).toBeLessThan(1e-8);
  expect((lastElevation * 180) / Math.PI).toBeCloseTo(88);
  function pitch(progress: number) {
    rig.frame(camera, progress);
    return (Math.asin(-camera.getWorldDirection(direction).y) * 180) / Math.PI;
  }
  const step = 0.0001;
  for (const shot of shots) {
    expect(pitch(shot.progress)).toBeCloseTo(shot.elevation, 5);
    const incoming =
      (pitch(shot.progress) - pitch(shot.progress - step)) / step;
    const outgoing =
      (pitch(shot.progress + step) - pitch(shot.progress)) / step;
    expect(Math.abs(incoming - outgoing)).toBeLessThan(0.25);
    if (shot.progress > 0 && shot.progress < 1)
      expect(outgoing).toBeGreaterThan(10);
  }
});

test("every interpolated camera pose fits the complete assembly inside the lens", () => {
  const boxes = [
    new Box3(new Vector3(-0.5, -0.12, -0.5), new Vector3(0.5, 0.22, 0.5)),
    new Box3(new Vector3(10, 4, -16), new Vector3(10.4, 5.2, -13)),
  ];
  const camera = new PerspectiveCamera(),
    projected = new Vector3();
  for (const box of boxes) {
    const rig = new BoardCamera(box);
    const corners: Vector3[] = [];
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z])
          corners.push(new Vector3(x, y, z));
      }
    for (const aspect of [0.32, 0.67, 1, 4 / 3, 2.4, 4]) {
      camera.aspect = aspect;
      let extent = 0,
        depth = 0;
      for (let step = 0; step <= 1000; step++) {
        rig.frame(camera, step / 1000);
        camera.updateMatrixWorld();
        for (const corner of corners) {
          projected.copy(corner).project(camera);
          extent = Math.max(
            extent,
            Math.abs(projected.x),
            Math.abs(projected.y),
          );
          depth = Math.max(depth, Math.abs(projected.z));
        }
      }
      expect(
        extent,
        "projected extent at aspect " + aspect,
      ).toBeLessThanOrEqual(0.84001);
      expect(depth).toBeLessThan(1);
    }
  }
});

test("the camera distance keeps a continuous velocity when framing changes corners", () => {
  const rig = new BoardCamera(
    new Box3(new Vector3(-0.5, -0.12, -0.5), new Vector3(0.5, 0.22, 0.5)),
  );
  const camera = new PerspectiveCamera();
  const steps = 10_000;
  for (const aspect of [0.67, 4 / 3, 2.4]) {
    camera.aspect = aspect;
    let distance = rig.frame(camera, 0),
      velocity = 0,
      maxChange = 0;
    for (let i = 1; i <= steps; i++) {
      const next = rig.frame(camera, i / steps);
      const nextVelocity = (next - distance) * steps;
      maxChange = Math.max(maxChange, Math.abs(nextVelocity - velocity));
      distance = next;
      velocity = nextVelocity;
    }
    expect(maxChange).toBeLessThan(0.01);
  }
});

async function silhouette(image: Buffer) {
  const {
    data,
    info: { width, height, channels },
  } = await sharp(image)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const paper = [data[0]!, data[1]!, data[2]!];
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  // Playwright rounds a fractional CSS rectangle outwards. Ignore that single boundary pixel.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = (y * width + x) * channels;
      const contrast = Math.max(
        Math.abs(data[index]! - paper[0]!),
        Math.abs(data[index + 1]! - paper[1]!),
        Math.abs(data[index + 2]! - paper[2]!),
      );
      if (contrast <= 35) continue;
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
    }
  }
  return {
    margin: Math.min(
      left / width,
      1 - (right + 1) / width,
      top / height,
      1 - (bottom + 1) / height,
    ),
    span: Math.max((right - left) / width, (bottom - top) / height),
  };
}

test("each responsive poster contains the complete rendered silhouette", async ({
  request,
}) => {
  for (const url of assets.posters.flatMap((shot) => [
    shot.small,
    shot.large,
  ])) {
    const response = await request.get(url);
    expect(response.ok(), url).toBe(true);
    const pixels = await response.body();
    const { width, height } = await sharp(pixels).metadata();
    expect(width / height).toBeCloseTo(4 / 3);
    const seen = await silhouette(pixels);
    expect(seen.margin, url).toBeGreaterThan(0.045);
    expect(seen.span, url).toBeGreaterThan(0.42);
  }
});

test("the stacked Home page frames one resting PCB between the intro and Featured Projects", async ({
  page,
}) => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
  ]) {
    await page.setViewportSize({ width: width!, height: height! });
    await page.goto("/");
    const figure = page.locator("[data-board]");
    await expect(figure).toHaveCount(1);
    await expect(figure.locator("canvas")).toHaveCount(1);
    const poster = page.locator(".board-poster");
    await poster.evaluate((img) => (img as HTMLImageElement).decode());
    expect(
      await poster.evaluate((img) => (img as HTMLImageElement).currentSrc),
    ).toMatch(/rest-\d+\.webp$/);
    await figure.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const layout = await page.evaluate(() => {
      const rect = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      const stage = rect(".stage"),
        frame = rect(".board-frame"),
        caption = rect(".board-caption a");
      return {
        introGap: stage.top - rect(".hero-actions").bottom,
        featuredGap: rect("#featured-title").top - stage.bottom,
        contactGap: rect("footer").top - rect(".home-section > a").bottom,
        headerClearance: frame.top - rect(".masthead").bottom,
        bottomClearance: innerHeight - caption.bottom,
        captionOffset:
          (caption.left + caption.right - frame.left - frame.right) / 2,
      };
    });
    expect(layout.introGap).toBeGreaterThan(0);
    expect(layout.featuredGap).toBeCloseTo(layout.introGap, 1);
    expect(layout.contactGap).toBeGreaterThan(0);
    expect(layout.headerClearance).toBeGreaterThanOrEqual(-1);
    expect(layout.bottomClearance).toBeGreaterThanOrEqual(-1);
    expect(Math.abs(layout.captionOffset)).toBeLessThan(1);
  }
});

for (const [width, height] of [
  [1024, 600],
  [1440, 900],
  [2200, 520],
] as const) {
  test(
    "the board stays fully visible and pinned from the first scroll at " +
      width +
      " × " +
      height,
    async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.locator("[data-board]")).toHaveAttribute(
        "data-mode",
        "live",
      );
      const initial = await page.evaluate(async () => {
        await document.fonts.ready;
        const rect = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        const shifts = { total: 0 };
        window.framingShifts = shifts;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries())
            shifts.total += (
              entry as PerformanceEntry & { value: number }
            ).value;
        }).observe({ type: "layout-shift" });
        return {
          header: rect(".masthead").bottom,
          stage: rect("[data-stage]").top,
          frame: rect(".board-frame").top,
          travel: rect("[data-story]").bottom - rect("[data-stage]").bottom,
          end: document.documentElement.scrollHeight - innerHeight,
        };
      });
      const positions = [
        0,
        1,
        24,
        70,
        ...[0.24, 0.5, 0.76, 0.91, 1].map((f) =>
          Math.floor(initial.travel * f),
        ),
        1,
        0,
      ];
      let minClearance = 1,
        maxDrift = 0;
      for (const y of positions) {
        const layout = await page.evaluate(async (y) => {
          scrollTo(0, y);
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          const top = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect().top;
          return {
            header: top(".masthead"),
            frame: top(".board-frame"),
            stage: top("[data-stage]"),
          };
        }, y);
        maxDrift = Math.max(
          maxDrift,
          Math.abs(layout.frame - initial.frame),
          Math.abs(layout.header),
          Math.abs(layout.stage - initial.stage),
        );
        if (y === 0 || y > 70) {
          await page.waitForTimeout(750);
          await expect(page.locator("[data-board]")).toHaveAttribute(
            "data-mode",
            "live",
          );
          const seen = await silhouette(
            await page
              .locator(".board-frame")
              .screenshot({ style: ".board-caption { visibility: hidden; }" }),
          );
          minClearance = Math.min(minClearance, seen.margin);
          expect(
            seen.span,
            "visible assembly at scroll offset " + y,
          ).toBeGreaterThan(0.42);
        }
      }
      expect(
        maxDrift,
        "header, stage and canvas displacement before release",
      ).toBeLessThanOrEqual(0.5);
      expect(
        minClearance,
        "smallest visible border in the rendered frames",
      ).toBeGreaterThan(0.045);
      const afterRelease = Math.round((initial.travel + initial.end) / 2);
      expect(afterRelease).toBeGreaterThan(initial.travel);
      await page.evaluate((y) => scrollTo(0, y), afterRelease);
      await expect
        .poll(() =>
          page
            .locator(".board-frame")
            .evaluate((el) => el.getBoundingClientRect().top),
        )
        .toBeCloseTo(initial.frame + (initial.travel - afterRelease) / 2, 0);
      expect(
        await page
          .locator(".masthead")
          .evaluate((el) => el.getBoundingClientRect().top),
      ).toBe(0);
      await page
        .locator(".hero-actions")
        .getByRole("link", { name: "Contact" })
        .click();
      await expect
        .poll(() =>
          page.evaluate(() =>
            Math.abs(
              scrollY + innerHeight - document.documentElement.scrollHeight,
            ),
          ),
        )
        .toBeLessThan(1);
      await expect(page.locator("[data-board]")).toBeInViewport({
        ratio: 0.99,
      });
      await expect(page.locator(".board-canvas")).toHaveCSS("opacity", "1");
      await expect(page.locator(".masthead nav a").first()).toHaveAttribute(
        "aria-current",
        "page",
      );
      const final = await page.evaluate(() => ({
        frameTop: document
          .querySelector(".board-frame")!
          .getBoundingClientRect().top,
        captionBottom: document
          .querySelector(".board-caption")!
          .getBoundingClientRect().bottom,
        footerTop: document.querySelector("#contact")!.getBoundingClientRect()
          .top,
        end: scrollY + innerHeight,
      }));
      expect(final.frameTop).toBeGreaterThanOrEqual(initial.header - 1);
      expect(final.captionBottom).toBeLessThanOrEqual(final.footerTop + 1);
      expect(final.end).toBeCloseTo(
        await page.evaluate(() => document.documentElement.scrollHeight),
        0,
      );
      expect(await page.evaluate(() => window.framingShifts.total)).toBe(0);
      console.log(width + " × " + height, { maxDrift, minClearance });
    },
  );
}
