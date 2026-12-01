/* Smoke & Mirrors service worker — v11.60.
   IMPORTANT: /smoke-mirrors/victorylap/ is a SEPARATE installed app with its
   own service worker. This worker must never answer for that path, or the two
   apps fight over the same scope and overwrite each other on install.

   v11.60 changes:
   - only successful, same-origin, basic GET responses are cached. A 404, a 500,
     an opaque response or a partial response never overwrites a good copy.
   - no skipWaiting on install: the page is told a new version is waiting and
     decides when to switch, so a running session is not swapped out mid-edit.
   - clearing the cache never touches localStorage or IndexedDB, so projects,
     registered assets, teams and settings survive a refresh. */
var VERSION = "v11.60.5";
var CACHE = "smokemirrors-" + VERSION;
var SHELL = ["./", "./index.html", "./manifest.webmanifest",
             "./icon-192.png", "./icon-512.png",
             "./icon-maskable-192.png", "./icon-maskable-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return fetch(u, { cache: "reload" }).then(function (r) {
          if (!r || !r.ok) return;              /* never cache a bad shell file */
          return c.put(u, r.clone());
        }).catch(function () {});
      }));
    })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf("smokemirrors-") === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () {
      return self.clients.claim();
    }).then(function () {
      return self.clients.matchAll({ type: "window" }).then(function (cs) {
        cs.forEach(function (c) { c.postMessage({ sm: "activated", version: VERSION }); });
      });
    })
  );
});

function cacheable(req, res) {
  if (!res || !res.ok) return false;            /* 2xx only */
  if (res.status !== 200) return false;
  if (res.type !== "basic") return false;       /* same-origin, not opaque */
  if (req.headers.get("range")) return false;   /* partial content */
  return true;
}

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var u;
  try { u = new URL(e.request.url); } catch (err) { return; }
  if (u.origin !== self.location.origin) return;
  if (u.pathname.indexOf("/smoke-mirrors/victorylap/") === 0) return;  /* hands off */

  e.respondWith(
    fetch(e.request).then(function (r) {
      if (cacheable(e.request, r)) {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); }).catch(function () {});
      }
      return r;
    }).catch(function () {
      return caches.match(e.request).then(function (m) {
        if (m) return m;
        return caches.match("./index.html").then(function (shell) {
          return shell || new Response("Offline and nothing cached for this request.",
            { status: 503, headers: { "Content-Type": "text/plain" } });
        });
      });
    })
  );
});

self.addEventListener("message", function (e) {
  var d = e.data || {};
  if (d.sm === "version" && e.source) e.source.postMessage({ sm: "version", version: VERSION });
  if (d.sm === "skipWaiting") self.skipWaiting();
  if (d.sm === "clearCache") {
    /* caches only. localStorage and IndexedDB are untouched by design. */
    e.waitUntil(caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf("smokemirrors-") === 0; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () {
      if (e.source) e.source.postMessage({ sm: "cacheCleared" });
    }));
  }
});
