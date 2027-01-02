// Math Path Tutor (Gemini Route B) — Service Worker (Job 29)
// Coordinates ONE shared Cache Storage bucket with 07-engine-loader.js,
// versioned by APP_VERSION so updates replace old caches cleanly.
const APP_VERSION = "{{app-version}}";
const CACHE_NAME = "mpt-app-v" + APP_VERSION;
const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/pyodide/pyodide.js",
  "/pyodide/pyodide-lock.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(PRECACHE_URLS.map(async (url) => {
      try {
        const resp = await fetch(url, { cache: "no-cache" });
        if (resp && resp.ok) await cache.put(url, resp.clone());
      } catch (e) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => {
      if ((k.startsWith("mpt-app-v") || k.startsWith("mpt-engine-pyodide-")) && k !== CACHE_NAME) {
        return caches.delete(k);
      }
      return Promise.resolve();
    }));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (!req || req.method !== "GET") return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  const p = url.pathname;

  // Never cache API calls; return a clear offline JSON error when disconnected.
  if (p.startsWith("/api/")) {
    event.respondWith(
      fetch(req).catch(() => new Response(JSON.stringify({
        code: "offline",
        message: "Cần mạng để hỏi Gemini (bài đã lưu và engine kiểm chứng vẫn hoạt động ngoại tuyến)."
      }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
      }))
    );
    return;
  }

  // Never serve stale sw.js from our app cache.
  if (p === "/sw.js") return;

  // Cache-first for Pyodide, engine Python files, manifest, and icon (0 network requests on 2nd visit).
  if (p.startsWith("/pyodide/") || p.startsWith("/engine-src/") || p.startsWith("/porism/") || p === "/manifest.webmanifest" || p === "/icon.svg") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(req);
      if (hit) return hit;
      const resp = await fetch(req);
      if (resp && resp.ok) {
        try { await cache.put(req, resp.clone()); } catch (e) {}
      }
      return resp;
    })());
    return;
  }

  // App shell ("/" or "/index.html" or navigation): network-first with instant offline cache fallback.
  if (p === "/" || p === "/index.html" || req.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const resp = await fetch(req);
        if (resp && resp.ok) {
          try { await cache.put("/", resp.clone()); } catch (e) {}
        }
        return resp;
      } catch (e) {
        const cached = (await cache.match("/")) || (await cache.match(req));
        if (cached) return cached;
        throw e;
      }
    })());
  }
});
