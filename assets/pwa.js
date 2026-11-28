/* Registers the offline service worker (sw.js sits at the site root, one level above /assets/). */
(function () {
  if (!("serviceWorker" in navigator)) return;
  var me = document.currentScript && document.currentScript.src;
  if (!me) return;
  var swUrl = new URL("../sw.js", me).href;
  window.addEventListener("load", function () {
    navigator.serviceWorker.register(swUrl).catch(function () {});
  });
})();
