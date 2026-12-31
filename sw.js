/* ISL Golf App service worker: installable, opens on weak signal.
 * Pages and scripts: network first (so updates arrive), cached copy when offline.
 * Supabase data/API calls are never cached. Video frames: cache first. */
const VERSION = "islgolf-v59";
// On github.io the original app shares this storage: the online copy names its own and never removes the original's.
const COPY = self.location.hostname.endsWith(".github.io"), STORE = (COPY ? "copy-" : "") + VERSION;
const old = k => k !== STORE && (!COPY || k.startsWith("copy-"));
const SHELL = ["./index.html", "./public.js", "./site.js", "./site.css", "./config.js", "./vendor/supabase.js", "./fonts/unbounded.woff2", "./fonts/figtree.woff2",
  "./player.js", "./player-board.js", "./player-picture.js", "./player-login.js", "./tv.html", "./tv.js", "./game.html", "./admin.css", "./adminpages.js",
  "./login.html", "./admin.html", "./play.html", "./app.html", "./theme.css", "./slide.js", "./bg.jpg", "./scoring.js", "./regimport.js", "./pwa.js",
  "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png", "./icons/islgolf-logo.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(STORE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(old).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET") return;
  if (url.hostname.endsWith("supabase.co")) return;                 // live data: always network
  if (url.pathname.includes("/frames/")) {                           // intro video frames
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { const cp = r.clone(); caches.open(STORE + "-frames").then(c => c.put(req, cp)); return r; })));
    return;
  }
  const sameOrigin = url.origin === self.location.origin;
  const lib = url.hostname === "esm.sh" || url.hostname.endsWith("jsdelivr.net") || url.hostname.endsWith("googleapis.com") || url.hostname.endsWith("gstatic.com");
  if (!sameOrigin && !lib) return;
  e.respondWith(
    fetch(sameOrigin ? new Request(req, { cache: "no-cache" }) : req).then(r => {
      if (r.ok || r.type === "opaque") { const cp = r.clone(); caches.open(STORE).then(c => c.put(req, cp)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" }).then(hit => hit || (req.mode === "navigate" ? caches.match("./index.html") : undefined)))
  );
});
