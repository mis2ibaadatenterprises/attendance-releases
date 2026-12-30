/* Ibaadat Attendance — service worker
   Network-first for the app itself, so a new version is picked up as soon as
   the phone is online. Cache is only the offline fallback. */
var VERSION = "1.3.1";
var CACHE = "ibaadat-att-v" + VERSION;
var SHELL = ["./","index.html","staff.html","admin.html","css/app.css","js/api.js",
             "manifest.webmanifest","icons/icon-192.png","icons/icon-512.png"];

self.addEventListener("install", function (e) {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL).catch(function () {}); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k === CACHE ? null : caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener("message", function (e) {
  if (e.data === "skip-waiting") self.skipWaiting();
  if (e.data === "flush") caches.keys().then(function (ks) { ks.forEach(function (k) { caches.delete(k); }); });
});

function isAppFile(u) { return /\.(html|js|css|webmanifest|json)$/.test(u.pathname) || u.pathname.slice(-1) === "/"; }

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url; try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  if (e.request.mode === "navigate" || isAppFile(url)) {
    e.respondWith(new Promise(function (resolve) {
      var settled = false, done = function (r) { if (!settled && r) { settled = true; resolve(r); } };
      var timer = setTimeout(function () { caches.match(e.request).then(done); }, 6000);
      fetch(e.request, { cache: "no-store" }).then(function (res) {
        clearTimeout(timer);
        if (res && res.status === 200) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
        done(res);
      }).catch(function () {
        clearTimeout(timer);
        caches.match(e.request).then(function (hit) {
          if (hit) return done(hit);
          caches.match("index.html").then(function (h) { done(h || Response.error()); });
        });
      });
    }));
    return;
  }

  e.respondWith(caches.match(e.request).then(function (hit) {
    return hit || fetch(e.request).then(function (res) {
      if (res && res.status === 200) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
      return res;
    });
  }));
});
