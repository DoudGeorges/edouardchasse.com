const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const featured = document.getElementById("featured-projects");
if (featured && "ResizeObserver" in window) {
  const group = featured.querySelector<HTMLElement>(".home-section")!;
  const measureGroup = () =>
    featured.style.setProperty(
      "--reading-height",
      `${group.getBoundingClientRect().height}px`,
    );
  measureGroup();
  new ResizeObserver(measureGroup).observe(group);
}

let animation = 0;
let destinationY = 0;
let gestureDirection: number | undefined;
let lastScrollY = window.scrollY;
let settleTimer = 0;

function stop() {
  cancelAnimationFrame(animation);
  animation = 0;
  clearTimeout(settleTimer);
  gestureDirection = undefined;
}

function sectionOffset(section: HTMLElement) {
  const root = document.documentElement;
  const bottom = root.scrollHeight - root.clientHeight;
  if (section.id === "top") return 0;
  if (section.id === "contact") return bottom;
  const padding = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  const margin = parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
  const top =
    window.scrollY + section.getBoundingClientRect().top - padding - margin;
  return Math.max(0, Math.min(top, bottom));
}

function goTo(section: HTMLElement, animate: boolean, focus = true) {
  stop();
  const start = window.scrollY;
  destinationY = sectionOffset(section);
  if (focus) section.focus({ preventScroll: true });
  const distance = destinationY - start;
  if (!animate || reducedMotion.matches || Math.abs(distance) < 2) {
    window.scrollTo({ top: destinationY, behavior: "instant" });
    return;
  }

  const duration = Math.min(
    860,
    230 +
      390 *
        Math.sqrt(Math.abs(distance) / document.documentElement.clientHeight),
  );
  const began = performance.now();
  const position: ScrollToOptions = { behavior: "instant", top: start };
  function advance(now: number) {
    const t = Math.max(0, Math.min(1, (now - began) / duration));
    // The acceleration and velocity both reach zero at the two ends of the scroll.
    const eased = t * t * t * (10 + t * (-15 + 6 * t));
    position.top = start + distance * eased;
    window.scrollTo(position);
    animation = t < 1 ? requestAnimationFrame(advance) : 0;
  }
  animation = requestAnimationFrame(advance);
}

document.addEventListener("click", (event) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  const link =
    event.target instanceof Element &&
    event.target.closest<HTMLAnchorElement>("a[href]");
  if (
    !link ||
    link.hasAttribute("download") ||
    (link.target && link.target !== "_self")
  )
    return;
  let id = link.dataset.scrollTo;
  if (
    !id &&
    link.hash &&
    link.origin === location.origin &&
    link.pathname === location.pathname &&
    link.search === location.search
  ) {
    id = link.hash.slice(1);
  }
  if (!id) return;
  const section = document.getElementById(id);
  if (!section) return;
  event.preventDefault();
  goTo(section, true);
});

// Only finish the last few pixels of an approaching gesture. Moving through or away
// from the stop is ordinary native scrolling, including the entire trip to Contact.
function settle() {
  const direction = gestureDirection;
  gestureDirection = undefined;
  if (!direction || !featured || reducedMotion.matches) return;
  const destination = sectionOffset(featured);
  const remaining = destination - scrollY;
  const radius = Math.min(64, innerHeight * 0.065);
  if (
    Math.abs(remaining) < 1 ||
    Math.abs(remaining) > radius ||
    Math.sign(remaining) !== direction
  )
    return;
  const headerHeight = document
    .querySelector(".masthead")!
    .getBoundingClientRect().height;
  if (
    featured.querySelector<HTMLElement>(".home-section")!.offsetHeight >
    innerHeight - headerHeight
  )
    return;
  goTo(featured, true, false);
}
function armGesture(direction = 0) {
  const incoming = direction || gestureDirection || 0;
  stop();
  if (featured && !reducedMotion.matches) {
    gestureDirection = incoming;
    settleTimer = window.setTimeout(settle, 160);
  }
}
window.addEventListener(
  "wheel",
  (event) => {
    if (!event.ctrlKey && Math.abs(event.deltaY) > Math.abs(event.deltaX))
      armGesture(Math.sign(event.deltaY));
  },
  { passive: true },
);
window.addEventListener("touchmove", () => armGesture(), { passive: true });
window.addEventListener(
  "scroll",
  () => {
    const delta = scrollY - lastScrollY;
    lastScrollY = scrollY;
    if (gestureDirection === undefined) return;
    if (delta) gestureDirection = Math.sign(delta);
    clearTimeout(settleTimer);
    settleTimer = window.setTimeout(settle, 160);
  },
  { passive: true },
);
for (const type of ["touchstart", "pointerdown", "resize", "pagehide"]) {
  window.addEventListener(type, stop, { passive: true });
}
const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", " "]);
window.addEventListener("keydown", (event) => {
  if (scrollKeys.has(event.key))
    armGesture(
      event.key === "ArrowUp" ||
        event.key === "PageUp" ||
        (event.key === " " && event.shiftKey)
        ? -1
        : 1,
    );
  else if (["Home", "End", "Tab", "Escape"].includes(event.key)) stop();
});
reducedMotion.addEventListener("change", () => {
  if (reducedMotion.matches && animation) {
    stop();
    window.scrollTo({ top: destinationY, behavior: "instant" });
  }
});

// Honor existing bookmarks on arrival. Local section controls never change history.
function followBookmark() {
  const oldFragment = location.hash.slice(1);
  if (!oldFragment) return;
  const section = document.getElementById(
    oldFragment === "projects" ? "featured-projects" : oldFragment,
  );
  history.replaceState(history.state, "", location.pathname + location.search);
  if (section) goTo(section, false);
}
window.addEventListener("hashchange", followBookmark);
if (location.hash) followBookmark();
else {
  const entry = document.querySelector<HTMLElement>("[data-section-entry]");
  if (entry) goTo(entry, false);
}
