type EventData = Record<string, string>;
type Track = (name: string, data?: EventData) => void;

declare global {
  interface Window {
    umami?: { track: Track };
  }
}

function observeHeadings(track: Track) {
  if (!("IntersectionObserver" in window)) return;
  const pending = new Set(document.querySelectorAll<HTMLElement>("[data-portfolio-view]"));
  const observer = new IntersectionObserver(entries => {
    if (document.hidden) return;
    for (const { target, intersectionRatio } of entries) {
      const heading = target as HTMLElement;
      if (intersectionRatio < 0.5 || !pending.delete(heading)) continue;
      observer.unobserve(heading);
      track(heading.dataset.portfolioView!, heading.dataset.project ? { project: heading.dataset.project } : undefined);
    }
    if (!pending.size) document.removeEventListener("visibilitychange", observeVisible);
  }, { threshold: 0.5 });
  function observeVisible() {
    observer.disconnect();
    if (!document.hidden) pending.forEach(heading => observer.observe(heading));
  }
  document.addEventListener("visibilitychange", observeVisible);
  observeVisible();
}

function observeProjectTime(project: string, track: Track) {
  let remaining = 15_000;
  let started = 0;
  let timer: number | undefined;
  function update() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      remaining -= performance.now() - started;
    }
    if (document.hidden) return;
    started = performance.now();
    timer = window.setTimeout(() => {
      if (document.hidden) { update(); return; }
      document.removeEventListener("visibilitychange", update);
      track("project-engaged", { project });
    }, Math.max(0, remaining));
  }
  document.addEventListener("visibilitychange", update);
  update();
}

function observeBoard(board: HTMLElement, track: Track) {
  const reported = new Set<string>();
  const failures = new Set(["webgl-unavailable", "context-lost", "asset-error", "asset-timeout", "render-error", "frame-budget"]);
  function report() {
    const mode = board.dataset.mode;
    if (document.hidden || !mode || reported.has(mode)) return;
    if (mode === "live") track("pcb-scene-live");
    else if (failures.has(mode)) track("pcb-scene-fallback", { reason: mode });
    else return;
    reported.add(mode);
  }
  new MutationObserver(report).observe(board, { attributes: true, attributeFilter: ["data-mode"] });
  document.addEventListener("visibilitychange", report);
  report();
}

function observePortfolio(track: Track) {
  // Umami's native anchor handler navigates after sending. These controls use the site's own navigation.
  document.addEventListener("click", event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLElement>("[data-portfolio-click]");
    if (!link) return;
    const { portfolioClick, placement, project, scrollTo } = link.dataset;
    const data: EventData = {};
    if (placement) data.placement = placement;
    if (project) data.project = project;
    if (scrollTo) data.section = scrollTo;
    track(portfolioClick!, data);
  }, { capture: true, passive: true });
  const email = document.querySelector<HTMLAnchorElement>(".contact a.email");
  if (email) document.addEventListener("copy", event => {
    const selection = document.getSelection();
    if (event.isTrusted && selection && !selection.isCollapsed &&
        email.contains(selection.anchorNode) && email.contains(selection.focusNode)) {
      track("contact-email-copy");
    }
  });
  observeHeadings(track);
  const project = document.querySelector<HTMLElement>("article[data-project]")?.dataset.project;
  if (project) observeProjectTime(project, track);
  const board = document.querySelector<HTMLElement>("[data-board]");
  if (board) observeBoard(board, track);
}

export function startPortfolioAnalytics() {
  const canonical = new URL(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!.href);
  const { analyticsScript, analyticsWebsite } = document.documentElement.dataset;
  if (!analyticsScript || !analyticsWebsite || location.origin !== canonical.origin || navigator.webdriver) return;

  function loadTracker() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", loadTracker);
    try { if (localStorage.getItem("umami.disabled")) return; } catch { return; }

    const tracker = document.createElement("script");
    tracker.async = true;
    tracker.fetchPriority = "low";
    tracker.src = analyticsScript!;
    tracker.dataset.websiteId = analyticsWebsite!;
    tracker.dataset.performance = "true";
    tracker.addEventListener("load", () => {
      const start = () => { if (window.umami) observePortfolio(window.umami.track); };
      if (document.readyState === "complete") start();
      else window.addEventListener("load", start, { once: true });
    }, { once: true });
    document.head.append(tracker);
  }
  function ready() {
    document.addEventListener("visibilitychange", loadTracker);
    loadTracker();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready, { once: true });
  else ready();
}
