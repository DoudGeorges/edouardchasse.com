import { expect, test } from "@playwright/test";
import type { Locator } from "@playwright/test";
import sharp from "sharp";
import hardware from "../src/data/hardware.json" with { type: "json" };

// WebKit can defer document.fonts.ready until outstanding images finish. These
// screenshots deliberately sample the frame before the held image can finish.
const previousFontWait = process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY;
test.beforeAll(() => {
  process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = "1";
});
test.afterAll(() => {
  if (previousFontWait === undefined)
    delete process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY;
  else process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = previousFontWait;
});

async function expectBoardPreview(frame: Locator) {
  const region = await frame.evaluate(async (el) => {
    el.scrollIntoView({ block: "center", behavior: "instant" });
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const box = el.getBoundingClientRect();
    const left = Math.ceil(box.left),
      top = Math.ceil(box.top);
    return {
      left,
      top,
      width: Math.floor(box.right) - left,
      height: Math.floor(box.bottom) - top,
    };
  });
  // Capture the viewport directly while the new document still has an unfinished navigation.
  const screenshot = await frame.page().screenshot({ scale: "css" });
  const { data, info } = await sharp(screenshot)
    .extract(region)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const differsFromPaper = (offset: number) =>
    Math.max(
      Math.abs(data[offset]! - data[0]!),
      Math.abs(data[offset + 1]! - data[1]!),
      Math.abs(data[offset + 2]! - data[2]!),
    ) > 35;
  let topInk = 0,
    boardInk = 0;
  for (let y = 1; y < info.height * 0.7; y += 2) {
    for (let x = 1; x < info.width - 1; x += 2) {
      if (!differsFromPaper((y * info.width + x) * info.channels)) continue;
      if (y < info.height * 0.07) topInk++;
      if (y > info.height * 0.35) boardInk++;
    }
  }
  expect(topInk, "native fallback text in the clear top margin").toBe(0);
  expect(
    boardInk,
    "visible PCB hardware before the full image arrives",
  ).toBeGreaterThan(info.width * info.height * 0.008);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(
    "Projects to Home paints the PCB while its poster is pending or unavailable at " +
      viewport.width,
    async ({ page }) => {
      await page.setViewportSize(viewport);
      // Cover the moment before WebGL initialization and visitors who stay on the still.
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          type: string,
          ...args: unknown[]
        ) {
          return type.startsWith("webgl")
            ? null
            : Reflect.apply(getContext, this, [type, ...args]);
        } as typeof getContext;
      });
      const urls = /\/(overview|rest)-(640|1280)\.webp$/;
      let requested = false;
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(urls, async (route) => {
        requested = true;
        await pending;
        await route.fulfill({
          status: 200,
          contentType: "image/webp",
          body: Buffer.alloc(0),
        });
      });
      try {
        await page.goto("/projects/");
        const home = page
          .locator(".masthead nav")
          .getByRole("link", { name: "Home" });
        await home.evaluate((link) => (link as HTMLAnchorElement).click());
        await page.waitForURL((url) => url.pathname === "/", {
          waitUntil: "commit",
        });
        const frame = page.getByRole("img", {
          name: hardware.alt,
          exact: true,
        });
        const poster = frame.locator("img");
        await expect(frame).toBeVisible();
        await expect.poll(() => requested).toBe(true);
        expect(
          await frame.evaluate((el) => getComputedStyle(el).backgroundImage),
        ).toMatch(/^url\(["']?data:image\/webp;base64,/);
        await expect(poster).toHaveAttribute("alt", "");
        await expect(poster).toHaveCSS("opacity", "0");
        expect(
          await poster.evaluate((img: HTMLImageElement) => img.complete),
        ).toBe(false);
        await expectBoardPreview(frame);
        release();
        await expect
          .poll(() => poster.evaluate((img: HTMLImageElement) => img.complete))
          .toBe(true);
        expect(
          await poster.evaluate((img: HTMLImageElement) => img.naturalWidth),
        ).toBe(0);
        await expect(poster).toHaveCSS("opacity", "0");
        await expectBoardPreview(frame);
        await page.unroute(urls);
        await page.goto("/projects/");
        await home.click();
        await expect(poster).toHaveCSS("opacity", "1");
        expect(
          await poster.evaluate((img: HTMLImageElement) => img.naturalWidth),
        ).toBeGreaterThan(0);
        expect(new URL(page.url()).hash).toBe("");
      } finally {
        release();
      }
    },
  );
}
