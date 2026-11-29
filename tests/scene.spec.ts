import { chromium, test, expect } from "@playwright/test";
declare global {
  interface Window {
    sceneMetrics: { draws: number; framebuffers: number; programs: number };
    routePaintMs?: number;
  }
}

test("the live camera changes view, parks, and yields to a lost context", async ({
  page,
}) => {
  const issues: string[] = [];
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) issues.push(m.text());
  });
  page.on("pageerror", (e) => issues.push(e.message));
  await page.addInitScript(() => {
    const metrics = { draws: 0, framebuffers: 0, programs: 0 };
    Object.assign(window, { sceneMetrics: metrics });
    const gl = WebGL2RenderingContext.prototype;
    const { drawElements, createFramebuffer, linkProgram } = gl;
    gl.drawElements = function (...args) {
      metrics.draws++;
      return drawElements.apply(this, args);
    };
    gl.createFramebuffer = function () {
      metrics.framebuffers++;
      return createFramebuffer.call(this);
    };
    gl.linkProgram = function (program) {
      metrics.programs++;
      linkProgram.call(this, program);
    };
  });
  await page.goto("/");
  const figure = page.locator("[data-board]");
  await expect(figure).toHaveAttribute("data-mode", "live");
  const canvas = page.locator(".board-canvas");
  const hero = await canvas.screenshot();
  const allocations = () =>
    page.evaluate(() => [
      window.sceneMetrics.framebuffers,
      window.sceneMetrics.programs,
    ]);
  const warm = await allocations();
  const movingFrames = await page.evaluate(async () => {
    const positions = new Set<number>();
    scrollTo({ top: innerHeight * 0.55, behavior: "instant" });
    for (let frame = 0; frame < 16; frame++) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      positions.add(window.sceneMetrics.draws);
    }
    return positions.size;
  });
  expect(
    movingFrames,
    "one scroll input advances the camera across multiple painted frames",
  ).toBeGreaterThan(5);
  const count = () => page.evaluate(() => window.sceneMetrics.draws);
  await expect
    .poll(async () => {
      const before = await count();
      await page.waitForTimeout(170);
      return (await count()) === before;
    })
    .toBe(true);
  expect((await canvas.screenshot()).equals(hero)).toBe(false);
  expect(
    await allocations(),
    "GPU resources stay warm across the focus transition",
  ).toEqual(warm);
  expect(issues).toEqual([]);
  await canvas.evaluate((el) =>
    (el as HTMLCanvasElement)
      .getContext("webgl2")!
      .getExtension("WEBGL_lose_context")!
      .loseContext(),
  );
  await expect(figure).toHaveAttribute("data-mode", "context-lost");
  await expect(page.locator(".board-poster")).toBeVisible();
  await expect(
    page.locator("#featured-projects .project-row a").first(),
  ).toBeEnabled();
});

test("Home keeps its frame through same-page navigation and a real history restore", async ({
  baseURL,
}) => {
  const browser = await chromium.launch({
    channel: "chromium",
    ignoreDefaultArgs: ["--disable-back-forward-cache"],
  });
  try {
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 1440, height: 900 },
    });
    const errors: string[] = [],
      downloads: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (["warning", "error"].includes(msg.type())) errors.push(msg.text());
    });
    page.on("request", (req) => {
      if (req.url().endsWith(".glb")) downloads.push(req.url());
    });
    await page.addInitScript(() => {
      if (location.pathname !== "/projects/") return;
      const click = Number(sessionStorage.getItem("routeClick"));
      if (click)
        addEventListener(
          "DOMContentLoaded",
          () =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                window.routePaintMs =
                  performance.timeOrigin + performance.now() - click;
              }),
            ),
          { once: true },
        );
    });
    await page.goto("/");
    const board = page.locator("[data-board]");
    await expect(board).toHaveAttribute("data-live", "");
    await page.evaluate(() => {
      const figure = document.querySelector("[data-board]")!;
      const canvas = figure.querySelector("canvas")!;
      const gl = canvas.getContext("webgl2");
      addEventListener("pagehide", (event) =>
        sessionStorage.setItem(
          "savedScene",
          JSON.stringify({
            cached: event.persisted,
            live: figure.hasAttribute("data-live"),
          }),
        ),
      );
      addEventListener("pageshow", (event) => {
        if (
          event.persisted &&
          canvas === figure.querySelector("canvas") &&
          gl === canvas.getContext("webgl2")
        )
          figure.setAttribute("data-restored-test", "");
      });
    });
    const nav = page.locator(".masthead nav");
    await page
      .locator(".hero-actions")
      .getByRole("link", { name: "Contact" })
      .click();
    await expect(page.locator("#contact")).toBeInViewport({ ratio: 0.99 });
    await expect(board).toBeInViewport({ ratio: 0.99 });
    await nav.getByRole("link", { name: "Home" }).click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    const navTimes: number[] = [];
    for (let visit = 0; visit < 2; visit++) {
      await nav.getByRole("link", { name: "Projects" }).hover();
      await page.evaluate(() => {
        document
          .querySelector('.masthead a[href="/projects/"]')!
          .addEventListener(
            "click",
            () =>
              sessionStorage.setItem(
                "routeClick",
                String(performance.timeOrigin + performance.now()),
              ),
            { once: true },
          );
      });
      await nav.getByRole("link", { name: "Projects" }).click();
      await expect(
        page.getByRole("heading", { name: "Projects", exact: true }),
      ).toBeVisible();
      await page.waitForFunction(() => window.routePaintMs !== undefined);
      const elapsed = await page.evaluate(() => window.routePaintMs!);
      navTimes.push(Math.round(elapsed));
      expect(
        await page.evaluate(() =>
          JSON.parse(sessionStorage.getItem("savedScene")!),
        ),
      ).toEqual({ cached: true, live: true });
      await page.evaluate(() => history.back());
      await expect(board).toHaveAttribute("data-restored-test", "");
      await expect(board).toHaveAttribute("data-live", "");
    }
    expect(downloads).toHaveLength(1);
    expect(errors).toEqual([]);
    expect(Math.max(...navTimes)).toBeLessThan(250);
    console.log("Home to Projects, click to second frame (ms)", navTimes);
  } finally {
    await browser.close();
  }
});

for (const condition of [
  "mobile",
  "reduced motion",
  "save data",
  "low memory",
  "no WebGL",
] as const) {
  test(condition + " avoids all 3D transfers", async ({ page }) => {
    const heavy: string[] = [];
    page.on("request", (r) => {
      if (/\.glb|basis_transcoder|\/render\./.test(r.url()))
        heavy.push(r.url());
    });
    if (condition === "mobile")
      await page.setViewportSize({ width: 390, height: 844 });
    if (condition === "reduced motion")
      await page.emulateMedia({ reducedMotion: "reduce" });
    if (condition === "save data")
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "connection", {
          value: Object.assign(new EventTarget(), { saveData: true }),
        }),
      );
    if (condition === "low memory")
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "deviceMemory", { value: 2 }),
      );
    if (condition === "no WebGL")
      await page.addInitScript(() => {
        Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
          value: () => null,
        });
      });
    await page.goto("/");
    await expect(page.locator("[data-board]")).toHaveAttribute(
      "data-mode",
      condition === "no WebGL" ? "webgl-unavailable" : "poster",
    );
    await page.waitForLoadState("networkidle");
    await expect(page.locator(".board-poster")).toBeVisible();
    expect(heavy).toEqual([]);
  });
}

test("a corrupt model and a motion preference change recover to the poster", async ({
  page,
}) => {
  await page.route("**/*.glb", (r) =>
    r.fulfill({
      status: 200,
      contentType: "model/gltf-binary",
      body: "invalid",
    }),
  );
  await page.goto("/");
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "asset-error",
  );
  await expect(page.locator(".board-poster")).toBeVisible();
  await page.unroute("**/*.glb");
  await page.reload();
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "live",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "poster",
  );
  await expect(page.locator(".board-poster")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "live",
  );
});

test("a touch-only landscape tablet keeps the poster", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 1180, height: 820 },
  });
  const modelDownloads: string[] = [];
  page.on("request", (r) => {
    if (/\.glb|\.ktx2|basis_transcoder/.test(r.url()))
      modelDownloads.push(r.url());
  });
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "poster",
  );
  await page.setViewportSize({ width: 1024, height: 1366 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page
    .getByRole("link", { name: "Featured Projects", exact: true })
    .click();
  const remaining = await page.evaluate(
    () => document.documentElement.scrollHeight - innerHeight - scrollY,
  );
  expect(remaining, "separate contact destination in portrait").toBeGreaterThan(
    150,
  );
  expect(modelDownloads).toEqual([]);
  await page.close();
});

test("navigation can finish while the board download is still pending", async ({
  page,
}) => {
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (msg) => {
    if (["error", "warning"].includes(msg.type())) issues.push(msg.text());
  });
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route(
    "**/*.glb",
    async (route) => {
      started.resolve();
      await gate.promise;
      await route.continue();
    },
    { times: 1 },
  );
  try {
    await page.goto("/");
    await started.promise;
    await page
      .locator(".hero-actions")
      .getByRole("link", { name: "Contact" })
      .click();
    await expect
      .poll(() =>
        page
          .locator(".board-poster")
          .evaluate((img) => (img as HTMLImageElement).currentSrc),
      )
      .toMatch(/rest-\d+\.webp$/);
    await expect(page.locator(".board-frame")).toBeInViewport({ ratio: 0.99 });
    await page
      .locator(".masthead nav")
      .getByRole("link", { name: "Projects" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Projects", exact: true }),
    ).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
    await page.locator("#contact").scrollIntoViewIfNeeded();
    await expect(page.locator(".email")).toBeInViewport();
  } finally {
    gate.resolve();
  }
  await page
    .locator(".masthead nav")
    .getByRole("link", { name: "Home" })
    .click();
  await expect(page.locator("[data-board]")).toHaveAttribute("data-live", "");
  expect(issues).toEqual([]);
});

test("sustained frame overruns step down to a static shot", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const native = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      native((t) => callback(t * 12));
  });
  await page.goto("/");
  const board = page.locator("[data-board]");
  await expect(board).toHaveAttribute("data-mode", "live");
  await page.evaluate(() => {
    let ticks = 0;
    const sweep = () => {
      scrollTo(0, 450 + 180 * Math.sin(++ticks / 35));
      if (
        ticks < 520 &&
        document.querySelector<HTMLElement>("[data-board]")!.dataset.mode ===
          "live"
      )
        requestAnimationFrame(sweep);
    };
    requestAnimationFrame(sweep);
  });
  await expect(board).toHaveAttribute("data-mode", "frame-budget", {
    timeout: 25_000,
  });
  await expect(page.locator(".board-poster")).toBeVisible();
});
