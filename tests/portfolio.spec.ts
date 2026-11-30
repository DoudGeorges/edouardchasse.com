import { expect, test, type Locator } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import assets from "../src/scene/assets.json" with { type: "json" };
import model from "../src/scene/model.json" with { type: "json" };
import studio from "../src/scene/studio.json" with { type: "json" };
import palette from "../src/styles/palette.json" with { type: "json" };

declare global {
  interface Window {
    portfolioShift?: number;
    sectionPositions: number[];
  }
}

const projects = [
  [
    "chalkolate",
    "Chalkolate",
    "McGill CodeJam 16",
    ["View Devpost", "https://devpost.com/software/chalkolate", "project-devpost"],
  ],
  [
    "cashflux",
    "CashFlux",
    "MPC Hacks",
    ["View Devpost", "https://devpost.com/software/mpc-hacks-2026", "project-devpost"],
  ],
  [
    "go-nogo",
    "Music and Inhibitory Control Study",
    "Dawson College",
    [
      "View Paper",
      "https://github.com/DoudGeorges/go-nogo/blob/main/paper.pdf",
      "project-paper",
    ],
  ],
  ["daybetter-leds", "DayBetter BLE Controller", "Independent"],
] as const;
const projectDates = [
  "November 2026",
  "May 2026",
  "March 2026 to June 2026",
  "May 2026",
];
const projectMonths = [
  ["2026-11"],
  ["2026-05"],
  ["2026-03", "2026-06"],
  ["2026-05"],
];
const toolsByProject = [
  "OpenCV, Python, Gemini",
  "Python, Gemini, Flask",
  "Muse EEG, Python, PsychoPy",
  "Bluetooth Low Energy, Raspberry Pi, Python",
];
const routes = [
  ["/", "Édouard Chassé"],
  ["/projects/", "Projects"],
  ...projects.map(([slug, title]) => ["/projects/" + slug + "/", title]),
] as const;

test("every document declares the same decodable browser and touch icons", async ({
  page,
  request,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const icons = [
    ["icon", "/icons/pcb-board.png", "512x512"],
    ["icon", "/icons/pcb-board-32.png", "32x32"],
    ["apple-touch-icon", "/icons/pcb-board-touch.png", "180x180"],
  ] as const;
  for (const path of [
    ...routes.map(([url]) => url!),
    "/featured-projects/",
    "/contact/",
    "/unknown-icon-test/",
  ]) {
    await page.goto(path);
    await expect(
      page.locator('head link[rel~="icon"], head link[rel="apple-touch-icon"]'),
    ).toHaveCount(icons.length);
    for (const [rel, href, sizes] of icons) {
      await expect(
        page.locator(`head link[rel="${rel}"][href="${href}"]`),
      ).toHaveAttribute("sizes", sizes);
    }
  }
  for (const [, href, sizes] of [
    ...icons,
    ["implicit", "/favicon.ico", "16x16 32x32 48x48"] as const,
  ]) {
    const asset = await request.get(href);
    expect(asset.status()).toBe(200);
    expect(asset.headers()["content-type"]).toMatch(/^image\//);
    const size = await page.evaluate(async (href) => {
      const image = new Image();
      image.src = href;
      await image.decode();
      return image.naturalWidth + "x" + image.naturalHeight;
    }, href);
    expect(sizes.split(" ")).toContain(size);
  }
});

test("every page has accessible navigation, consistent titles and reachable assets", async ({
  page,
  request,
}) => {
  const issues: string[] = [];
  const local = new Set<string>();
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (msg) => {
    if (["warning", "error"].includes(msg.type())) issues.push(msg.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      issues.push(response.status() + " " + response.url());
  });
  await page.addInitScript(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes("layout-shift"))
      return;
    window.portfolioShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.portfolioShift! += (
          entry as PerformanceEntry & { value: number }
        ).value;
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [url, title] of routes) {
    expect((await page.goto(url!))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(title!);
    await expect(page).toHaveTitle(
      url === "/" ? "Édouard Chassé" : title + " · Édouard Chassé",
    );
    const canonical = new URL(url!, "https://edouardchasse.com").href;
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      canonical,
    );
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      "content",
      canonical,
    );
    const previewImage = await page
      .locator('meta[property="og:image"]')
      .getAttribute("content");
    expect((await request.get(new URL(previewImage!).pathname)).status()).toBe(
      200,
    );
    const navigation = page.getByRole("navigation", {
      name: "Main Navigation",
    });
    await expect(navigation.getByRole("link")).toHaveText(["Home", "Projects"]);
    await expect(page.locator('a[href*="#"]')).toHaveCount(0);
    const copy = [
      await page.locator("body").innerText(),
      await page.title(),
      ...(await page
        .locator("meta[content]")
        .evaluateAll((tags) =>
          tags.map((tag) => tag.getAttribute("content") ?? ""),
        )),
    ].join(" ");
    expect(copy).not.toMatch(/[\u2013\u2014\u2192\u2197]/u);
    await expect(
      page.locator(
        '#contact button, #contact img, a[href="/credits/"], #about',
      ),
    ).toHaveCount(0);
    await expect(page.locator(".copyright")).toContainText("Édouard Chassé");
    expect(
      await page.locator("h1,h2,h3,figcaption h2").allTextContents(),
    ).not.toContainEqual(expect.stringMatching(/\.$/));
    if (url!.startsWith("/projects/")) {
      const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
      await expect(crumbs.getByRole("link")).toHaveText(
        url === "/projects/" ? ["Home"] : ["Home", "Projects"],
      );
      await expect(crumbs.locator('[aria-current="page"]')).toHaveText(title!);
      await expect(crumbs.locator("li > [aria-hidden]")).toHaveText(
        url === "/projects/" ? ["/"] : ["/", "/"],
      );
      await expect(crumbs.getByRole("link", { name: "Home" })).toHaveAttribute(
        "href",
        "/",
      );
    }
    if (url!.startsWith("/projects/") && url !== "/projects/") {
      await expect(page.locator('meta[property="og:type"]')).toHaveAttribute(
        "content",
        "article",
      );
      const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
      await expect(
        crumbs.getByRole("link", { name: "Projects", exact: true }),
      ).toHaveAttribute("href", "/projects/");
      await expect(page.locator(".prose h2")).toHaveText([
        "Approach",
        "Outcome",
      ]);
      const recognized = url !== "/projects/daybetter-leds/";
      await expect(page.locator(".case-details dt")).toHaveText([
        "Context",
        "Date",
        ...(recognized ? ["Recognition"] : []),
        "Tools",
      ]);
      await expect(page.locator(".case-details > :last-child")).toHaveClass(
        /project-links/,
      );
      await expect(
        page.getByRole("link", { name: "All Projects", exact: true }),
      ).toHaveCount(0);
      if (url === "/projects/go-nogo/") {
        await expect(
          page
            .locator(".case-facts dt")
            .filter({ hasText: "Recognition" })
            .locator("+ dd"),
        ).toHaveText(
          "Selected for and presented at the 2026 SALTISE Conference",
        );
      }
      await expect(page.locator(".case-facts .inline-separator")).toHaveCount(
        0,
      );
      await expect(
        page.locator(
          "article figure, .case-heading .project-meta, .case-heading .project-links",
        ),
      ).toHaveCount(0);
      await expect(page.locator(".case-heading h1 + .lead")).toBeVisible();
    }
    const links = await page
      .locator("a[href]")
      .evaluateAll((items) =>
        items
          .map((a) => (a as HTMLAnchorElement).href)
          .filter((href) => new URL(href).origin === location.origin),
      );
    for (const link of links) local.add(link);
    const report = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      report.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      url,
    ).toEqual([]);
    await page.locator("#contact").scrollIntoViewIfNeeded();
    await page.waitForFunction(() =>
      Array.from(document.images).every(
        (img) => img.complete && img.naturalWidth > 0,
      ),
    );
    const shift = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      return window.portfolioShift;
    });
    if (shift !== undefined) expect(shift, "layout shift on " + url).toBe(0);
  }
  for (const href of local) {
    const url = new URL(href);
    expect((await request.get(url.pathname)).status(), href).toBe(200);
    if (url.hash) {
      await page.goto(url.pathname);
      await expect(page.locator(url.hash)).toHaveCount(1);
    }
  }
  expect(issues).toEqual([]);
});

test("home, the complete index, project details and contact form one navigation path", async ({
  page,
}) => {
  async function expectResources(
    scope: Locator,
    project: (typeof projects)[number],
  ) {
    const [slug, , , evidence] = project;
    const expected = [
      ["View GitHub", "https://github.com/DoudGeorges/" + slug, "project-github"],
      ...(evidence ? [evidence] : []),
    ] as const;
    const links = scope.locator(".project-links a");
    await expect(scope.locator(".project-links .inline-separator")).toHaveCount(
      expected.length - 1,
    );
    await expect(links).toHaveText(expected.map(([label]) => label));
    for (const [index, [, href, event]] of expected.entries()) {
      await expect(links.nth(index)).toHaveAttribute("href", href);
      await expect(links.nth(index)).toHaveAttribute("data-umami-event", event);
    }
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const featured = page.getByRole("region", { name: "Featured Projects" });
  await expect(featured.locator(".project-context")).toHaveText(
    projects.slice(0, 2).map((project) => project[2]),
  );
  await expect(featured.locator(".date-value")).toHaveText(
    projectDates.slice(0, 2),
  );
  await expect(featured.locator(".item-title")).toHaveText(
    projects.slice(0, 2).map((project) => project[1]),
  );
  await expect(featured.locator(".project-row a")).toHaveText([
    "Chalkolate",
    "CashFlux",
  ]);
  await expect(featured.locator(".project-summary").first()).toContainText(
    'Winner of the "Undo Button" theme at McGill CodeJam 16',
  );
  await expect(featured.locator(".project-summary").last()).toContainText(
    "Winner of Best Use of ElevenLabs and second place in the Brim Financial Challenge at MPC Hacks 2026",
  );
  await page
    .getByRole("link", { name: "Featured Projects", exact: true })
    .click();
  await expect(featured).toBeFocused();
  await expect(
    page.getByRole("heading", { name: "Featured Projects" }),
  ).toBeInViewport();
  expect(new URL(page.url()).hash).toBe("");
  await featured.getByRole("link", { name: "All Projects" }).click();
  await expect(page.locator(".item-title")).toHaveText(
    projects.map((project) => project[1]),
  );
  await expect(page.locator(".index-heading > *")).toHaveText(["Projects"]);
  await expect(page.locator(".project-context")).toHaveText(
    projects.map((project) => project[2]),
  );
  await expect(page.locator(".date-value")).toHaveText(projectDates);
  const indexCrumb = await page.locator(".crumbs").boundingBox();
  for (const [i, project] of projects.entries()) {
    const [slug, title, context] = project;
    const list = page
      .locator(".project-row")
      .filter({ has: page.getByRole("link", { name: title, exact: true }) });
    await expectResources(list.locator(".project-description"), project);
    await expect(
      list.locator(".project-summary + .project-links"),
    ).toBeVisible();
    await page.getByRole("link", { name: title, exact: true }).click();
    await expect(page).toHaveURL(new RegExp("/projects/" + slug + "/$"));
    await expect(page.locator(".case-details .project-context")).toHaveText(
      context,
    );
    await expect(page.locator(".case-details .date-value")).toHaveText(
      projectDates[i]!,
    );
    await expect(page.locator(".case-facts dd").last()).toHaveText(
      toolsByProject[i]!,
    );
    expect(
      await page
        .locator(".date-value time")
        .evaluateAll((times) =>
          times.map((time) => time.getAttribute("datetime")),
        ),
    ).toEqual(projectMonths[i]);
    const crumb = await page.locator(".crumbs").boundingBox();
    expect([crumb!.x, crumb!.y]).toEqual([indexCrumb!.x, indexCrumb!.y]);
    await expectResources(page.locator(".case-details"), project);
    await page
      .getByRole("navigation", { name: "Breadcrumb" })
      .getByRole("link", { name: "Projects", exact: true })
      .click();
  }
  await page
    .locator(".masthead nav")
    .getByRole("link", { name: "Home" })
    .click();
  await page
    .locator(".hero-actions")
    .getByRole("link", { name: "Contact" })
    .click();
  await expect(page.locator("#contact")).toBeInViewport();
  const contacts = [
    ["edouard.chasse@gmail.com", "mailto:edouard.chasse@gmail.com", "contact-email"],
    ["GitHub", "https://github.com/DoudGeorges", "contact-github"],
    ["LinkedIn", "https://www.linkedin.com/in/edouardchasse/", "contact-linkedin"],
  ] as const;
  for (const [name, href, event] of contacts) {
    const link = page.locator("#contact").getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", href);
    await expect(link).toHaveAttribute("data-umami-event", event);
  }
});

test("project metadata has equal space around the dot and cards share a title gap", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    let titleGap: number | undefined;
    for (const [url] of routes) {
      await page.goto(url!);
      const measurements = await page
        .locator(".inline-group:has(.inline-separator)")
        .evaluateAll((items) =>
          items.map((item) => {
            const separator = item.querySelector(".inline-separator")!,
              dot = separator.getBoundingClientRect();
            const title = item.parentElement!.querySelector(".item-title");
            return {
              before:
                dot.left -
                separator.previousElementSibling!.getBoundingClientRect().right,
              after:
                separator.nextElementSibling!.getBoundingClientRect().left -
                dot.right,
              titleGap: title
                ? item.getBoundingClientRect().top -
                  title.getBoundingClientRect().bottom
                : undefined,
            };
          }),
        );
      for (const m of measurements) {
        expect(m.before).toBeGreaterThanOrEqual(7.5);
        expect(Math.abs(m.before - m.after)).toBeLessThan(1);
        if (m.titleGap !== undefined) {
          titleGap ??= m.titleGap;
          expect(m.titleGap).toBeGreaterThanOrEqual(7.5);
          expect(m.titleGap).toBeCloseTo(titleGap, 1);
        }
      }
    }
  }
});

test("type roles and the interface palette agree across routes and breakpoints", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const roles = {
    display: ".display-title, .status-label",
    section: ".section-title",
    item: ".item-title, .prose h2",
    lead: ".lead, .hero-intro, .wordmark, .email",
    body: "body, .project-summary, .prose p, .case-facts dd",
    meta: ".crumbs, .project-meta, .primary-action, .text-link, .board-caption, .masthead nav, .copyright",
  };
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
    { width: 1080, height: 1400 },
  ]) {
    await page.setViewportSize(viewport);
    for (const url of [...routes.map(([route]) => route!), "/404.html", "/shh/"]) {
      await page.goto(url);
      const mismatches = await page.evaluate(
        ({ roles, palette }) => {
          const reference = document.createElement("span");
          reference.hidden = true;
          document.body.append(reference);
          const expected = getComputedStyle(reference);
          const issues: string[] = [];
          for (const [role, selectors] of Object.entries(roles)) {
            reference.style.fontSize = "var(--type-" + role + ")";
            for (const element of document.querySelectorAll(selectors)) {
              if (getComputedStyle(element).fontSize !== expected.fontSize)
                issues.push(role + ": " + element.className);
            }
          }
          const allowed = new Set(["rgba(0, 0, 0, 0)"]);
          for (const color of Object.values(palette)) {
            reference.style.color = color;
            allowed.add(expected.color);
          }
          reference.remove();
          for (const element of document.querySelectorAll<HTMLElement>(
            "html, body, .masthead *, main *, footer *",
          )) {
            const style = getComputedStyle(element);
            for (const value of [style.color, style.backgroundColor]) {
              if (!allowed.has(value))
                issues.push(element.tagName + ": " + value);
            }
          }
          return issues;
        },
        { roles, palette },
      );
      expect(mismatches, url + " at " + viewport.width).toEqual([]);
      const footerEnd = await page
        .locator("footer")
        .evaluate(
          (footer) =>
            footer.getBoundingClientRect().bottom +
            scrollY -
            document.documentElement.scrollHeight,
        );
      expect(
        Math.abs(footerEnd),
        url + " footer at " + viewport.height,
      ).toBeLessThan(1);
    }
  }
});

test("the hero scrolls to distinct sections without adding to the address or browser history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?visit=scroll");
  await page.evaluate(() => document.fonts.ready);
  const cleanUrl = page.url();
  const length = await page.evaluate(() => {
    window.sectionPositions = [];
    addEventListener("scroll", () => window.sectionPositions.push(scrollY), {
      passive: true,
    });
    return history.length;
  });
  const featuredY = await page
    .locator("#featured-projects")
    .evaluate(
      (section) =>
        section.getBoundingClientRect().top +
        scrollY -
        parseFloat(
          getComputedStyle(document.documentElement).scrollPaddingTop,
        ) -
        parseFloat(getComputedStyle(section).scrollMarginTop),
    );
  const bottom = await page.evaluate(
    () => document.documentElement.scrollHeight - innerHeight,
  );
  const footer = await page.locator("footer").boundingBox();
  const clearance =
    footer!.y - featuredY - (await page.evaluate(() => innerHeight));
  expect(clearance).toBeGreaterThan(8);
  expect(bottom - featuredY).toBeCloseTo(footer!.height + clearance, 0);
  const hero = page.locator(".hero-actions");
  await expect(hero.getByRole("link")).toHaveText([
    "Featured Projects",
    "Contact",
  ]);
  for (const [link, offset, focusId] of [
    [
      hero.getByRole("link", { name: "Featured Projects" }),
      featuredY,
      "featured-projects",
    ],
    [
      page.locator(".masthead nav").getByRole("link", { name: "Home" }),
      0,
      "top",
    ],
    [hero.getByRole("link", { name: "Contact" }), bottom, "contact"],
  ] as const) {
    await page.evaluate(() => {
      window.sectionPositions.length = 0;
    });
    await link.click();
    await expect
      .poll(() => page.evaluate((y) => Math.abs(scrollY - y), offset))
      .toBeLessThan(1);
    const state = await page.evaluate(() => ({
      focused: document.activeElement?.id,
      count: new Set(window.sectionPositions).size,
      history: history.length,
    }));
    expect(state.focused).toBe(focusId);
    expect(state.count).toBeGreaterThan(1);
    expect(state.history).toBe(length);
    expect(page.url()).toBe(cleanUrl);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?visit=scroll#contact");
  await expect(page.locator("#contact")).toBeInViewport({ ratio: 0.99 });
  await expect(page).toHaveURL(cleanUrl);
  const snappedToTop = await page.locator(".wordmark").evaluate((link) => {
    (link as HTMLAnchorElement).click();
    return scrollY;
  });
  expect(snappedToTop).toBe(0);
  expect(page.url()).toBe(cleanUrl);
});

test("a wheel gesture can settle at Featured Projects or continue to Contact without taking focus", async ({
  page,
}) => {
  await page.goto("/");
  const target = await page
    .locator(".hero")
    .evaluate((el) => el.getBoundingClientRect().height);
  const focused = await page.evaluate(() => document.activeElement?.id);
  await page.mouse.wheel(0, Math.round(target) - 35);
  await expect
    .poll(() => page.evaluate((y) => Math.abs(scrollY - y), target))
    .toBeLessThan(1);
  expect(await page.evaluate(() => document.activeElement?.id)).toBe(focused);
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 30);
  await expect
    .poll(() => page.evaluate(() => scrollY))
    .toBeGreaterThan(before + 10);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(before + 10);
  await page.mouse.wheel(0, 1200);
  await expect
    .poll(() =>
      page.evaluate(() =>
        Math.abs(scrollY + innerHeight - document.documentElement.scrollHeight),
      ),
    )
    .toBeLessThan(1);
  expect(new URL(page.url()).hash).toBe("");
});

test("manual input interrupts section scrolling and a new tab opens at the intended section", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const contact = page
    .locator(".hero-actions")
    .getByRole("link", { name: "Contact" });
  await contact.click();
  await page.waitForFunction(
    () =>
      scrollY > 20 &&
      scrollY < document.documentElement.scrollHeight - innerHeight - 50,
  );
  await page.keyboard.press("Escape");
  const stoppedAt = await page.evaluate(() => scrollY);
  await page.waitForTimeout(900);
  expect(await page.evaluate(() => scrollY)).toBe(stoppedAt);
  expect(new URL(page.url()).hash).toBe("");
  const opened = context.waitForEvent("page");
  await contact.click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;
  try {
    await expect(tab).toHaveURL(/\/contact\/$/);
    await expect(tab.locator("#contact")).toBeInViewport({ ratio: 0.99 });
    await expect(tab.locator(".board-frame")).toBeInViewport({ ratio: 0.99 });
  } finally {
    await tab.close();
  }
});

test("the shared headings, undivided featured rows and text-only footer use the intended styles", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/#contact");
  await expect(page.locator(".board-caption")).toHaveText("Placeholder");
  await expect(page.locator(".board-caption a")).toHaveAttribute(
    "href",
    "https://mjbots.com/products/moteus-c1",
  );
  for (const selector of [
    ".wordmark",
    ".name-title",
    ".masthead nav a",
    ".board-canvas",
    ".board-poster",
    "#contact-heading",
    ".copyright",
    ".item-title a",
  ]) {
    expect(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).userSelect),
    ).toBe("none");
  }
  for (const selector of [
    ".wordmark",
    ".masthead nav a",
    ".board-poster",
    ".board-canvas",
  ]) {
    await expect(page.locator(selector).first()).toHaveAttribute(
      "draggable",
      "false",
    );
  }
  for (const selector of [".email", ".project-summary", ".social-links a"]) {
    expect(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).userSelect),
    ).toBe("text");
  }
  await expect(page.locator("#contact address a")).toHaveText([
    "edouard.chasse@gmail.com",
    "GitHub",
    "LinkedIn",
  ]);
  expect(
    await page
      .locator("#contact a")
      .evaluateAll((links) =>
        links.map((el) => getComputedStyle(el).textDecorationLine),
      ),
  ).toEqual(["underline", "underline", "underline"]);
  expect(
    await page.locator("#contact, #contact *:not(a)").evaluateAll((elements) =>
      elements.every((el) => {
        const style = getComputedStyle(el);
        return (
          style.borderTopWidth === "0px" &&
          style.borderBottomWidth === "0px" &&
          style.textDecorationLine === "none"
        );
      }),
    ),
  ).toBe(true);
  await expect(page.locator("#contact-heading")).toHaveCSS(
    "font-style",
    "normal",
  );
  await expect(page.locator(".project-list-compact li + li")).toHaveCSS(
    "border-top-width",
    "0px",
  );
  const homeFont = await page
    .locator(".name-title")
    .evaluate((el) => getComputedStyle(el).fontFamily);
  await expect(page.locator("#contact-heading")).toHaveCSS(
    "font-family",
    homeFont,
  );
  const tracking = async (selector: string) =>
    page.locator(selector).evaluate((el) => {
      const style = getComputedStyle(el);
      return parseFloat(style.letterSpacing) / parseFloat(style.fontSize);
    });
  const homeTracking = await tracking("#home-title");
  expect(homeTracking).toBeCloseTo(-0.018, 3);
  const nameGap = await page
    .locator("#home-title")
    .evaluate(async (heading) => {
      await document.fonts.ready;
      const [first, last] = heading.querySelectorAll("span");
      const a = first!.firstChild as Text,
        s = last!.firstChild as Text;
      const range = document.createRange();
      range.setStart(a, a.length - 1);
      range.setEnd(a, a.length);
      const startA = range.getBoundingClientRect().left;
      range.setStart(s, 0);
      range.setEnd(s, 1);
      const startS = range.getBoundingClientRect().left;
      const style = getComputedStyle(heading),
        context = document.createElement("canvas").getContext("2d")!;
      context.font =
        style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
      return (
        startS -
        context.measureText("s").actualBoundingBoxLeft -
        startA -
        context.measureText("a").actualBoundingBoxRight
      );
    });
  expect(nameGap, "visible space between a and s in Chassé").toBeGreaterThan(0);
  expect(await tracking("#featured-title")).toBeCloseTo(homeTracking, 3);
  await expect(page.locator("#featured-title")).toHaveCSS(
    "font-family",
    homeFont,
  );
  await page.goto("/projects/");
  await expect(page.locator("h1")).toHaveCSS("font-family", homeFont);
  await expect(page.locator("h1")).toHaveCSS("font-style", "normal");
  expect(await tracking("h1")).toBeCloseTo(homeTracking, 3);
  await expect(page.locator("h1")).toHaveCSS("text-align", "center");
  expect(
    await page.locator(".project-list, .project-row").evaluateAll((items) =>
      items.every((item) => {
        const style = getComputedStyle(item);
        return (
          style.borderTopWidth === "0px" && style.borderBottomWidth === "0px"
        );
      }),
    ),
  ).toBe(true);
});

test("the contact rows share the navigation edges and the same underline", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [480, 844],
    [481, 844],
    [568, 320],
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width: width!, height: height! });
    await page.goto("/contact/");
    const measured = await page.evaluate(async () => {
      await document.fonts.ready;
      const rect = (selector: string) =>
        document.querySelector(selector)!.getBoundingClientRect();
      const baseline = (selector: string) => {
        const marker = document.createElement("span");
        marker.style.display = "inline-block";
        document.querySelector(selector)!.append(marker);
        const y = marker.getBoundingClientRect().bottom;
        marker.remove();
        return y;
      };
      const first = rect(".contact-primary"),
        last = rect(".contact-secondary");
      const wrap = document.querySelector(".contact-inner")!;
      const gap = parseFloat(getComputedStyle(wrap).rowGap),
        rule = getComputedStyle(wrap, "::before");
      const left = rect(".wordmark").left,
        right = rect(".masthead nav").right;
      const underline = Array.from(
        document.querySelectorAll(".contact a"),
        (anchor) => {
          const style = getComputedStyle(anchor);
          return [
            style.textDecorationLine,
            style.textDecorationColor,
            style.textDecorationThickness,
            style.textUnderlineOffset,
            style.transitionDuration,
          ].join(" ");
        },
      );
      const primaryLinks = rect(".email"),
        socials = rect(".social-links");
      return {
        edges: [
          first.left - left,
          first.right - right,
          last.left - left,
          last.right - right,
          rect("#contact-heading").left - left,
          rect(".copyright").left - left,
        ],
        primaryAlign:
          innerWidth <= 480
            ? primaryLinks.left - left
            : primaryLinks.right - right,
        socialAlign:
          innerWidth <= 480 ? socials.left - left : socials.right - right,
        linksGap: socials.top - primaryLinks.bottom,
        copyrightGap: rect(".copyright").top - socials.bottom,
        baseline: baseline("#contact-heading") - baseline(".email"),
        rule: rule.content,
        free: last.top - first.bottom - gap,
        underline,
      };
    });
    for (const offset of [
      ...measured.edges,
      measured.primaryAlign,
      measured.socialAlign,
    ])
      expect(Math.abs(offset)).toBeLessThan(1);
    if (width! <= 480) {
      expect(measured.linksGap).toBeGreaterThan(0);
      expect(measured.copyrightGap).toBeGreaterThan(measured.linksGap);
    } else {
      expect(Math.abs(measured.baseline)).toBeLessThan(1);
    }
    expect(measured.rule).toBe("none");
    expect(measured.free).toBeCloseTo(0, 1);
    expect(new Set(measured.underline).size).toBe(1);
  }
});

test("small screens reflow, keyboard access and script-free navigation work", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [280, 320, 390, 768, 1024, 1920]) {
    await page.setViewportSize({ width, height: 820 });
    for (const [url] of routes) {
      await page.goto(url!);
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll(".masthead a")].every((link) => {
              const rect = link.getBoundingClientRect();
              return rect.left >= 0 && rect.right <= innerWidth;
            }),
        ),
        url,
      ).toBe(true);
    }
  }
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to Content" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
  expect(new URL(page.url()).hash).toBe("");
  const phone = { width: 320, height: 700 };
  const context = await browser.newContext({
    javaScriptEnabled: false,
    // Firefox needs JavaScript to restore localStorage, and this context cannot run the tracker.
    storageState: { cookies: [], origins: [] },
    baseURL,
    viewport: phone,
  });
  try {
    const offline = await context.newPage();
    await offline.goto("/");
    await expect(offline.locator(".board-poster")).toBeVisible();
    await offline
      .locator(".hero-actions")
      .getByRole("link", { name: "Featured Projects" })
      .click();
    await expect(offline).toHaveURL(/\/featured-projects\/$/);
    await expect(offline.locator("#featured-title")).toBeInViewport();
    await expect
      .poll(() =>
        offline.locator(".home-section").evaluate((el) => {
          const panel = el.getBoundingClientRect(),
            nav = document.querySelector(".masthead")!.getBoundingClientRect();
          return Math.abs(
            (panel.top + panel.bottom - nav.bottom - innerHeight) / 2,
          );
        }),
      )
      .toBeLessThan(1);
    await offline
      .locator(".hero-actions")
      .getByRole("link", { name: "Contact" })
      .click();
    await expect(offline).toHaveURL(/\/contact\/$/);
    await expect(offline.locator(".email")).toBeInViewport();
    await expect(
      offline.getByRole("link", { name: "All Projects" }),
    ).toBeInViewport({ ratio: 0.99 });
    await offline.getByRole("link", { name: "Chalkolate" }).click();
    await expect(
      offline.getByRole("heading", { name: "Approach", exact: true }),
    ).toBeVisible();
    await offline.goto("/shh/");
    await expect(offline.getByRole("status")).toContainText("Turn on JavaScript to save your preference");
    await expect(offline.getByRole("link", { name: "Return Home" })).toHaveAttribute("href", "/");
  } finally {
    await context.close();
  }
});

test("new routes, existing bookmarks, cache headers and 404s", async ({
  request,
}) => {
  expect((await request.get("/stats/api/send")).status()).toBe(405);
  expect((await request.post("/stats/script.js")).status()).toBe(405);
  expect((await request.get("/stats/login")).status()).toBe(404);
  for (const slug of ["go-nogo", "daybetter-leds"]) {
    const old = await request.get("/work/" + slug + "/", { maxRedirects: 0 });
    expect(old.status()).toBe(301);
    expect(new URL(old.headers().location!, old.url()).pathname).toBe(
      "/projects/" + slug + "/",
    );
  }
  expect((await request.get("/projects")).url()).toMatch(/\/projects\/$/);
  expect((await request.get("/credits/")).status()).toBe(404);
  for (const path of ["/", "/projects/", "/projects/go-nogo/"])
    expect((await request.get(path)).headers()["cache-control"]).toContain(
      "max-age=30",
    );
  for (const path of [
    model.board,
    model.shadow,
    studio.url,
    ...assets.posters.flatMap((p) => [p.small, p.large]),
  ]) {
    const file = await request.get(path);
    expect(file.status(), path).toBe(200);
    expect(file.headers()["cache-control"], path).toContain("immutable");
  }
  const missing = await request.get("/missing-portfolio-page/");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("Page Not Found");
});

test("an invalid address serves the styled 404 and Return Home opens the clean home URL", async ({
  page,
}) => {
  const invalidPaths = ["/unlisted/mobile-page/", "/unlisted/desktop-page/"];
  const diagnostics: string[] = [];
  page.on("pageerror", (error) => diagnostics.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.request().isNavigationRequest())
      diagnostics.push(response.url());
  });
  page.on("console", (message) => {
    if (message.type() !== "error" && message.type() !== "warning") return;
    // Chromium reports the intentional HTTP status of the document as a network diagnostic.
    if (
      invalidPaths.some((path) => message.location().url.endsWith(path)) &&
      /404/.test(message.text())
    )
      return;
    diagnostics.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const [index, width] of [390, 1440].entries()) {
    await page.setViewportSize({ width, height: 900 });
    expect((await page.goto(invalidPaths[index]!))?.status()).toBe(404);
    const title = page.getByRole("heading", {
      name: "Page Not Found",
      level: 1,
    });
    await expect(title).toHaveCSS("user-select", "none");
    await expect(title).toHaveCSS(
      "font-family",
      await page
        .locator("#contact-heading")
        .evaluate((el) => getComputedStyle(el).fontFamily),
    );
    await expect(
      page
        .getByRole("navigation", { name: "Main Navigation" })
        .getByRole("link"),
    ).toHaveText(["Home", "Projects"]);
    await expect(page.locator("#contact .email")).toBeVisible();
    const report = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(report.violations.map((v) => v.id)).toEqual([]);
    await page.getByRole("link", { name: "Return Home" }).click();
    await expect(
      page.getByRole("heading", { name: "Édouard Chassé", level: 1 }),
    ).toBeVisible();
    expect(new URL(page.url()).pathname + new URL(page.url()).hash).toBe("/");
  }
  expect(diagnostics).toEqual([]);
});

test("all four desktop camera views render without runtime diagnostics", async ({
  page,
}) => {
  const diagnostics: string[] = [];
  page.on("pageerror", (err) => diagnostics.push(err.message));
  page.on("console", (msg) => {
    if (["warning", "error"].includes(msg.type())) diagnostics.push(msg.text());
  });
  await page.goto("/");
  const board = page.locator("[data-board]");
  await expect(board).toHaveAttribute("data-mode", "live");
  for (const fraction of [0.3, 0.6, 0.93]) {
    await page.evaluate(
      (f) =>
        scrollTo(
          0,
          (document.querySelector("[data-story]")!.getBoundingClientRect()
            .height -
            document.querySelector("[data-stage]")!.getBoundingClientRect()
              .height) *
            f,
        ),
      fraction,
    );
    await page.waitForTimeout(650);
    await expect(board).toHaveAttribute("data-mode", "live");
  }
  expect(diagnostics).toEqual([]);
});
