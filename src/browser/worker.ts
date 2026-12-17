declare const self: ServiceWorkerGlobalScope;
declare function $scramjetLoadWorker(): typeof import("@mercuryworkshop/scramjet");

importScripts("/__scramjet/scramjet.all.js");

const { ScramjetServiceWorker } = $scramjetLoadWorker();

self.addEventListener("message", (event) => {
  if (event.data?.scramjet$type === "loadConfig") {
    // Let loadConfig() initialize Scramjet's module-global config from IndexedDB.
    event.stopImmediatePropagation();
  }
});

const scramjet = new ScramjetServiceWorker();

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    (async () => {
      await scramjet.loadConfig();
      if (scramjet.route(event)) {
        return scramjet.fetch(event);
      }
      return fetch(event.request);
    })(),
  );
});
