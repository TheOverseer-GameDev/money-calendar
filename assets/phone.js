/* Phone-first guard. Runs first in <head>. If a touch phone loads the page in Chrome's
   "Desktop site" mode (viewport ~980px), ask for the device width, and if the browser
   ignores that, scale the page so it still fits the screen. Does nothing on real desktops. */
(function () {
  try {
    var coarse = window.matchMedia && matchMedia("(pointer: coarse)").matches;
    var sw = Math.min(screen.width || 0, screen.height || 0);
    if (!coarse || !sw || sw > 700) return;
    var root = document.documentElement;
    function wide() { return (window.innerWidth || root.clientWidth) > sw * 1.4; }
    if (!wide()) return;
    var m = document.querySelector('meta[name="viewport"]');
    if (m) m.setAttribute("content", "width=" + sw + ",initial-scale=1,viewport-fit=cover");
    function fit() {
      if (!wide()) return;
      root.style.zoom = String((window.innerWidth || root.clientWidth) / sw);
      root.classList.add("mt-zoomed");
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(fit, 30); });
    else setTimeout(fit, 30);
  } catch (e) {}
})();
