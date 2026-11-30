import { expect, test } from "@playwright/test";
import { mock } from "node:test";
import worker from "../src/worker";

const trackerRoute = /\/(?:stats\/)?(?:script\.js|api\/send)(?:[?#]|$)/;

test("portfolio pages keep the UTM parameters supplied in a link", async ({ page, baseURL }) => {
  await page.route(trackerRoute, route => route.fulfill({ status: 204 }));
  const url = new URL("/projects/chalkolate/?utm_source=github&utm_content=readme&view=detail", baseURL);
  await page.goto(url.href);
  await expect(page).toHaveURL(url.href);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chalkolate");
  await expect(page.getByRole("link", { name: "View GitHub" })).toHaveAttribute("data-umami-event-project", "chalkolate");
});

test("opening the opt-out page excludes this browser before tracking", async ({ page, baseURL }) => {
  const trackerRequests: string[] = [];
  await page.route(trackerRoute, async (route) => {
    trackerRequests.push(route.request().url());
    await route.fulfill({ status: 204 });
  });

  await page.goto("/shh");
  await expect(page).toHaveURL(/\/shh\/$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.locator("html[data-analytics-script], html[data-analytics-website]")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main Navigation" }).getByRole("link")).toHaveText(["Home", "Projects"]);
  const contactLinks = page.getByRole("contentinfo", { name: "Contact" }).getByRole("link");
  await expect(contactLinks).toHaveText([/@/, "GitHub", "LinkedIn"]);
  await expect(page.locator(".status-label")).toHaveText("Off");
  await expect(page.getByRole("status")).toContainText("are excluded in this browser");
  await page.getByRole("link", { name: "Return Home" }).click();
  await expect(page).toHaveURL(new URL("/", baseURL).href);
  expect(await page.evaluate(() => localStorage.getItem("umami.disabled"))).toBe("1");
  expect(trackerRequests).toEqual([]);
});

test("the opt-out page reports when the preference cannot be saved", async ({ page }) => {
  await page.route(trackerRoute, (route) => route.fulfill({ status: 204 }));
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() { throw new DOMException("Storage is blocked", "SecurityError"); },
    });
  });
  await page.goto("/shh/");
  await expect(page.locator(".status-label")).toHaveText("Retry");
  await expect(page.getByRole("status")).toContainText("could not save");
});

test("only the production portfolio forwards collection requests", async () => {
  const upstream = mock.method(globalThis, "fetch", async () => new Response(null, { status: 202 }));
  const env = { ASSETS: { fetch: async () => new Response(null, { status: 404 }) } };
  const send = (origin: string) => worker.fetch(
    new Request(origin + "/stats/api/send", { method: "POST", body: "{}" }), env,
  );
  try {
    for (const origin of ["http://127.0.0.1:8790", "https://preview.workers.dev"]) {
      expect((await send(origin)).status).toBe(204);
    }
    expect(upstream.mock.callCount()).toBe(0);
    expect((await send("https://edouardchasse.com")).status).toBe(202);
    expect(upstream.mock.callCount()).toBe(1);
    expect(String(upstream.mock.calls[0]!.arguments[0])).toBe("https://stats.edouardchasse.com/api/send");
  } finally {
    upstream.mock.restore();
  }
});
