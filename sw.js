// JurisCraft AI — Service Worker
// Strategy: cache-first for static assets, network-first for navigation (HTML),
// with an offline fallback page. Bump CACHE_VERSION on every static-asset change
// to invalidate old caches.

const CACHE_VERSION = "jc-v21-auth-profile-cachefix";
const STATIC_CACHE = `juriscraft-static-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";

const PRECACHE_URLS = [
  "/",
  "/index.html",
  "/offline.html",
  "/styles/main/01-base-tokens.css",
  "/styles/main/02-marketing-auth.css",
  "/styles/main/03-dashboard-cases.css",
  "/styles/main/04-admin-settings-notes.css",
  "/styles/main/05-ai-studio-drafting.css",
  "/styles/main/06-components-lamp-login.css",
  "/styles/main/07-learning-teaching.css",
  "/styles/nav.css",
  "/styles/jc-global.css",
  "/styles/jc-surface-polish.css",
  "/scripts/jc-motion.js",
  "/manifest.json",
  "/scripts/app-bundle.js",
  "/scripts/homepage-manager.js",
  "/scripts/jc-supabase.js",
  "/scripts/publications-listing.bundle.js",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/favicon.ico"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => {}) // never block install on a single missing asset
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("juriscraft-static-") && key !== STATIC_CACHE)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never intercept Supabase/CDN/API calls

  // Never cache or intercept API/Supabase/Edge Function calls or auth flows.
  if (url.pathname.startsWith("/api/") || url.pathname.includes("/functions/")) return;

  // Navigation requests: network-first, fall back to cache, then offline page.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() =>
          caches.match(req).then((cached) => cached || caches.match(OFFLINE_URL))
        )
    );
    return;
  }

  // Admin-panel JS/CSS, the public theme file, the sidebar collapse/auth
  // assets, and the main app bundle (login/OTP/password-toggle logic lives
  // there) change often and must never be served stale after a deploy:
  // network-first, falling back to cache only when offline. (Fixes the
  // "Add course" modal shipping stale JS behind a cached jc-public-theme.css /
  // courses-admin-panel.js; also covers scripts/sidebar-toggle.js and
  // styles/sidebar-collapse.css so a rail-width or tooltip fix is never
  // stuck behind the cache-first static-asset path below; and covers
  // scripts/app-bundle.js plus styles/main/08-auth-template.css so a login/
  // OTP/password-visibility fix reaches a signed-out visitor immediately —
  // a stale cached login screen is exactly the kind of auth-flow bug this
  // phase was meant to fix; and styles/jc-infinite-marquee.css, the new
  // homepage services/JLSC infinite-strip stylesheet, for the same reason.)
  if (
    /-admin(-panel)?\.js$/.test(url.pathname) ||
    url.pathname === "/scripts/app-part2.js" ||
    url.pathname === "/scripts/app-bundle.js" ||
    url.pathname === "/scripts/jc-supabase.js" ||
    url.pathname === "/styles/homepage-hero.css" ||
    url.pathname === "/scripts/sidebar-toggle.js" ||
    url.pathname === "/styles/sidebar-collapse.css" ||
    url.pathname === "/styles/main/08-auth-template.css" ||
    url.pathname === "/styles/main/09-complete-profile.css" ||
    url.pathname === "/styles/jc-infinite-marquee.css" ||
    url.pathname.endsWith("/jc-public-theme.css")
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Static assets (css/js/images/fonts): cache-first, then network, then update cache.
  if (["style", "script", "image", "font"].includes(req.destination)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const fetchPromise = fetch(req)
          .then((res) => {
            if (res && res.status === 200) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(req, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    );
  }
});
