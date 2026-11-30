import { test, expect, chromium } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";

async function measureScroll({
  duration,
  footerOnly,
}: {
  duration: number;
  footerOnly: boolean;
}) {
  const end = document.documentElement.scrollHeight - innerHeight;
  const from = footerOnly
    ? Math.max(0, end - document.querySelector("footer")!.offsetHeight)
    : 0;
  const intervals: number[] = [];
  scrollTo(0, from);
  await new Promise<void>((resolve) => {
    let start = 0,
      previous = 0;
    function advance(now: number) {
      if (!start) start = now;
      const elapsed = now - start;
      if (previous && (footerOnly || elapsed > 350))
        intervals.push(now - previous);
      previous = now;
      scrollTo(0, from + (end - from) * Math.min(1, elapsed / duration));
      if (elapsed < duration) requestAnimationFrame(advance);
      else resolve();
    }
    requestAnimationFrame(advance);
  });
  intervals.sort((a, b) => a - b);
  const quantile = (fraction: number) =>
    intervals[Math.floor((intervals.length - 1) * fraction)]!;
  return {
    frames: intervals.length,
    medianMs: quantile(0.5),
    p95Ms: quantile(0.95),
    p99Ms: quantile(0.99),
    worstMs: intervals.at(-1)!,
    meanFps: (1000 * intervals.length) / intervals.reduce((a, b) => a + b, 0),
  };
}

test("measure cold mobile navigation and the desktop camera path", async ({
  page,
  baseURL,
  browser,
}, info) => {
  test.setTimeout(150_000);
  const reportDir = path.resolve(".cache/performance");
  await mkdir(reportDir, { recursive: true });
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  await mobile.goto(baseURL!);
  await mobile.waitForLoadState("networkidle");
  const coldKiB = await mobile.evaluate(
    () =>
      performance
        .getEntriesByType("resource")
        .concat(performance.getEntriesByType("navigation"))
        .reduce(
          (n, entry) => n + (entry as PerformanceResourceTiming).transferSize,
          0,
        ) / 1024,
  );
  await mobile.screenshot({
    path: path.join(reportDir, "mobile.png"),
    fullPage: true,
  });
  await mobile.close();
  expect(coldKiB).toBeLessThan(220);
  await page.goto("/");
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "live",
  );
  await page.screenshot({ path: path.join(reportDir, "desktop.png") });
  const adapter = await page.locator("canvas").evaluate((canvas) => {
    const gl = (canvas as HTMLCanvasElement).getContext("webgl2")!;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return info
      ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
      : "unidentified WebGL 2 adapter";
  });
  const stats = await page.evaluate(measureScroll, {
    duration: 8000,
    footerOnly: false,
  });
  await expect(page.locator("[data-board]")).toHaveAttribute(
    "data-mode",
    "live",
  );
  expect(stats.meanFps).toBeGreaterThanOrEqual(58);
  expect(stats.p95Ms, "95th-percentile desktop frame interval").toBeLessThan(
    20,
  );
  const report = path.join(reportDir, "lighthouse.json");
  await promisify(execFile)(
    process.execPath,
    [
      "node_modules/lighthouse/cli/index.js",
      baseURL!,
      "--quiet",
      "--output=json",
      "--output-path=" + report,
      "--only-categories=performance,accessibility",
      "--blocked-url-patterns=*/stats/*",
      "--blocked-url-patterns=*://stats.edouardchasse.com/*",
      "--chrome-flags=--headless --no-first-run --disable-extensions",
    ],
    {
      env: { ...process.env, CHROME_PATH: chromium.executablePath() },
      timeout: 90_000,
    },
  );
  const lh = JSON.parse(await readFile(report, "utf8"));
  const summary = {
    adapter,
    coldKiB,
    ...stats,
    mobile: {
      performance: lh.categories.performance.score * 100,
      accessibility: lh.categories.accessibility.score * 100,
      lcpMs: lh.audits["largest-contentful-paint"].numericValue,
      cls: lh.audits["cumulative-layout-shift"].numericValue,
      tbtMs: lh.audits["total-blocking-time"].numericValue,
    },
  };
  await writeFile(
    path.join(reportDir, "summary.json"),
    JSON.stringify(summary, null, 2),
  );
  await info.attach("measurements", {
    body: JSON.stringify(summary),
    contentType: "application/json",
  });
  console.log(JSON.stringify(summary));
  expect(summary.mobile.performance).toBeGreaterThanOrEqual(90);
  expect(summary.mobile.accessibility).toBe(100);
  expect(summary.mobile.lcpMs).toBeLessThan(2500);
  expect(summary.mobile.cls).toBe(0);
});

test("measure the Contact reveal on Home and every project route", async ({
  page,
}, info) => {
  const issues: string[] = [];
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()))
      issues.push(message.text());
  });
  await page.goto("/projects/");
  const articles = await page
    .locator(".item-title a")
    .evaluateAll((links) =>
      links.map((a) => (a as HTMLAnchorElement).pathname),
    );
  const samples = [];
  for (const url of ["/", "/projects/", ...articles]) {
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    if (url === "/")
      await expect(page.locator("[data-board]")).toHaveAttribute(
        "data-mode",
        "live",
      );
    const stats = await page.evaluate(measureScroll, {
      duration: 1000,
      footerOnly: true,
    });
    samples.push({ url, ...stats });
    expect(stats.p95Ms, url).toBeLessThan(20);
    expect(stats.meanFps, url).toBeGreaterThanOrEqual(58);
  }
  expect(issues).toEqual([]);
  await info.attach("contact-reveal", {
    body: JSON.stringify(samples),
    contentType: "application/json",
  });
  console.log("Contact reveal across routes", {
    slowestMeanFps: Math.round(Math.min(...samples.map((s) => s.meanFps))),
    longestP95Ms: Number(Math.max(...samples.map((s) => s.p95Ms)).toFixed(1)),
  });
});
