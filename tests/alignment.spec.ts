import { expect, test } from "@playwright/test";
import sharp from "sharp";
import palette from "../src/styles/palette.json" with { type: "json" };

const portfolioRoutes = [
  "/",
  "/projects/",
  "/projects/chalkolate/",
  "/projects/cashflux/",
  "/projects/go-nogo/",
  "/projects/daybetter-leds/",
];

function alignment() {
  const rect = (selector: string) =>
    document.querySelector(selector)!.getBoundingClientRect();
  const board = rect(".board-figure"),
    frame = rect(".board-frame"),
    panel = rect(".home-section");
  const caption = rect(".board-caption a");
  const first = rect(".project-list-compact li:first-child"),
    second = rect(".project-list-compact li:nth-child(2)");
  const headingBottom = rect("#featured-title").bottom;
  const center = (innerHeight + rect(".masthead").bottom) / 2;
  return {
    heroCenter:
      (rect(".name-title").top +
        rect(".hero-actions").bottom -
        board.top -
        board.bottom) /
      2,
    featuredCenter:
      (rect("#featured-title").top + rect(".home-section > a").bottom) / 2 -
      center,
    boardCenter: (board.top + board.bottom) / 2 - center,
    footerClearance: rect("footer").top - innerHeight,
    centerDifference: (panel.top + panel.bottom - board.top - board.bottom) / 2,
    boardTop: board.top,
    captionCenter:
      (caption.left + caption.right - frame.left - frame.right) / 2,
    gaps: [
      first.top - headingBottom,
      second.top - first.bottom,
      rect(".home-section > a").top - second.bottom,
    ],
    groupHeight: panel.height,
    boardHeight: board.height,
    available: innerHeight - rect(".masthead").bottom,
    untilRelease: rect("[data-story]").bottom - rect("[data-stage]").bottom,
    y: scrollY,
    end: document.documentElement.scrollHeight - innerHeight,
    footerBottom: rect("footer").bottom - innerHeight,
    footerGap: rect("footer").top - board.bottom,
    navClearance: board.top - rect(".masthead").bottom,
  };
}

test("the hero centers on the PCB and both featured columns share their guides through the footer release", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "hardwareConcurrency", { value: 2 }),
  );
  let largestCaptionError = 0;
  for (const [width, height] of [
    [1024, 480],
    [1024, 600],
    [1024, 768],
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1500, 661],
    [1536, 864],
    [1600, 876],
    [1920, 1080],
    [2200, 520],
    [1080, 1100],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const initial = await page.evaluate(alignment);
    expect(
      Math.abs(initial.heroCenter),
      "hero center at " + width + " × " + height,
    ).toBeLessThan(1);
    await expect(page.locator(".home-section")).toHaveCSS(
      "border-top-width",
      "0px",
    );
    await page.locator(".hero-actions").getByText("Featured Projects").click();
    await expect
      .poll(() =>
        page
          .locator(".featured-chapter")
          .evaluate((el) =>
            Math.abs(
              el.getBoundingClientRect().top -
                document.querySelector(".masthead")!.getBoundingClientRect()
                  .bottom,
            ),
          ),
      )
      .toBeLessThan(1);
    const featured = await page.evaluate(alignment);
    expect(Math.abs(featured.featuredCenter)).toBeLessThan(1);
    expect(Math.abs(featured.boardCenter)).toBeLessThan(1);
    expect(featured.footerClearance).toBeGreaterThanOrEqual(7.5);
    const firstGreen = featured.y + featured.footerClearance;
    expect(Math.abs(firstGreen - initial.untilRelease)).toBeLessThan(1);
    expect(Math.min(...featured.gaps)).toBeGreaterThanOrEqual(23.5);
    expect(
      Math.max(...featured.gaps) - Math.min(...featured.gaps),
    ).toBeLessThan(1);
    if (width === 1440)
      expect(
        Math.abs(featured.groupHeight - featured.boardHeight),
      ).toBeGreaterThan(8);
    const revealLength = featured.end - firstGreen;
    for (const y of [
      featured.y,
      firstGreen - 1,
      firstGreen + 1,
      firstGreen + 0.25 * revealLength,
      firstGreen + 0.5 * revealLength,
      firstGreen + 0.75 * revealLength,
      featured.end,
    ]) {
      await page.evaluate(async (top) => {
        scrollTo(0, top);
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
      }, y);
      const sample = await page.evaluate(alignment);
      const released = Math.max(0, sample.y - firstGreen);
      const gapClosed = Math.min(
        sample.y - featured.y,
        featured.footerClearance,
      );
      expect(Math.abs(sample.centerDifference)).toBeLessThan(1);
      // Half of the visible footer height is also half the reduction in the paper's midpoint.
      expect(
        Math.abs(
          sample.footerGap - featured.footerGap + gapClosed + released / 2,
        ),
      ).toBeLessThan(1);
      expect(
        Math.abs(sample.boardTop - featured.boardTop + released / 2),
      ).toBeLessThan(1);
      expect(sample.end).toBe(featured.end);
      expect(sample.navClearance).toBeGreaterThanOrEqual(-1);
      largestCaptionError = Math.max(
        largestCaptionError,
        Math.abs(sample.captionCenter),
      );
    }
    await page.evaluate(() => scrollBy(0, innerHeight));
    const end = await page.evaluate(alignment);
    expect(Math.abs(end.y - featured.end)).toBeLessThan(1);
    expect(Math.abs(end.footerBottom)).toBeLessThan(1);
  }
  expect(largestCaptionError).toBeLessThan(1);
});

test("the featured reading group centers on stacked layouts and Contact reaches the end", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [568, 320],
    [844, 390],
    [820, 1180],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    await page.locator(".hero-actions").getByText("Featured Projects").click();
    const stop = await page.evaluate(alignment);
    if (stop.groupHeight <= stop.available)
      expect(
        Math.abs(stop.featuredCenter),
        width + " × " + height,
      ).toBeLessThan(1);
    else
      await expect(page.locator("#featured-title")).toBeInViewport({
        ratio: 1,
      });
    expect(Math.abs(stop.captionCenter)).toBeLessThan(1);
    expect(stop.footerClearance).toBeGreaterThan(8);
    await page.locator(".hero-actions").getByText("Contact").click();
    await expect(page.locator("footer")).toBeInViewport({ ratio: 0.99 });
    expect(
      await page.evaluate(() =>
        Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight),
      ),
    ).toBeLessThan(1);
    expect(new URL(page.url()).hash).toBe("");
  }
});

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(
    "Contact follows the same scroll path on every route at " + viewport.width,
    async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "hardwareConcurrency", { value: 2 }),
      );
      for (const motion of ["no-preference", "reduce"] as const) {
        await page.emulateMedia({ reducedMotion: motion });
        for (const path of portfolioRoutes) {
          await page.goto(path);
          const result = await page.evaluate(async () => {
            await document.fonts.ready;
            const doc = document.documentElement,
              footer = document.querySelector("footer")!;
            const main = document.querySelector("main")!,
              paper = main.querySelector(".page, .home-section")!;
            const header = document
              .querySelector(".masthead")!
              .getBoundingClientRect();
            const opening = footer.getBoundingClientRect(),
              height = doc.scrollHeight;
            const start = scrollY + opening.top - innerHeight,
              end = height - innerHeight;
            const animated =
              getComputedStyle(paper).animationName === "contact-reveal";
            const samples = [];
            for (const part of [0, 0.25, 0.5, 0.75, 1]) {
              scrollTo(0, start + (end - start) * part);
              await new Promise<void>((done) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => done()),
                ),
              );
              samples.push({
                y: scrollY,
                paper: paper.getBoundingClientRect().top,
                green: footer.getBoundingClientRect().top,
                height: doc.scrollHeight,
              });
            }
            const links = [...footer.querySelectorAll("a")];
            const reachable = links.every((link) => {
              const r = link.getBoundingClientRect();
              return (
                document
                  .elementFromPoint(
                    (r.left + r.right) / 2,
                    (r.top + r.bottom) / 2,
                  )
                  ?.closest("a") === link
              );
            });
            const lastLink = [...main.querySelectorAll("a")].at(-1)!;
            return {
              animated,
              start,
              initialY: opening.top,
              mainHeight: main.offsetHeight,
              available: innerHeight - header.height,
              end,
              height,
              samples,
              reachable,
              bottom: footer.getBoundingClientRect().bottom,
              linkClearance:
                footer.getBoundingClientRect().top -
                lastLink.getBoundingClientRect().bottom,
            };
          });
          expect(result.start, path).toBeGreaterThanOrEqual(-0.5);
          expect(result.initialY, path).toBeGreaterThanOrEqual(
            viewport.height - 0.5,
          );
          expect(result.mainHeight, path).toBeGreaterThanOrEqual(
            result.available - 1,
          );
          expect(result.animated, path).toBe(motion === "no-preference");
          const opening = result.samples[0]!;
          for (const sample of result.samples) {
            const travel = sample.y - opening.y;
            expect(sample.height, path).toBe(result.height);
            expect(
              Math.abs(opening.green - sample.green - travel),
              path,
            ).toBeLessThan(1);
            expect(
              Math.abs(
                opening.paper -
                  sample.paper -
                  travel * (result.animated ? 0.5 : 1),
              ),
              path,
            ).toBeLessThan(1.5);
          }
          expect(
            Math.abs(result.samples.at(-1)!.y - result.end),
            path,
          ).toBeLessThan(1);
          expect(Math.abs(result.bottom - viewport.height), path).toBeLessThan(
            1,
          );
          expect(result.reachable, path).toBe(true);
          expect(result.linkClearance, path).toBeGreaterThan(0);
        }
      }
    },
  );
}

for (const [orientation, viewport, insets] of [
  [
    "portrait",
    { width: 428, height: 926 },
    { top: 47, right: 0, bottom: 34, left: 0 },
  ],
  [
    "landscape",
    { width: 926, height: 428 },
    { top: 0, right: 47, bottom: 21, left: 47 },
  ],
] as const) {
  test(
    "Contact paints through the phone safe areas in " + orientation,
    async ({ browser, browserName, baseURL }) => {
      const context = await browser.newContext({
        baseURL,
        viewport,
        screen: viewport,
        hasTouch: true,
        isMobile: browserName !== "firefox",
        deviceScaleFactor: 1,
      });
      try {
        const page = await context.newPage();
        const issues: string[] = [];
        page.on("pageerror", (error) => issues.push(error.message));
        page.on("console", (message) => {
          if (["error", "warning"].includes(message.type()))
            issues.push(message.text());
        });
        if (browserName === "chromium") {
          const session = await context.newCDPSession(page);
          await session.send("Emulation.setSafeAreaInsetsOverride", { insets });
        } else {
          // Desktop WebKit and Gecko lack a native display cutout. Supply the
          // device's CSS environment values while exercising the production rules.
          await page.route("**/*.css", async (route) => {
            const response = await route.fetch();
            const body = (await response.text()).replace(
              /env\(safe-area-inset-(top|right|bottom|left)(?:,[^)]*)?\)/g,
              (_, side: keyof typeof insets) => insets[side] + "px",
            );
            await route.fulfill({ response, body });
          });
        }

        const theme = page.locator('meta[name="theme-color"][media]');
        const green = Buffer.from(palette.green.slice(1), "hex");
        for (const path of [
          ...portfolioRoutes,
          "/404.html",
          "/shh/",
          "/featured-projects/",
          "/contact/",
        ]) {
          await page.goto(path);
          await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
            "content",
            /viewport-fit=cover/,
          );
          await page.evaluate(() => document.fonts.ready);
          await page.evaluate(() =>
            scrollTo(0, document.documentElement.scrollHeight),
          );
          await expect(theme).toHaveAttribute("content", palette.green);
          const layout = await page.evaluate(() => {
            const rect = (selector: string) =>
              document.querySelector(selector)!.getBoundingClientRect();
            const css = (selector: string) =>
              getComputedStyle(document.querySelector(selector)!);
            const footer = rect("footer"),
              row = rect(".contact-secondary");
            return {
              left: footer.left,
              right: footer.right,
              top: footer.top,
              bottom: footer.bottom,
              width: document.documentElement.scrollWidth,
              leftInset: row.left,
              rightInset: innerWidth - row.right,
              navLeft: rect(".wordmark").left,
              navRight: innerWidth - rect(".masthead nav").right,
              topSafe: parseFloat(css(".masthead").paddingTop),
              bottomSafe:
                parseFloat(css(".contact-inner").paddingBottom) -
                parseFloat(css(".contact-inner").paddingTop),
              canvasColor: css("html").backgroundColor,
              footerColor: css("footer").backgroundColor,
            };
          });
          expect(layout.width, path).toBe(viewport.width);
          expect(layout.left, path).toBe(0);
          expect(layout.right, path).toBe(viewport.width);
          expect(Math.abs(layout.bottom - viewport.height), path).toBeLessThan(
            1,
          );
          const gutter = orientation === "portrait" ? 16 : 32;
          expect(layout.leftInset, path).toBeCloseTo(layout.navLeft, 2);
          expect(layout.rightInset, path).toBeCloseTo(layout.navRight, 2);
          expect(layout.leftInset, path).toBeCloseTo(gutter + insets.left, 2);
          expect(layout.rightInset, path).toBeCloseTo(gutter + insets.right, 2);
          expect(layout.topSafe, path).toBe(insets.top);
          expect(layout.bottomSafe, path).toBe(insets.bottom);
          expect(layout.canvasColor, path).toBe(layout.footerColor);
          const pixels = await sharp(await page.screenshot())
            .removeAlpha()
            .raw()
            .toBuffer();
          for (const y of [
            Math.ceil((layout.top + layout.bottom) / 2),
            viewport.height - 1,
          ]) {
            for (const x of [0, viewport.width - 1]) {
              const offset = (y * viewport.width + x) * 3;
              expect(pixels.subarray(offset, offset + 3), path).toEqual(green);
            }
          }
          await page.evaluate(() => scrollTo(0, 0));
          await expect(theme).toHaveAttribute("content", palette.paper);
        }
        expect(issues).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
}
