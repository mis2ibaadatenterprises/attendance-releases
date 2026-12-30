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
  VERSION: "1.1.1"
};

/* ---------------- session ---------------- */
var Session = {
  key: "ibaadat_att_session",
  token: function () { var s = this.get(); return s && s.token; },
  get: function () { try { return JSON.parse(localStorage.getItem(this.key) || "null"); } catch (e) { return null; } },
  set: function (o) { try { localStorage.setItem(this.key, JSON.stringify(o)); } catch (e) {} },
  clear: function () { try { localStorage.removeItem(this.key); } catch (e) {} },
  require: function (role) {
    var s = this.get();
    if (!s) { location.href = "index.html"; return null; }
    if (role && s.role !== role) { location.href = s.role === "admin" ? "admin.html" : "staff.html"; return null; }
    return s;
  }
};

/* ---------------- local database ---------------- */
/* Shape: { staff:[{id,name,phone,desg,dept,doj,type,sin,sout,role,pass,active}],
            att:{ empId:{ "YYYY-MM-DD":{status,late,leave,note,punches:[{k,t,loc,img}]} } },
            leaves:[{id,emp,type,from,to,reason,status,on}],
            queue:[], updated:"" }                                        */
var DB = {
  key: "ibaadat_att_db_v1",
  data: null,

  load: function () {
    if (this.data) return this.data;
    try { this.data = JSON.parse(localStorage.getItem(this.key) || "null"); } catch (e) { this.data = null; }
    if (!this.data || !this.data.staff || !this.data.staff.length) { this.data = this.seed(); this.save(); }
    if (!this.data.queue) this.data.queue = [];
    return this.data;
  },
  save: function () {
    if (!this.data) return;
    this.data.updated = new Date().toISOString();
    try { localStorage.setItem(this.key, JSON.stringify(this.data)); } catch (e) {}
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

  /* ----- demo data so the app is usable before the backend is connected ----- */
  seed: function () {
    var LOCS = [
      "A/2, Nilgiri, Wadala Truck Terminal, Sion, Mumbai 400037",
      "10, Senapati Bapat Marg, Dadar West, Mumbai 400028",
      "Dadar, Western Railway Station, Dadar East, Mumbai 400014",
      "9/11, Sheriff Devji St, Masjid Bandar West, Mumbai 400003",
      "520, near Andheri Railway Station, Andheri West, Mumbai 400058"];
    var SEED = [
      ["Admin (Office)", "9000000000", "Manager - Admin", "Back Office", "01/04/2019", "admin"],
      ["Anish Varma", "8081305254", "Salesman", "Sales", "25/11/2020", "staff"],
      ["Arun Chandrakant Kokare", "9834532363", "Salesman", "Sales", "02/04/2021", "staff"],
      ["Arun Rajbhar", "9619265163", "Salesman", "Sales", "14/07/2022", "staff"],
      ["Divyadharsini Ganesh Nadar", "9867549184", "Junior MIS", "MIS", "15/09/2026", "staff"],
      ["Gojiri Raut", "8928993556", "Back office", "Back Office", "09/01/2024", "staff"],
      ["Gopika Devendra", "9324141014", "Office Admin", "Back Office", "21/06/2023", "staff"],
      ["Hemant Sati", "9520715480", "Salesman", "Sales", "25/11/2020", "staff"],
      ["Meena Bisht", "7506472262", "Billing Department", "Billing", "03/03/2022", "staff"],
      ["Neelam", "9076023626", "Billing Department", "Billing", "19/08/2023", "staff"],
      ["Rohini", "9000000002", "Office Admin", "Back Office", "02/01/2023", "staff"],
      ["Salim", "9000000003", "Godown Staff", "Godown", "10/06/2024", "staff"]];

    function pad(n) { return n < 10 ? "0" + n : "" + n; }
    function key(y, m, d) { return y + "-" + pad(m + 1) + "-" + pad(d); }
    function m2t(m) { var h = Math.floor(m / 60); return pad(h % 12 || 12) + ":" + pad(m % 60) + " " + (h >= 12 ? "PM" : "AM"); }
    function rnd(s) { var x = Math.sin(s) * 10000; return x - Math.floor(x); }

    var staff = SEED.map(function (r, i) {
      return { id: "E" + pad(i + 1), name: r[0], phone: r[1], desg: r[2], dept: r[3], doj: r[4],
               role: r[5], type: "Full Time", sin: CONFIG.SHIFT.in, sout: CONFIG.SHIFT.out, active: true };
    });
    var att = {}, today = new Date();
    staff.forEach(function (s, si) {
      att[s.id] = {};
      [[2026, 10], [2026, 11]].forEach(function (ym) {
        var y = ym[0], m = ym[1], last = new Date(y, m + 1, 0).getDate();
        for (var d = 1; d <= last; d++) {
          var dt = new Date(y, m, d), k = key(y, m, d);
          if (dt > today) continue;
          if (dt.getDay() === 0) { att[s.id][k] = { status: "W", punches: [] }; continue; }
          var r = rnd(si * 77 + m * 31 + d);
          if (r < 0.07) { att[s.id][k] = { status: "A", punches: [] }; continue; }
          if (r > 0.96) { att[s.id][k] = { status: "L", leave: "L", punches: [] }; continue; }
          var inM = 9 * 60 + 30 + Math.round(rnd(si * 13 + d) * 45), outM = 19 * 60 + Math.round(rnd(si * 5 + d) * 40) - 15;
          att[s.id][k] = { status: "P", late: inM > 9 * 60 + 45, punches: [
            { k: "In", t: m2t(inM), loc: LOCS[(si + d) % LOCS.length] },
            { k: "Out", t: m2t(outM), loc: LOCS[(si + d + 2) % LOCS.length] }] };
        }
      });
      var tk = key(today.getFullYear(), today.getMonth(), today.getDate());
      if (att[s.id][tk]) {
        if (si % 4 === 1) att[s.id][tk] = { status: "", punches: [] };
        else if (si % 3 !== 0 && att[s.id][tk].punches.length === 2) att[s.id][tk].punches = [att[s.id][tk].punches[0]];
      }
    });
    return { staff: staff, att: att, queue: [], leaves: [
      { id: 1, emp: "E05", type: "Casual Leave", from: "2027-01-02", to: "2027-01-02", reason: "Family function", status: "Pending", on: "28 Dec 2026" },
      { id: 2, emp: "E09", type: "Sick Leave", from: "2026-12-30", to: "2026-12-31", reason: "Fever, doctor advised rest", status: "Pending", on: "29 Dec 2026" },
      { id: 3, emp: "E02", type: "Privilege Leave", from: "2026-12-24", to: "2026-12-24", reason: "Personal work", status: "Approved", on: "20 Dec 2026" }
    ], updated: new Date().toISOString() };
  }
};

/* ---------------- backend sync (Apps Script) ---------------- */
var Sync = {
  online: function () { return !!CONFIG.API_URL && navigator.onLine && !!Session.token(); },

  /* queue a change; sent now if online, otherwise on the next successful sync */
  push: function (kind, payload) {
    var d = DB.load();
    d.queue.push({ kind: kind, payload: payload, at: new Date().toISOString() });
    DB.save();
    if (this.online()) this.flush();
  },

  flush: function () {
    if (!this.online()) return Promise.resolve(false);
    var d = DB.load(); if (!d.queue.length) return Promise.resolve(true);
    var batch = d.queue.slice();
    return fetch(CONFIG.API_URL, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "push", code: CONFIG.COMPANY_CODE, token: Session.token(), batch: batch })
    }).then(function (r) { return r.json(); })
      .then(function () { d.queue = d.queue.slice(batch.length); DB.save(); return true; })
      .catch(function () { return false; });
  },

  /* pull the whole company dataset */
  pull: function () {
    if (!this.online()) return Promise.resolve(false);
    if (!Session.token()) return Promise.resolve(false);
    return fetch(CONFIG.API_URL + "?action=pull&code=" + encodeURIComponent(CONFIG.COMPANY_CODE) +
                 "&token=" + encodeURIComponent(Session.token()))
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.error === "signin") { Session.clear(); location.href = "index.html"; return false; }
        if (!res || !res.ok || !res.data) return false;
        var local = DB.load(), q = local.queue || [];
        DB.data = res.data; DB.data.queue = q; DB.save();
        return true;
      }).catch(function () { return false; });
  },

  /* full round trip: send pending changes, then refresh */
  run: function () {
    var self = this;
    return this.flush().then(function () { return self.pull(); });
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
      return { ok: true, offline: true, user: { id: hit.id, name: hit.name, role: hit.role, forceChange: false } };
    });
  },

  setPassword: function (user, oldPass, newPass) {
    var self = this;
    if (!newPass || newPass.length < 4) return Promise.resolve({ ok: false, message: "Use at least 4 characters." });
    if (!CONFIG.API_URL || !navigator.onLine) return Promise.resolve({ ok: false, message: "Need a connection to change your password." });
    return fetch(CONFIG.API_URL, {
      method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "setpass", code: CONFIG.COMPANY_CODE, token: Session.token(), oldPass: oldPass, newPass: newPass })
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (res && res.ok) return self.remember(user, newPass, { id: user, name: (Session.get() || {}).name, role: (Session.get() || {}).role })
        .then(function () { return { ok: true }; });
      return { ok: false, message: res && res.error === "bad password" ? "Current password is wrong." : "Could not change the password." };
    }).catch(function () { return { ok: false, message: "Could not reach the office sheet." }; });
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

  /* coordinates -> "A/2, Nilgiri, Wadala Truck Terminal, Sion, Mumbai, Maharashtra 400037, India" */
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
      if (onStep) onStep("Finding address…");
      return Geo.reverse(f.lat, f.lon).then(function (addr) {
        return { text: addr || (f.lat.toFixed(5) + ", " + f.lon.toFixed(5)), lat: f.lat, lon: f.lon, acc: f.acc };
      });
    });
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
