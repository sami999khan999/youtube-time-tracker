// === Screen motion, shared by the sheet on YouTube and the popup ===
// Same curve and length as the list / cards switch (view-mode.js). Reduced
// motion: no movement at all.
const yttCalm = () =>
  !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || typeof Element.prototype.animate !== "function";

// A screen that comes up slides in a little and fades in: from the right
// going forward, from the left going back (`rise`: from below).
function yttSlideIn(elm, { back = false, rise = false } = {}) {
  if (!elm || yttCalm()) return;
  elm.getAnimations().forEach((a) => a.cancel());
  const from = rise ? "translateY(8px)" : `translateX(${back ? -20 : 20}px)`;
  elm.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: YTT_VIEW_MS, easing: YTT_VIEW_EASE });
}

function yttFadeTitle(title) {
  if (title && !yttCalm()) title.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
}

// The sheet on YouTube (the popup watches its own, larger set of screens).
// Watched rather than wired into each switch, so none is missed.
function yttWatchSheetScreens(sidebar) {
  const screens = [...sidebar.querySelectorAll(".stats-body > [id$='-view']")];
  const screenNow = () => screens.find((v) => v.style.display !== "none");
  let shown = screenNow();
  let back = false;
  const obs = new MutationObserver(() => {
    const now = screenNow();
    if (now === shown) return;
    shown = now;
    // Closed, or still sliding in itself: the screen just comes with it.
    if (!sidebar.classList.contains("open") || sidebar.getAnimations().length) return;
    yttSlideIn(now, { back });
    yttFadeTitle(sidebar.querySelector("#view-title-text"));
  });
  screens.forEach((v) => obs.observe(v, { attributes: true, attributeFilter: ["style"] }));
  sidebar.querySelector("#view-back-btn")?.addEventListener("click", () => {
    back = true;
    setTimeout(() => (back = false)); // the observer has run by then
  }, true);
}
