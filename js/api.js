/* =========================================================
   Ibaadat Attendance — shared data layer
   Used by index.html (login), staff.html and admin.html
   ---------------------------------------------------------
   Offline-first: everything is kept in one local database and
   synced to the Apps Script backend when a URL is configured.
   ========================================================= */

var CONFIG = {
  COMPANY: "IBAADAT ENTERPRISES LLP",
  COMPANY_CODE: "IBD-7734",
  SUPPORT: "+91 91414 10202",
  /* Paste the Apps Script Web App /exec URL here after deploying apps-script/Code.gs.
     Leave empty to run on local demo data only. */
  API_URL: "https://script.google.com/macros/s/AKfycbzU6eKp0Ab6KXT9NQjqzDWkVJSjaYg2i-Obj8uipGnD-833AdI05WNS5xfi7FRJHgzl/exec",
  /* link to the attendance Google Sheet, for the Open the sheet button */
  SHEET_URL: "https://docs.google.com/spreadsheets/d/1t6Mz-k_E6WH1IV5dPRwGpBMxYE_-q8Y8D_4sSgsuXtw/edit",
  /* Install / update page served by the releases repo */
  RELEASES: "https://mis2ibaadatenterprises.github.io/attendance-releases/",
  SHIFT: { in: "09:45", out: "19:00" },
  /* Address lookup for punches.
     "google"   — exact, same wording as commercial HR apps. Needs GOOGLE_MAPS_KEY
                  (Geocoding API enabled, key restricted to the Pages domain + app).
     "nominatim"— free OpenStreetMap lookup, no key. Default. */
  GEOCODE: "nominatim",
  GOOGLE_MAPS_KEY: "",
  VERSION: "1.9.0"
};

/* ---------------- session ---------------- */
var Session = {
  key: "ibaadat_att_session_v2",
  token: function () { var s = this.get(); return s && s.token; },
  get: function () { try { return JSON.parse(localStorage.getItem(this.key) || "null"); } catch (e) { return null; } },
  set: function (o) { try { localStorage.setItem(this.key, JSON.stringify(o)); } catch (e) {} },
  clear: function () { try { localStorage.removeItem(this.key); } catch (e) {} },
  require: function (role) {
    var s = this.get();
    if (!s) { location.href = "index.html"; return null; }
    if (CONFIG.API_URL && !s.token) {        // signed in on an older build
      this.clear(); location.href = "index.html"; return null;
    }
    if (role && s.role !== role) { location.href = s.role === "admin" ? "admin.html" : "staff.html"; return null; }
    return s;
  }
};

/* ---------------- local database ---------------- */
/* Shape: { staff:[{id,name,phone,desg,dept,doj,type,sin,sout,role,pass,active}],
            att:{ empId:{ "YYYY-MM-DD":{status,late,leave,note,punches:[{k,t,loc,img}]} } },
            leaves:[{id,emp,type,from,to,reason,status,on}],
            queue:[], updated:"" }                                        */
try { localStorage.removeItem("ibaadat_att_db_v1"); localStorage.removeItem("ibaadat_att_session"); } catch (e) {}

var DB = {
  key: "ibaadat_att_db_v2",
  data: null,

  load: function () {
    if (this.data) return this.data;
    try { this.data = JSON.parse(localStorage.getItem(this.key) || "null"); } catch (e) { this.data = null; }
    if (!this.data || !this.data.staff) { this.data = this.seed(); this.save(); }
    if (!this.data.queue) this.data.queue = [];
    return this.data;
  },
  /* selfies older than 3 days are on the server already — drop them locally */
  prune: function () {
    var d = this.data; if (!d || !d.att) return;
    var cut = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
    Object.keys(d.att).forEach(function (emp) {
      Object.keys(d.att[emp]).forEach(function (k) {
        if (k >= cut) return;
        (d.att[emp][k].punches || []).forEach(function (p) {
          if (p.img && String(p.img).indexOf("data:") === 0) delete p.img;
        });
      });
    });
  },

  save: function () {
    if (!this.data) return true;
    this.prune();
    this.data.updated = new Date().toISOString();
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); return true; }
    catch (e) {
      /* out of space: drop queued PHOTOS (oldest first), never the punch itself */
      var q = this.data.queue || [];
      for (var i = 0; i < q.length; i++) {
        var pay = q[i] && q[i].payload;
        if (pay && pay.punch && pay.punch.img) {
          delete pay.punch.img; pay.photoDropped = true;
          try { localStorage.setItem(this.key, JSON.stringify(this.data)); return true; } catch (e2) {}
        }
      }
      try { localStorage.setItem(this.key, JSON.stringify(this.data)); return true; } catch (e3) { return false; }
    }
  },
  reset: function () { try { localStorage.removeItem(this.key); } catch (e) {} this.data = null; return this.load(); },

  staff: function (id) {
    var d = this.load();
    if (!id) return d.staff;
    return d.staff.filter(function (s) { return s.id === id; })[0] || null;
  },
  byPhone: function (p) {
    return this.load().staff.filter(function (s) { return s.phone === p || s.id.toUpperCase() === String(p).toUpperCase(); })[0] || null;
  },
  att: function (id) {
    var d = this.load();
    if (!d.att[id]) d.att[id] = {};
    return d.att[id];
  },
  rec: function (id, k) {
    var a = this.att(id);
    if (!a[k]) a[k] = { status: "", punches: [] };
    if (!a[k].punches) a[k].punches = [];
    return a[k];
  },
  addStaff: function (s) {
    var d = this.load();
    var n = 0; d.staff.forEach(function (x) { var v = parseInt(String(x.id).replace(/\D/g, ""), 10); if (v > n) n = v; });
    s.id = "E" + (n + 1 < 10 ? "0" : "") + (n + 1);
    d.staff.push(s); d.att[s.id] = {};
    this.save(); Sync.push("staff", s);
    return s;
  },

  /* No built-in data. Everything comes from the attendance Google Sheet;
     an empty store simply means nothing has been pulled yet. */
  seed: function () {
    return { staff: [], att: {}, leaves: [], queue: [], updated: null };
  }
};

/* ---------------- backend sync (Apps Script) ---------------- */
var Sync = {
  _busy: false, _timer: null, _tries: 0,
  CHUNK: 3,                                  /* items per request (photos are big) */

  lastSync: function () { try { return +(localStorage.getItem("ibaadat_att_lastsync") || 0); } catch (e) { return 0; } },
  pending: function () { try { return (DB.load().queue || []).length; } catch (e) { return 0; } },
  why: function () {
    if (!CONFIG.API_URL) return "no backend configured";
    if (!Session.token()) return "not signed in to the server";
    if (!navigator.onLine) return "phone is offline";
    return null;
  },
  online: function () { return !CONFIG.API_URL ? false : (navigator.onLine && !!Session.token()); },

  /* the punch first (tiny), the photo after (big) — one can never block the other */
  pushPunch: function (payload) {
    var img = payload.punch && payload.punch.img;
    if (img) delete payload.punch.img;
    this.push("punch", payload);
    if (img) {
      this.stash(payload.date, payload.punch.k, img);
      this.push("photo", { emp: payload.emp, date: payload.date, k: payload.punch.k, img: img });
    }
    return true;
  },

  /* the last few selfies, kept apart from the pulled data so a refresh from
     the server can never be the thing that loses one */
  STASH: "ibaadat_att_shots",
  stash: function (date, k, img) {
    try {
      var o = JSON.parse(localStorage.getItem(this.STASH) || "{}");
      o[date + "|" + k] = img;
      var keys = Object.keys(o).sort();
      while (keys.length > 8) { delete o[keys.shift()]; }
      localStorage.setItem(this.STASH, JSON.stringify(o));
    } catch (e) {}
  },
  unstash: function (date, k) {
    try { return (JSON.parse(localStorage.getItem(this.STASH) || "{}"))[date + "|" + k] || null; }
    catch (e) { return null; }
  },
  dropStash: function (date, k) {
    try {
      var o = JSON.parse(localStorage.getItem(this.STASH) || "{}");
      delete o[date + "|" + k];
      localStorage.setItem(this.STASH, JSON.stringify(o));
    } catch (e) {}
  },

  /* queue a change and try to send it at once */
  push: function (kind, payload) {
    var d = DB.load();
    d.queue = d.queue || [];
    if ((d.queue || []).length > 200) {     /* only ever drop the single oldest photo */
      for (var i = 0; i < d.queue.length; i++) {
        if (d.queue[i].kind === "photo") { d.queue.splice(i, 1); break; }
      }
    }
    d.queue.push({ id: "q" + Date.now() + "-" + Math.random().toString(36).slice(2, 8), kind: kind, payload: payload, at: new Date().toISOString() });
    DB.save();
    this.flush();
    return true;
  },

  /* keep trying until the queue is empty: 10s, 30s, 1m, 2m, 5m … */
  retryLater: function () {
    var self = this;
    if (this._timer) return;
    var waits = [5000, 15000, 30000, 60000, 120000, 300000];
    var w = waits[Math.min(this._tries, waits.length - 1)];
    this._tries++;
    this._timer = setTimeout(function () { self._timer = null; self.flush(); }, w);
  },

  flush: function () {
    var self = this;
    if (this._busy) return Promise.resolve(false);
    if (!this.online()) { return Promise.resolve(false); }
    var d = DB.load(), q = d.queue || [];
    if (!q.length) { this._tries = 0; return Promise.resolve(true); }

    var batch = q.slice(0, this.CHUNK);
    this._busy = true;
    return fetch(CONFIG.API_URL, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "push", code: CONFIG.COMPANY_CODE, token: Session.token(), batch: batch })
    }).then(function (r) { return r.json(); })
      .then(function (res) {
        self._busy = false;
        if (res && res.error === "signin") { Session.clear(); location.href = "index.html"; return false; }
        if (!res || !res.ok) { self.retryLater(); return false; }

        /* remove ONLY what the server confirmed in writing. If it confirmed
           nothing, nothing leaves the queue — that is what lost the selfies. */
        var done = {};
        (res.applied || []).forEach(function (id) { if (id) done[id] = 1; });
        if (res.rejected && res.rejected.length) {
          try { localStorage.setItem("ibaadat_att_reject", JSON.stringify({ at: Date.now(), list: res.rejected })); } catch (e) {}
        } else {
          try { localStorage.removeItem("ibaadat_att_reject"); } catch (e) {}
        }

        var cur = DB.load();
        var left = (cur.queue || []).filter(function (it) { return !done[it.id]; });
        if (res.data) { DB.data = res.data; }
        DB.data.queue = left;
        DB.save();
        try { localStorage.setItem("ibaadat_att_lastsync", String(Date.now())); } catch (e) {}
        self._tries = 0;
        if (left.length) {
          var movedOn = batch.filter(function (b) { return !done[b.id]; }).length;
          if (movedOn === batch.length) {          /* whole batch bounced */
            var head = DB.data.queue.splice(0, movedOn);
            DB.data.queue = DB.data.queue.concat(head);   /* try the others first */
            DB.save();
            self.retryLater();
            return false;
          }
          return self.flush();                     /* carry on with the rest */
        }
        return true;
      })
      .catch(function () {
        self._busy = false;
        /* some mobile networks block or mangle POST — fall back to a tiny GET */
        return self.getFallback(batch).then(function (ok) { if (!ok) self.retryLater(); return ok; });
      });
  },

  /* last-resort upload: no photo, only the facts, over a plain GET */
  getFallback: function (batch) {
    var item = batch && batch[0];
    if (!item || !this.online()) return Promise.resolve(false);
    var slim = JSON.parse(JSON.stringify(item));
    if (slim.payload && slim.payload.punch) delete slim.payload.punch.img;
    if (slim.payload) delete slim.payload.img;
    if (slim.kind === "photo") return Promise.resolve(false);
    var url = CONFIG.API_URL + "?action=push1&code=" + encodeURIComponent(CONFIG.COMPANY_CODE) +
              "&token=" + encodeURIComponent(Session.token()) +
              "&item=" + encodeURIComponent(JSON.stringify(slim));
    if (url.length > 7000) return Promise.resolve(false);
    return fetch(url).then(function (r) { return r.json(); }).then(function (res) {
      if (!res || !res.ok) return false;
      var cur = DB.load();
      cur.queue = (cur.queue || []).filter(function (it) { return it.id !== item.id; });
      DB.save();
      try { localStorage.setItem("ibaadat_att_lastsync", String(Date.now())); } catch (e) {}
      return true;
    }).catch(function () { return false; });
  },

  pull: function () {
    var self = this;
    if (!this.online()) return Promise.resolve(false);
    if (this._busy) return Promise.resolve(false);
    this._busy = true;
    return fetch(CONFIG.API_URL + "?action=pull&code=" + encodeURIComponent(CONFIG.COMPANY_CODE) +
                 "&token=" + encodeURIComponent(Session.token()))
      .then(function (r) { return r.json(); })
      .then(function (res) {
        self._busy = false;
        if (res && res.error === "signin") { Session.clear(); location.href = "index.html"; return false; }
        if (!res || !res.ok || !res.data) return false;
        var cur = DB.load(), q = cur.queue || [];
        DB.data = res.data; DB.data.queue = q; DB.save();
        try { localStorage.setItem("ibaadat_att_lastsync", String(Date.now())); } catch (e) {}
        return true;
      }).catch(function () { self._busy = false; return false; });
  },

  rejected: function () {
    try {
      var r = JSON.parse(localStorage.getItem("ibaadat_att_reject") || "null");
      if (!r || Date.now() - r.at > 864e5) return [];
      return r.list || [];
    } catch (e) { return []; }
  },

  /* Every punch the server holds should also hold its selfie. Where it
     doesn't and this phone still has the picture, send it again — the
     staff member never has to punch twice.                            */
  repairPhotos: function () {
    var me = Session.get(); if (!me || me.role === "admin") return 0;
    var d = DB.load(), day = (d.att && d.att[me.id]) || {}, n = 0, queued = {};
    (d.queue || []).forEach(function (it) {
      if (it.kind === "photo") queued[it.payload.date + "|" + it.payload.k] = 1;
    });
    Object.keys(day).forEach(function (date) {
      ((day[date] || {}).punches || []).forEach(function (p) {
        if (!p) return;
        var key = date + "|" + p.k;
        var onServer = p.img && String(p.img).indexOf("http") === 0;
        if (onServer) { Sync.dropStash(date, p.k); return; }      /* safely stored */
        if (queued[key]) return;                                   /* already going */
        var local = Sync.unstash(date, p.k);
        if (!local) return;                                        /* nothing to send */
        Sync.push("photo", { emp: me.id, date: date, k: p.k, img: local });
        n++;
      });
    });
    return n;
  },

  run: function () {
    var self = this;
    return this.flush()
      .then(function () { return self.pull(); })
      .then(function (ok) { if (ok) { try { self.repairPhotos(); } catch (e) {} } return ok; });
  },

  /* a steady heartbeat: nothing waits for the user to reopen the app */
  beat: function (everyMs) {
    var self = this;
    if (self._beat) return;
    self._beat = setInterval(function () { self.run(); }, everyMs || 60000);
    window.addEventListener("online", function () { self._tries = 0; self.run(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) self.run(); });
    window.addEventListener("focus", function () { self.run(); });
  }
};

/* ---------------- shared helpers ---------------- */
var MON = ["January","February","March","April","May","June","July","August","September","October","November","December"];
var DOWN = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
function pad(n) { return n < 10 ? "0" + n : "" + n; }
function key(y, m, d) { return y + "-" + pad(m + 1) + "-" + pad(d); }
function todayKey() { var t = new Date(); return key(t.getFullYear(), t.getMonth(), t.getDate()); }
function parts(k) { var p = String(k).split("-"); return [+p[0], +p[1] - 1, +p[2]]; }
function fmtShort(k) { var p = parts(k); return p[2] + " " + MON[p[1]].slice(0, 3); }
function fmtLong(k) { var p = parts(k); return p[2] + " " + MON[p[1]] + " " + p[0]; }
function hhmm(dt) { var h = dt.getHours(); return pad(h % 12 || 12) + ":" + pad(dt.getMinutes()) + " " + (h >= 12 ? "PM" : "AM"); }
function to12(hm) { var p = String(hm).split(":"), h = +p[0]; return pad(h % 12 || 12) + ":" + p[1] + " " + (h >= 12 ? "PM" : "AM"); }
function t2m(t) { var m = /(\d+):(\d+)\s*(AM|PM)/i.exec(t || ""); if (!m) return 0; return (+m[1] % 12 + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2]; }
function m2t(m) { var h = Math.floor(m / 60); return pad(h % 12 || 12) + ":" + pad(m % 60) + " " + (h >= 12 ? "PM" : "AM"); }
function $(i) { return document.getElementById(i); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function ic(n, c) { return '<svg class="i ' + (c || "") + '"><use href="#i-' + n + '"/></svg>'; }
function ini(n) { var p = String(n).trim().split(/\s+/); return ((p[0] ? p[0][0] : "?") + (p[1] ? p[1][0] : "")).toUpperCase(); }
function toast(t) {
  var e = $("toast"); if (!e) return;
  e.textContent = t; e.classList.add("on");
  clearTimeout(e._t); e._t = setTimeout(function () { e.classList.remove("on"); }, 2000);
}
function statsFor(id, y, m) {
  var a = DB.att(id), c = { P: 0, A: 0, H: 0, L: 0, W: 0, LATE: 0, MIN: 0 }, today = new Date();
  var last = (y === today.getFullYear() && m === today.getMonth()) ? today.getDate() : new Date(y, m + 1, 0).getDate();
  for (var d = 1; d <= last; d++) {
    var r = a[key(y, m, d)];
    if (!r) { c.A++; continue; }
    if (r.punches && r.punches.length) {
      c.P++; if (r.late) c.LATE++;
      var i = r.punches.filter(function (p) { return p.k === "In"; })[0],
          o = r.punches.filter(function (p) { return p.k === "Out"; }).slice(-1)[0];
      if (i && o) c.MIN += Math.max(0, t2m(o.t) - t2m(i.t));
    } else if (r.status === "P") c.P++;
    else if (r.status) c[r.status] = (c[r.status] || 0) + 1;
    else c.A++;
  }
  return c;
}

/* ---------------- login (Google Sheet is the master) ---------------- */
var Auth = {
  /* The sheet checks the password; the app never holds one. A successful
     online sign-in leaves a one-way fingerprint on this device so the same
     person can still get in when the phone has no signal. */
  fpKey: "ibaadat_att_fp",

  hash: function (user, pass) {
    try {
      var data = new TextEncoder().encode(String(user).toUpperCase() + "::" + pass + "::" + CONFIG.COMPANY_CODE);
      return crypto.subtle.digest("SHA-256", data).then(function (buf) {
        return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, "0"); }).join("");
      });
    } catch (e) { return Promise.resolve(null); }
  },
  remember: function (user, pass, profile) {
    var self = this;
    return this.hash(user, pass).then(function (h) {
      if (!h) return;
      var all = {};
      try { all = JSON.parse(localStorage.getItem(self.fpKey) || "{}"); } catch (e) {}
      all[String(profile.id).toUpperCase()] = { h: h, name: profile.name, role: profile.role, at: Date.now() };
      try { localStorage.setItem(self.fpKey, JSON.stringify(all)); } catch (e) {}
    });
  },

  login: function (user, pass) {
    var device = (navigator.userAgent || "").slice(0, 90), self = this;
    if (CONFIG.API_URL && navigator.onLine) {
      return fetch(CONFIG.API_URL, {
        method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "login", code: CONFIG.COMPANY_CODE, user: user, pass: pass, device: device })
      }).then(function (r) { return r.json(); }).then(function (res) {
        if (res && res.ok) {
          if (res.data) { var q = DB.load().queue || []; DB.data = res.data; DB.data.queue = q; DB.save(); }
          return self.remember(user, pass, res.user).then(function () {
            return { ok: true, user: res.user, token: res.token };
          });
        }
        if (res && res.error === "blocked") return { ok: false, message: res.message || "This login is switched off." };
        if (res && (res.error === "bad password" || res.error === "not found")) return { ok: false, message: "Wrong code or password." };
        return self.offline(user, pass);
      }).catch(function () { return self.offline(user, pass); });
    }
    return this.offline(user, pass);
  },

  /* no signal: match the fingerprint left by the last successful sign-in */
  offline: function (user, pass) {
    var self = this;
    return this.hash(user, pass).then(function (h) {
      var all = {};
      try { all = JSON.parse(localStorage.getItem(self.fpKey) || "{}"); } catch (e) {}
      var hit = null;
      Object.keys(all).forEach(function (k) { if (all[k].h === h) hit = Object.assign({ id: k }, all[k]); });
      if (!hit) return { ok: false, message: navigator.onLine ? "Wrong code or password." : "No signal — sign in once online first." };
      return { ok: true, offline: true, user: { id: hit.id, name: hit.name, role: hit.role } };
    });
  },

  reset: function (user, newPass) { Sync.push("reset-password", { user: user, newPass: newPass, force: true }); },
  setActive: function (user, active) {
    var rec = DB.staff(user);
    if (rec) { rec.active = active; DB.save(); }
    Sync.push("login-active", { user: user, active: active });
  },
  logout: function () {
    var t = Session.token();
    if (t && CONFIG.API_URL && navigator.onLine) {
      try { fetch(CONFIG.API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "logout", code: CONFIG.COMPANY_CODE, token: t }) }); } catch (e) {}
    }
    Session.clear();
  }
};

/* ---------------- location: coordinates + full written address ---------------- */
var Geo = {
  /* high-accuracy fix */
  fix: function () {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(null);
      var done = false, ok = function (v) { if (!done) { done = true; res(v); } };
      navigator.geolocation.getCurrentPosition(
        function (p) { ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }); },
        function () { ok(null); },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
      setTimeout(function () { ok(null); }, 13000);
    });
  },

  /* metres between two points */
  dist: function (a, b, c, d) {
    var R = 6371000, p = Math.PI / 180;
    var x = (c - a) * p, y = (d - b) * p;
    var h = Math.sin(x/2)*Math.sin(x/2) + Math.cos(a*p)*Math.cos(c*p)*Math.sin(y/2)*Math.sin(y/2);
    return 2 * R * Math.asin(Math.sqrt(h));
  },
  /* a company location from the Places tab, if the punch is inside its radius */
  place: function (lat, lon) {
    var list = (DB.load().places) || [], best = null;
    list.forEach(function (p) {
      var d = Geo.dist(lat, lon, p.lat, p.lon);
      if (d <= (p.radius || 150) && (!best || d < best.d)) best = { p: p, d: Math.round(d) };
    });
    return best;
  },

  /* coordinates -> a written address */
  reverse: function (lat, lon) {
    if (CONFIG.GEOCODE === "google" && CONFIG.GOOGLE_MAPS_KEY) {
      return fetch("https://maps.googleapis.com/maps/api/geocode/json?latlng=" + lat + "," + lon +
                   "&key=" + CONFIG.GOOGLE_MAPS_KEY)
        .then(function (r) { return r.json(); })
        .then(function (j) { return (j.results && j.results[0] && j.results[0].formatted_address) || ""; })
        .catch(function () { return ""; });
    }
    return fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=" + lat + "&lon=" + lon,
                 { headers: { "Accept": "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) { return Geo.compose(j) || (j && j.display_name) || ""; })
      .catch(function () { return ""; });
  },

  /* build the address the way an Indian postal address reads */
  compose: function (j) {
    var a = (j && j.address) || {}, out = [];
    function add(v) { if (v && out.indexOf(v) < 0) out.push(v); }
    add([a.house_number, a.building || a.house_name].filter(Boolean).join(" ").trim());
    add(a.road || a.pedestrian || a.footway);
    add(a.neighbourhood || a.residential);
    add(a.suburb || a.quarter);
    add(a.city_district || a.borough);
    add(a.city || a.town || a.village || a.municipality);
    add(a.state);
    add(a.postcode);
    add(a.country);
    return out.filter(Boolean).join(", ");
  },

  /* one call for the app: returns { text, lat, lon, acc } — text is always usable */
  stamp: function (onStep) {
    if (onStep) onStep("Getting location…");
    return Geo.fix().then(function (f) {
      if (!f) return { text: "Location not available", lat: null, lon: null, acc: 0 };
      var known = Geo.place(f.lat, f.lon);
      if (known) {
        if (onStep) onStep(known.p.name);
        return { text: known.p.address || known.p.name, place: known.p.name, lat: f.lat, lon: f.lon, acc: f.acc };
      }
      if (onStep) onStep("Finding address…");
      return Geo.reverse(f.lat, f.lon).then(function (addr) {
        return { text: addr || (f.lat.toFixed(5) + ", " + f.lon.toFixed(5)), lat: f.lat, lon: f.lon, acc: f.acc };
      });
    });
  }
};

/* ---------------- punch photos ----------------
   Selfies live in a private Drive folder, so the browser cannot load them
   directly. The backend hands them over, and only to someone signed in. */
var Photos = {
  cache: {},
  key: function (emp, date, k) { return emp + "|" + date + "|" + k; },

  get: function (emp, date, k) {
    var id = this.key(emp, date, k), self = this;
    if (this.cache[id] !== undefined) return Promise.resolve(this.cache[id]);
    if (!CONFIG.API_URL || !Session.token()) return Promise.resolve(null);
    return fetch(CONFIG.API_URL + "?action=photo&code=" + encodeURIComponent(CONFIG.COMPANY_CODE) +
                 "&token=" + encodeURIComponent(Session.token()) +
                 "&emp=" + encodeURIComponent(emp) + "&date=" + encodeURIComponent(date) + "&k=" + encodeURIComponent(k))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        var url = (j && j.ok && j.b64) ? ("data:" + (j.mime || "image/jpeg") + ";base64," + j.b64) : null;
        self.cache[id] = url;
        return url;
      }).catch(function () { return null; });
  },

  /* fill every <img data-photo="emp|date|In"> on the page */
  load: function (root) {
    (root || document).querySelectorAll("[data-photo]").forEach(function (el) {
      if (el.dataset.loaded) return;
      el.dataset.loaded = "1";
      var p = el.dataset.photo.split("|");
      Photos.get(p[0], p[1], p[2]).then(function (url) {
        if (!url) return;
        el.innerHTML = '<img src="' + url + '" alt="punch selfie">';
        el.classList.add("has");
        el.addEventListener("click", function () { Photos.big(url); });
      });
    });
  },

  big: function (url) {
    var w = document.getElementById("photoBig");
    if (!w) {
      w = document.createElement("div");
      w.id = "photoBig";
      w.style.cssText = "position:fixed;inset:0;z-index:999;background:rgba(5,10,8,.92);display:none;align-items:center;justify-content:center;padding:18px";
      w.innerHTML = '<img style="max-width:100%;max-height:100%;border-radius:12px">';
      w.addEventListener("click", function () { w.style.display = "none"; });
      document.body.appendChild(w);
    }
    w.querySelector("img").src = url;
    w.style.display = "flex";
  }
};

/* ---------------- PWA: install, update, force refresh ---------------- */
var PWA = {
  reg: null,
  reloading: false,

  init: function () {
    var self = this;
    try {
      if ("serviceWorker" in navigator && location.protocol.indexOf("http") === 0) {
        navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (reg) {
          self.reg = reg;
          reg.update();
          setInterval(function () { try { reg.update(); } catch (e) {} }, 10 * 60 * 1000);
          reg.addEventListener("updatefound", function () {
            var nw = reg.installing;
            if (!nw) return;
            nw.addEventListener("statechange", function () {
              if (nw.state === "installed" && navigator.serviceWorker.controller) self.banner();
            });
          });
        }).catch(function () {});
        /* a new worker took over -> reload once so the new code is running */
        navigator.serviceWorker.addEventListener("controllerchange", function () {
          if (self.reloading) return;
          self.reloading = true;
          location.reload();
        });
      }
    } catch (e) {}

    this.checkUpdate();
    /* check whenever the app is brought back to the front, and every 5 minutes */
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { self.checkUpdate(); if (self.reg) { try { self.reg.update(); } catch (e) {} } Sync.run(); }
    });
    setInterval(function () { self.checkUpdate(); }, 5 * 60 * 1000);
    window.addEventListener("online", function () { Sync.run(); self.checkUpdate(); });
  },

  /* version.json on the server vs the version this code was built with */
  checkUpdate: function () {
    var self = this;
    if (!navigator.onLine) return Promise.resolve(false);
    return fetch("version.json?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (v) {
        if (v && v.version && v.version !== CONFIG.VERSION) { self.banner(v.version); return true; }
        return false;
      }).catch(function () { return false; });
  },

  banner: function (ver) {
    if (document.getElementById("updBar")) return;
    var b = document.createElement("div");
    b.className = "updbar"; b.id = "updBar";
    b.innerHTML = '<span>New version' + (ver ? " " + esc(ver) : "") + ' available.</span><button id="updNow">Update now</button>';
    document.body.appendChild(b);
    document.getElementById("updNow").addEventListener("click", function () { PWA.apply(); });
  },

  /* hard refresh: tell the waiting worker to take over, wipe caches, reload */
  apply: function () {
    var bar = document.getElementById("updBar");
    if (bar) bar.innerHTML = "<span>Updating…</span>";
    var finish = function () { PWA.reloading = true; location.replace(location.pathname + "?v=" + Date.now()); };
    try {
      var jobs = [];
      if (window.caches) jobs.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
      if ("serviceWorker" in navigator) {
        jobs.push(navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) {
            if (r.waiting) r.waiting.postMessage("skip-waiting");
            return r.unregister();
          }));
        }));
      }
      Promise.all(jobs).then(finish, finish);
      setTimeout(finish, 2500);
    } catch (e) { finish(); }
  },

  /* "Check for updates" from the app menu */
  manual: function () {
    toast("Checking for updates…");
    this.checkUpdate().then(function (found) {
      if (found) return;
      toast("You are on the latest version (" + CONFIG.VERSION + ")");
    });
  }
};
