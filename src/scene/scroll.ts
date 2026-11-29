import assets from "./assets.json";
import shots from "./shots.json";
import type { BoardRenderer } from "./render";

interface Connection extends EventTarget {
  saveData?: boolean;
}
const device = navigator as Navigator & {
  deviceMemory?: number;
  connection?: Connection;
};

function mount(figure: HTMLElement) {
  const frame = figure.querySelector<HTMLElement>(".board-frame")!;
  const canvas = figure.querySelector<HTMLCanvasElement>("canvas")!;
  const poster = figure.querySelector<HTMLImageElement>("img")!;
  const desktop = matchMedia("(min-width: 1024px) and (min-height: 480px)");
  const touchOnly = matchMedia("(hover: none) and (pointer: coarse)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const story = figure.closest<HTMLElement>("[data-story]")!;
  const featured = story.querySelector<HTMLElement>(".featured-chapter")!;
  const navbar = document.querySelector<HTMLElement>(".masthead")!;
  const events = new AbortController();
  const listen = { signal: events.signal };
  let scrollStart = 0,
    scrollDistance = 1;
  let velocity = 0;
  let controller: AbortController | undefined, scene: BoardRenderer | undefined;
  let context: WebGL2RenderingContext | null = null;
  let visible = false,
    suspended = false,
    failed = false,
    loading = false,
    pendingIdle = 0,
    frameId = 0;
  let current = 0,
    target = 0,
    lastTime = 0,
    slowFrames = 0,
    samples = 0;
  let posterIndex = assets.posters.findIndex(
      (shot) => shot.small === poster.getAttribute("src"),
    ),
    needsDraw = true;

  function eligible() {
    return (
      desktop.matches &&
      !touchOnly.matches &&
      !reduced.matches &&
      !device.connection?.saveData &&
      (device.deviceMemory === undefined || device.deviceMemory >= 4) &&
      (!device.hardwareConcurrency || device.hardwareConcurrency >= 4)
    );
  }
  function setPoster(index: number) {
    if (posterIndex === index) return;
    posterIndex = index;
    figure.toggleAttribute("data-resting-poster", index === shots.length - 1);
    const selected = assets.posters[index]!;
    poster.srcset = device.connection?.saveData
      ? selected.small
      : selected.small + " 640w, " + selected.large + " 1280w";
    poster.src = selected.small;
    if (!poster.complete) figure.removeAttribute("data-poster-ready");
  }
  function measure() {
    const storyBox = story.getBoundingClientRect();
    const header = navbar.getBoundingClientRect().height;
    scrollStart = storyBox.top + scrollY - header;
    // The final view arrives with Featured Projects. Both panels then rest as Contact enters.
    scrollDistance = Math.max(
      1,
      featured.getBoundingClientRect().top - storyBox.top,
    );
  }
  function scrollTarget() {
    const travel = scrollY - scrollStart;
    return Math.min(1, Math.max(0, travel / scrollDistance));
  }
  function cancelIdle() {
    if (!pendingIdle) return;
    if (typeof cancelIdleCallback === "function")
      cancelIdleCallback(pendingIdle);
    else clearTimeout(pendingIdle);
    pendingIdle = 0;
  }
  function pause() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    lastTime = 0;
    samples = 0;
    slowFrames = 0;
    cancelIdle();
  }
  function release(resetPresentation = true) {
    pause();
    controller?.abort();
    controller = undefined;
    scene?.dispose();
    scene = undefined;
    if (resetPresentation) delete figure.dataset.live;
    needsDraw = true;
  }
  function usePoster(reason: string) {
    failed = true;
    const progress = scene ? current : scrollTarget();
    const nearest = shots.reduce(
      (best, s, i) =>
        Math.abs(s.progress - progress) <
        Math.abs(shots[best]!.progress - progress)
          ? i
          : best,
      0,
    );
    setPoster(nearest);
    release();
    figure.dataset.mode = reason;
  }
  function draw(time: number) {
    frameId = 0;
    if (!scene || !visible || document.hidden || suspended) return;
    const delta = Math.max(0, time - lastTime);
    if (delta > 0) {
      samples++;
      if (delta > 28) slowFrames++;
      if (samples >= 45) {
        if (slowFrames >= 30 && !scene.reduceQuality()) {
          usePoster("frame-budget");
          return;
        }
        samples = 0;
        slowFrames = 0;
      }
    }
    // Exact critically damped spring step. Direction changes preserve the camera's velocity.
    const dt = Math.min(delta, 80) / 1000;
    const rate = 16,
      decay = Math.exp(-rate * dt);
    const offset = current - target,
      impulse = velocity + rate * offset;
    let next = Math.min(
      1,
      Math.max(0, target + (offset + impulse * dt) * decay),
    );
    velocity = (velocity - rate * impulse * dt) * decay;
    if (Math.abs(next - target) < 0.00012 && Math.abs(velocity) < 0.002) {
      next = target;
      velocity = 0;
    }
    if (needsDraw || current !== next) {
      current = next;
      try {
        scene.render(current);
      } catch {
        usePoster("render-error");
        return;
      }
      needsDraw = false;
      if (figure.dataset.live === undefined) {
        figure.dataset.live = "";
        figure.dataset.mode = "live";
      }
    }
    if (current !== target || velocity !== 0) {
      lastTime = time;
      frameId = requestAnimationFrame(draw);
    } else {
      lastTime = 0;
    }
  }
  function scheduleDraw() {
    if (
      scene &&
      (needsDraw || current !== target || velocity !== 0) &&
      !frameId &&
      visible &&
      !document.hidden &&
      !suspended
    ) {
      lastTime = performance.now();
      frameId = requestAnimationFrame(draw);
    }
  }
  async function loadScene() {
    pendingIdle = 0;
    if (
      controller ||
      loading ||
      failed ||
      suspended ||
      !eligible() ||
      !visible ||
      document.hidden
    )
      return;
    // Reuse the same canvas and context through breakpoint and bfcache transitions.
    try {
      context ??= canvas.getContext("webgl2", {
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      context = null;
    }
    if (!context || context.isContextLost()) {
      usePoster("webgl-unavailable");
      return;
    }
    const attempt = new AbortController();
    controller = attempt;
    loading = true;
    figure.dataset.mode = "loading";
    const deadline = window.setTimeout(() => {
      if (controller === attempt) usePoster("asset-timeout");
    }, 18_000);
    try {
      const { createBoard } = await import("./render");
      attempt.signal.throwIfAborted();
      const ready = await createBoard(canvas, context, attempt.signal);
      if (attempt.signal.aborted) {
        ready.dispose();
        return;
      }
      scene = ready;
      scene.resize(frame.clientWidth, frame.clientHeight);
      // Scroll restoration or navigation may have moved the page during the download.
      current = target = scrollTarget();
      velocity = 0;
      needsDraw = true;
      scheduleDraw();
    } catch {
      if (!attempt.signal.aborted) usePoster("asset-error");
    } finally {
      clearTimeout(deadline);
      loading = false;
      if (attempt.signal.aborted) activate();
    }
  }
  function activate() {
    if (failed || suspended || !visible || document.hidden || !eligible())
      return;
    if (scene) {
      scheduleDraw();
      return;
    }
    if (pendingIdle || controller || loading || !poster.complete) return;
    pendingIdle =
      typeof requestIdleCallback === "function"
        ? requestIdleCallback(loadScene, { timeout: 800 })
        : window.setTimeout(loadScene, 55);
  }
  function preference() {
    if (!eligible()) {
      release();
      setPoster(desktop.matches && target === 1 ? shots.length - 1 : 0);
      figure.dataset.mode = "poster";
    } else {
      if (!failed) figure.dataset.mode = scene ? "live" : "poster";
      activate();
    }
  }
  function scroll() {
    target = scrollTarget();
    // Even on a slow first visit, the poster at Contact matches the first live frame there.
    if (!scene && desktop.matches && !touchOnly.matches && !reduced.matches) {
      if (target === 1) setPoster(shots.length - 1);
      else if (target === 0) setPoster(0);
    }
    scheduleDraw();
  }
  function resize() {
    measure();
    scene?.resize(frame.clientWidth, frame.clientHeight);
    target = scrollTarget();
    needsDraw = true;
    scheduleDraw();
    activate();
  }
  const visibility = new IntersectionObserver((entries) => {
    visible = entries[0]!.isIntersecting;
    if (visible) {
      scroll();
      activate();
    } else pause();
  });
  visibility.observe(frame);
  const sizes = new ResizeObserver(resize);
  sizes.observe(frame);
  sizes.observe(story);
  figure.dataset.mode = "poster";
  for (const media of [desktop, touchOnly, reduced])
    media.addEventListener("change", preference, listen);
  device.connection?.addEventListener("change", preference, listen);
  poster.addEventListener("load", activate, listen);
  poster.addEventListener("error", activate, listen);
  canvas.addEventListener(
    "webglcontextlost",
    (event) => {
      event.preventDefault();
      usePoster("context-lost");
    },
    listen,
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      failed = false;
      preference();
    },
    listen,
  );
  window.addEventListener("scroll", scroll, { passive: true, ...listen });
  window.addEventListener("resize", resize, { passive: true, ...listen });
  window.addEventListener(
    "pagehide",
    (event) => {
      suspended = true;
      pause();
      if (event.persisted) {
        // A frozen document keeps its last painted frame and its ready GPU resources for Back.
        if (!scene) {
          controller?.abort();
          controller = undefined;
        }
        return;
      }
      events.abort();
      visibility.disconnect();
      sizes.disconnect();
      release(false);
      context = null;
    },
    listen,
  );
  window.addEventListener(
    "pageshow",
    () => {
      if (suspended) {
        suspended = false;
        resize();
        preference();
      }
    },
    listen,
  );
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) pause();
      else {
        scroll();
        activate();
      }
    },
    listen,
  );
  void document.fonts.ready.then(resize);
  measure();
  scroll();
  preference();
}

const figure = document.querySelector<HTMLElement>("[data-board]");
if (figure) {
  const image = figure.querySelector<HTMLImageElement>(".board-poster")!;
  const revealBitmap = () =>
    figure.toggleAttribute(
      "data-poster-ready",
      image.complete && image.naturalWidth > 0,
    );
  image.addEventListener("load", revealBitmap);
  image.addEventListener("error", revealBitmap);
  revealBitmap();
  if (
    "IntersectionObserver" in window &&
    "ResizeObserver" in window &&
    "AbortController" in window
  )
    mount(figure);
}
