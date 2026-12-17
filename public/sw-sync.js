/* Collective Wellness Background Sync Service Worker */
const SYNC_TAG = "cw-sqlite-neon-sync";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("sync", (event) => {
  if (event.tag !== SYNC_TAG) return;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        client.postMessage({ type: "CW_BG_SYNC_FLUSH", tag: SYNC_TAG, ts: Date.now() });
      }
    }),
  );
});
