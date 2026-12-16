// Hosted build only (OfflineCache.tsx registers it): keeps the app's files, so repeat
// visits open at once and the tools already used work without a connection.
const query = new URL(location).searchParams;
const APP = `locally-app-${query.get("v")}`; // one per build
const BIG = `locally-vendor-${query.get("vendor")}`; // engines: kept until they change
const CDN = "https://cdn.jsdelivr.net/"; // the OCR engine

const ours = (url) => url.startsWith(registration.scope);
const cacheFor = (url) => (!ours(url) || url.includes("/vendor/") ? BIG : APP);
// These never change under one name, so the kept copy needs no checking.
const fixed = (url) => !ours(url) || url.includes("/_next/static/") || url.includes("/vendor/");

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("locally-") && k !== APP && k !== BIG).map((k) => caches.delete(k))))
      .then(() => clients.claim()),
  ),
);

self.addEventListener("message", (event) =>
  event.waitUntil(
    Promise.all(
      event.data.filter(ours).map(async (url) => {
        const cache = await caches.open(cacheFor(url));
        if (!(await cache.match(url))) await cache.add(url).catch(() => {});
      }),
    ),
  ),
);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const { url } = request;
  if (request.method !== "GET" || request.headers.has("range") || !(ours(url) || url.startsWith(CDN))) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheFor(url));
      // Pages are asked for with a query (?_rsc=...); the file behind them is the same.
      const kept = await cache.match(request, { ignoreSearch: ours(url) });
      // An opaque copy (no CORS) may be an error page, so it only serves when offline.
      if (kept && fixed(url) && kept.type !== "opaque") return kept;
      try {
        const response = await fetch(request);
        if (response.ok || response.type === "opaque") event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
        return response;
      } catch (error) {
        if (kept) return kept;
        throw error;
      }
    })(),
  );
});
