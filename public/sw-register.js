// Registers the service worker (public/sw.js) once the page has loaded.
// External file, like theme-init.js, so it needs nothing extra in the CSP.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("/sw.js").catch(function () {});
  });
}
