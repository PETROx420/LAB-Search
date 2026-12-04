(() => {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (reducedMotion) return;

  const overlay = document.createElement("div");
  overlay.className = "page-exit-overlay";
  overlay.setAttribute("aria-hidden", "true");
  document.body.append(overlay);

  let leaving = false;
  document.addEventListener("click", (event) => {
    if (leaving || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (!link || (link.target && link.target !== "_self")) return;

    const destination = new URL(link.href, window.location.href);
    if (destination.origin !== window.location.origin || !/(^|\/)home\.html$/i.test(destination.pathname)) return;

    event.preventDefault();
    leaving = true;
    document.documentElement.classList.add("is-leaving-home");
    window.setTimeout(() => window.location.assign(destination.href), 440);
  });
})();
