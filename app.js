// Bogotá Bici v0.7: a static app, no build step and no API keys.
// Free services called straight from the browser:
//   BRouter (routing, OSM way tags, turn hints), Nominatim / Photon (place search and street names),
//   IDU map server via IDECA (official ciclorruta network), Overpass (bike shops, pumps),
//   OpenFreeMap (base map, falls back to OSM raster tiles).
// Community reports are shared between all riders through a free Supabase project (no account needed).
// The same project receives anonymous usage stats (riders can turn them off) and "this stretch is wrong" flags.
// sw.js keeps the app and the map areas already seen working with weak or no signal.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtKm = (m) => dec(m / 1000) + ' km';
const fmtM = (m) => (m < 950 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : fmtKm(m));
const fmtMin = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const clock = (d) => d.toLocaleTimeString(LANG === 'en' ? 'en-US' : 'es-CO', { hour: 'numeric', minute: '2-digit' });
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const QS = new URLSearchParams(location.search);
const SIM = QS.has('sim'); // ?sim=1 replays the route instead of using GPS (for testing navigation at a desk)
const NOSTATS = SIM || QS.has('nostats'); // test runs don't send usage stats

const BOGOTA = [-74.0721, 4.6611];
const BBOX = { w: -74.25, s: 4.45, e: -73.98, n: 4.85 };
const TYPES = {
  ex: { get label() { return L('Ciclorruta exclusiva'); }, get short() { return L('Exclusiva'); }, color: '#0B5D52' },
  sh: { get label() { return L('Compartida con peatones'); }, get short() { return L('Con peatones'); }, color: '#3B82C4' },
  pa: { get label() { return L('Carril pintado'); }, get short() { return L('Pintado'); }, color: '#E8A33D' },
  ca: { get label() { return L('Con carros'); }, get short() { return L('Con carros'); }, color: '#C2410C' },
  // only when planning for the Sunday/holiday Ciclovía: streets closed to cars 7 a.m. to 2 p.m.
  cv: { get label() { return L('Ciclovía (domingos y festivos)'); }, get short() { return L('Ciclovía'); }, color: '#65A30D' },
};
const ORDER = ['cv', 'ex', 'sh', 'pa', 'ca'];
const MODES = {
  infra: { get label() { return L('Más ciclorruta'); }, profile: 'safety' },
  balanced: { get label() { return L('Equilibrada'); }, profile: 'trekking' },
  fast: { get label() { return L('Más rápida'); }, profile: 'fastbike' },
  cv: { get label() { return L('Por la Ciclovía'); }, profile: 'safety' },
};
const MODE_KEYS = ['infra', 'balanced', 'fast']; // the three BRouter routes; 'cv' is added when planning for the Ciclovía
const modeKeys = () => (S.cvPlan ? ['cv', ...MODE_KEYS] : MODE_KEYS);
const PACE = { calm: { get label() { return L('Tranquilo'); }, f: 1.2 }, normal: { get label() { return L('Normal'); }, f: 1 }, quick: { get label() { return L('Rápido'); }, f: 0.85 } };

const ICONS = {
  warn: '<svg viewBox="0 0 24 24"><path d="M12 3L2 20h20L12 3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
  go: '<svg viewBox="0 0 24 24"><path d="M12 2l7 19-7-4-7 4 7-19z" fill="currentColor"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3z"/></svg>',
  alt: '<svg viewBox="0 0 24 24"><path d="M6 20V9a5 5 0 0 1 5-5h7M15 1l3 3-3 3"/><path d="M18 20v-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  sound: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  mute: '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  overview: '<svg viewBox="0 0 24 24"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/></svg>',
  via: '<svg viewBox="0 0 24 24"><path d="M4 20c4-8 12-2 16-14"/><rect x="10" y="10.5" width="5" height="5" rx="1" transform="rotate(45 12.5 13)" fill="currentColor"/></svg>',
  locate: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>',
  round: '<svg viewBox="0 0 24 24"><circle cx="12" cy="10" r="4"/><path d="M12 22v-8M15 7l4-4M16 3h3v3"/></svg>',
  wrench: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4 2.6-2.6z"/></svg>',
  tyre: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5M12 16v5M3 12h5M16 12h5"/></svg>',
  pump: '<svg viewBox="0 0 24 24"><path d="M8 21V7h6v5H8"/><path d="M14 9h3l2 3v6"/></svg>',
  pothole: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="14" rx="9" ry="4"/><path d="M7 13.5c1.5 1 3 1.2 5 1.2s3.5-.3 5-1.2"/></svg>',
  closure: '<svg viewBox="0 0 24 24"><path d="M3 10h18v5H3z"/><path d="M6 15v5M18 15v5M7 10l3-5M14 10l3-5"/></svg>',
  missing: '<svg viewBox="0 0 24 24"><path d="M3 12h6M15 12h6"/><path d="M10 9l4 6M14 9l-4 6"/></svg>',
  theft: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  other: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/></svg>',
  bike: '<svg viewBox="0 0 24 24"><circle cx="5.5" cy="16.5" r="3.5"/><circle cx="18.5" cy="16.5" r="3.5"/><path d="M5.5 16.5L9 9h6l3.5 7.5M9 9l3 7.5h-6.5M15 9l-1-3h-2.5"/></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
};
const REPORT_TYPES = {
  pothole: { get label() { return L('Hueco'); }, icon: ICONS.pothole },
  closure: { get label() { return L('Obra o cierre'); }, icon: ICONS.closure },
  missing: { get label() { return L('Falta conexión'); }, icon: ICONS.missing },
  danger: { get label() { return L('Cruce peligroso'); }, icon: ICONS.warn },
  theft: { get label() { return L('Robo frecuente'); }, icon: ICONS.theft },
  other: { get label() { return L('Otro'); }, icon: ICONS.other },
};

// ---------------------------------------------------------------- state
const S = {
  A: null, B: null,          // { lng, lat, label }
  routes: { infra: null, balanced: null, fast: null },
  alt: { infra: 0, balanced: 0, fast: 0 },
  mode: MODES[QS.get('m')] ? QS.get('m') : 'infra',
  view: null,                // see VIEWS
  snap: 'peek',              // bottom sheet: 'peek' | 'half' | 'full'
  layers: { idu: true, reports: true, cv: false },
  cvPlan: false,             // plan routes for the Sunday/holiday Ciclovía (on by itself on those days, until 2 p.m.)
  prefs: { pace: 'normal', voice: true, stats: true, ...LS.get('bb_prefs', {}) },
  saved: LS.get('bb_saved', []),
  reports: loadReports(),
  draftType: 'pothole',
  current: null,             // report or place being shown
  stepsTab: 'tramos',        // 'tramos' | 'turns'
  sel: null,                 // selected row in the steps view
  fit: null,                 // coordinates the map is fitted to (refit when the sheet moves)
  names: new Map(LS.get('bb_names', [])), // street name cache (kept between visits, for weak signal)
  errorMsg: '',
};
const markers = { A: null, B: null, reports: [], services: [] };
let map, geoCtl;
const cur = () => S.routes[S.mode];
const pace = () => (PACE[S.prefs.pace] || PACE.normal).f;
const wide = () => innerWidth >= 900;

// ---------------------------------------------------------------- helpers
function toast(msg, ms = 3500) {
  const t = $('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
async function fetchT(url, opts = {}, ms = 15000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  if (opts.signal) opts.signal.addEventListener('abort', () => c.abort(), { once: true }); // caller can cancel too
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}
function dist(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLng = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// project p onto segment a-b (flat approximation, fine at city scale)
function proj(p, a, b) {
  const kx = 111320 * Math.cos(p[1] * Math.PI / 180), ky = 110540;
  const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, bx = (b[0] - p[0]) * kx, by = (b[1] - p[1]) * ky;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
  return { t, d: Math.hypot(ax + t * dx, ay + t * dy), p: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] };
}
function distToLine(p, coords) {
  let best = Infinity;
  for (let i = 0; i < coords.length - 1; i++) best = Math.min(best, proj(p, coords[i], coords[i + 1]).d);
  if (coords.length === 1) best = dist(p, coords[0]);
  return best;
}
function bearing(a, b) {
  const r = Math.PI / 180, y = Math.sin((b[0] - a[0]) * r) * Math.cos(b[1] * r);
  const x = Math.cos(a[1] * r) * Math.sin(b[1] * r) - Math.sin(a[1] * r) * Math.cos(b[1] * r) * Math.cos((b[0] - a[0]) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
function pinEl(cls, html) {
  const d = document.createElement('div');
  d.className = 'pin ' + cls; d.innerHTML = html; return d;
}
function lineLength(coords) { let d = 0; for (let i = 1; i < coords.length; i++) d += dist(coords[i - 1], coords[i]); return d; }
function pointAlong(coords, frac) {
  const target = lineLength(coords) * frac;
  let d = 0;
  for (let i = 1; i < coords.length; i++) {
    const s = dist(coords[i - 1], coords[i]);
    if (d + s >= target) { const t = s ? (target - d) / s : 0; return [coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1])]; }
    d += s;
  }
  return coords[coords.length - 1];
}
// point at a given distance along a parsed route
function pointAtDist(r, d) {
  d = Math.max(0, Math.min(r.cum[r.cum.length - 1], d));
  let lo = 0, hi = r.cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (r.cum[mid] <= d) lo = mid; else hi = mid; }
  const s = r.cum[hi] - r.cum[lo], t = s ? (d - r.cum[lo]) / s : 0;
  const a = r.coords[lo], b = r.coords[hi];
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}
function sliceByDist(r, d0, d1) {
  const out = [pointAtDist(r, d0)];
  for (let i = 0; i < r.coords.length; i++) if (r.cum[i] > d0 && r.cum[i] < d1) out.push(r.coords[i]);
  out.push(pointAtDist(r, d1));
  return out;
}

// ---------------------------------------------------------------- path types from OSM tags
function classify(tagStr) {
  const t = {};
  for (const kv of tagStr.split(' ')) { const i = kv.indexOf('='); if (i > 0) t[kv.slice(0, i)] = kv.slice(i + 1); }
  const hw = t.highway || '';
  const yes = (v) => ['yes', 'designated', 'permissive'].includes(v);
  if (hw === 'cycleway') return yes(t.foot) && t.segregated !== 'yes' ? 'sh' : 'ex';
  if (['footway', 'path', 'pedestrian', 'steps', 'track', 'bridleway', 'corridor'].includes(hw)) return 'sh';
  const cw = ['cycleway', 'cycleway:right', 'cycleway:left', 'cycleway:both'].map((k) => t[k]).filter(Boolean);
  if (cw.includes('track')) return 'ex';
  if (cw.some((v) => v === 'lane' || v === 'opposite_lane')) return 'pa';
  return 'ca';
}

// ---------------------------------------------------------------- routing (BRouter)
let routeSeq = 0;
async function brouter(profile, pts, alt = 0) {
  const ll = pts.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join('|');
  const url = `https://brouter.de/brouter?lonlats=${ll}&profile=${profile}&alternativeidx=${alt}&format=geojson&timode=2`;
  let res;
  try { res = await fetchT(url, {}, 30000); } catch (e) {
    // no signal (or BRouter down): use this exact route from an earlier search, if this phone has it
    const old = await routeCache('get', url);
    if (old) { S.fromCache = true; return parseRoute(JSON.parse(old)); }
    throw Object.assign(new Error(navigator.onLine === false ? L('Sin conexión.') : String(e.message || e)), { offline: true });
  }
  const text = await res.text();
  if (!res.ok || !text.startsWith('{')) throw new Error(text.slice(0, 200) || `BRouter ${res.status}`);
  routeCache('put', url, text);
  return parseRoute(JSON.parse(text));
}
// the last ~30 routes found, kept on the phone (Cache API) so saved and recent routes open without signal
async function routeCache(op, url, text) {
  try {
    if (!window.caches) return null;
    const c = await caches.open('bb-routes');
    if (op === 'get') { const r = await c.match(url); return r ? await r.text() : null; }
    await c.put(url, new Response(text, { headers: { 'content-type': 'application/json' } }));
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - 30))) await c.delete(k);
  } catch { /* storage full or not allowed: just don't cache */ }
  return null;
}
function parseRoute(gj) {
  const f = gj.features[0];
  const coords = f.geometry.coordinates.map((c) => [c[0], c[1]]);
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + dist(coords[i - 1], coords[i]));
  const msgs = f.properties.messages;
  const H = msgs[0], iTags = H.indexOf('WayTags'), iDist = H.indexOf('Distance');
  const segs = []; // { t, d, i0, i1, coords }
  let from = 0;
  for (let k = 1; k < msgs.length; k++) {
    const lon = +msgs[k][0] / 1e6, lat = +msgs[k][1] / 1e6;
    let j = from;
    while (j < coords.length - 1 && !(Math.abs(coords[j][0] - lon) < 2e-6 && Math.abs(coords[j][1] - lat) < 2e-6)) j++;
    if (k === msgs.length - 1) j = coords.length - 1;
    const t = classify(msgs[k][iTags] || '');
    const d = +msgs[k][iDist] || 0;
    if (j > from) {
      const last = segs[segs.length - 1];
      if (last && last.t === t) { last.d += d; last.i1 = j; last.coords.push(...coords.slice(from + 1, j + 1)); }
      else segs.push({ t, d, i0: from, i1: j, coords: coords.slice(from, j + 1) });
    } else if (segs.length) segs[segs.length - 1].d += d;
    from = j;
  }
  const length = +f.properties['track-length'];
  const { totals, pct } = shares(segs);
  // turn instructions from BRouter voice hints: [coordIndex, command, roundaboutExit, distance, angle]
  const man = [];
  for (const v of f.properties.voicehints || []) {
    const [i, cmd, exit, , angle] = v.map(Number);
    if (!(i > 0 && i < coords.length - 1)) continue;
    if (exit > 0 || cmd === 8 || cmd === 9 || Math.abs(angle) >= 25) man.push({ i, cmd, exit, angle, at: cum[i] });
  }
  man.push({ i: coords.length - 1, arrive: true, at: cum[cum.length - 1] });
  const times = (f.properties.times || []).map(Number);
  return {
    id: ++routeSeq, coords, cum, segs, totals, pct, length, man,
    times: times.length === coords.length ? times : null,
    time: +f.properties['total-time'],
    ascend: +f.properties['filtered ascend'] || 0,
    noCars: 100 - pct.ca,
  };
}
function shares(segs) {
  const totals = { cv: 0, ex: 0, sh: 0, pa: 0, ca: 0 };
  for (const s of segs) totals[s.t] += s.d;
  const sum = Object.values(totals).reduce((a, b) => a + b, 0) || 1;
  const pct = {};
  for (const k of ORDER) pct[k] = Math.round((totals[k] / sum) * 100);
  return { totals, pct };
}
const rTime = (r) => r.time * pace();
// Among all routes found, "fast" = least time and "infra" = most car-free share (ties keep the profile's own route).
function pickBest(got) {
  if (!got.length) return;
  const byTime = [...got].sort((a, b) => a.time - b.time || (a.src.mode === 'fast' ? -1 : 1))[0];
  if (!S.routes.fast || byTime.time < S.routes.fast.time) S.routes.fast = byTime;
  if (S.routes.fast.src.mode === 'fast') S.alt.fast = S.routes.fast.src.alt;
  const byCarFree = [...got].sort((a, b) => b.noCars - a.noCars || (a.src.mode === 'infra' ? -1 : 1))[0];
  if (!S.routes.infra || byCarFree.noCars > S.routes.infra.noCars) S.routes.infra = byCarFree;
}

async function computeRoutes() {
  if (!S.A || !S.B) return;
  S.routes = { infra: null, balanced: null, fast: null, cv: null };
  S.alt = { infra: 0, balanced: 0, fast: 0, cv: 0 };
  S.sel = null;
  S.fromCache = false;
  const seq = (computeRoutes.seq = (computeRoutes.seq || 0) + 1), wanted = S.mode;
  drawRoutes();
  show('loading');
  if (S.cvPlan) await loadCiclovia().catch(() => null);
  // BRouter's profiles minimise their own "cost", not travel time, so "fastbike" is not always the quickest
  // (e.g. it can take a longer road that it rates better). Ask for one extra fastbike alternative and then
  // show as "Más rápida" the quickest of every route we got, and as "Más ciclorruta" the one with most
  // car-free km. That way the Fastest card is never slower than the other two.
  const jobs = [...MODE_KEYS.map((k) => [k, MODES[k].profile, 0]), ['fast', MODES.fast.profile, 1]];
  const res = await Promise.allSettled(jobs.map(([, profile, alt]) => brouter(profile, wp(), alt)));
  const got = [];
  res.forEach((r, i) => { if (r.status === 'fulfilled') { r.value.src = { mode: jobs[i][0], alt: jobs[i][2] }; got.push(r.value); } });
  got.forEach(withCv);
  for (const k of MODE_KEYS) S.routes[k] = got.find((r) => r.src.mode === k && r.src.alt === 0) || null;
  pickBest(got);
  if (!MODE_KEYS.some((k) => S.routes[k])) {
    console.error(res);
    const offline = res.some((r) => r.reason?.offline);
    S.errorMsg = offline ? L('Sin conexión. Las rutas que ya buscaste en este teléfono se abren sin señal; esta todavía no.') : String(res[0].reason?.message || res[0].reason || 'Error');
    track('route_fail', { offline });
    show('error');
    return;
  }
  if (!cur()) S.mode = modeKeys().find((k) => S.routes[k]);
  show('route');
  drawRoutes(true);
  if (S.fromCache) toast(L('Sin conexión: mostrando la ruta guardada en este teléfono.'), 4500);
  const r0 = S.routes.infra || cur();
  track('route_search', { km: +(r0.length / 1000).toFixed(1), via: S.via ? (S.via.street ? 'street' : 'point') : null, routes: MODE_KEYS.filter((k) => S.routes[k]).length, cached: S.fromCache, cv: S.cvPlan || undefined });
  checkIdu(); // in the background: stretches "with cars" where the city's map has a ciclorruta
  // planning for the Ciclovía: a fourth route that rides as much of it as makes sense (not with "pass through").
  // Asked after the others (BRouter dislikes many requests at once); its card says "buscando…" meanwhile.
  if (S.cvPlan && !S.via) {
    S.routes.cv = undefined;
    if (S.view === 'route') rerender();
    const A = [S.A.lng, S.A.lat], B = [S.B.lng, S.B.lat];
    let r = null;
    for (let tries = 0; tries < 2 && !r; tries++) {
      try { r = await cvRoute(A, B); break; } catch (e) { console.warn('ciclovía', e); if (tries === 0) await new Promise((ok) => setTimeout(ok, 1500)); }
    }
    if (seq !== computeRoutes.seq) return;
    if (r) r.src = { mode: 'cv', alt: 0 };
    S.routes.cv = r;
    if (r && wanted === 'cv') S.mode = 'cv';
    if (S.mode === 'cv' && !r) S.mode = 'infra';
    track('cv_route', { found: !!r, cv_km: r ? +(r.totals.cv / 1000).toFixed(1) : 0 });
    if (S.view === 'route') { rerender(); drawRoutes(S.mode === 'cv'); }
  }
}
async function nextAlternative() {
  const k = S.mode;
  if (k === 'cv') { toast(L('Para la Ciclovía hay una sola opción. Prueba “Pasar por” en otra ruta.')); return; }
  const idx = (S.alt[k] + 1) % 4;
  toast(L('Buscando otra alternativa…'), 2000);
  try {
    const r = withCv(await brouter(MODES[k].profile, wp(), idx));
    const same = S.routes[k] && Math.abs(r.length - S.routes[k].length) < 30;
    S.alt[k] = idx; S.routes[k] = r; S.sel = null;
    show('route'); drawRoutes(true);
    if (same) toast(L('Esta alternativa es casi igual a la anterior.'));
    checkIdu();
  } catch { toast(L('No hay más alternativas para esta ruta.')); }
}

function routeFC(r) {
  return { type: 'FeatureCollection', features: r ? r.segs.map((s) => ({ type: 'Feature', properties: { t: s.t, color: TYPES[s.t].color }, geometry: { type: 'LineString', coordinates: s.coords } })) : [] };
}
function drawRoutes(fit) {
  if (!map?.getSource('route')) return;
  const main = cur();
  const alts = modeKeys().filter((k) => k !== S.mode && S.routes[k] && (!main || Math.abs(S.routes[k].length - main.length) > 30));
  map.getSource('route-alt').setData({
    type: 'FeatureCollection',
    features: alts.map((k) => ({ type: 'Feature', properties: { mode: k }, geometry: { type: 'LineString', coordinates: S.routes[k].coords } })),
  });
  map.getSource('route').setData(routeFC(main));
  if (map.getLayer('cv-line')) map.setPaintProperty('cv-line', 'line-opacity', main ? 0.4 : 0.85); // the route stands out over the network
  highlight(null);
  if (fit && main) fitTo(main.coords);
}
function highlight(coords) {
  map?.getSource('hl')?.setData({ type: 'FeatureCollection', features: coords ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [] });
}

// ---------------------------------------------------------------- fitting the map into the area the sheet leaves visible
function visibleBox() {
  const topEl = N.on ? $('navTop') : $('quick');
  const top = topEl.getBoundingClientRect().bottom;
  let bottom = 0;
  if (N.on) bottom = $('navBottom').offsetHeight;
  else if (!$('sheet').hidden && !wide()) bottom = parseFloat($('sheet').style.height) || $('sheet').offsetHeight;
  return { top, bottom };
}
function fitTo(coords, opts = {}) {
  if (!coords?.length) return;
  S.fit = coords;
  const b = new maplibregl.LngLatBounds();
  coords.forEach((c) => b.extend(c));
  const p0 = map.getPadding();
  if (p0.top || p0.bottom || p0.left || p0.right) map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  let pad;
  if (wide() && !N.on) pad = { top: 60, bottom: 60, left: 470, right: 80 };
  else {
    const v = visibleBox();
    pad = { top: v.top + 28, bottom: v.bottom + 28, left: 36, right: N.on ? 36 : 68 };
    if (innerHeight - pad.top - pad.bottom < 90) pad.bottom = Math.max(10, innerHeight - pad.top - 90);
  }
  map.fitBounds(b, { padding: pad, maxZoom: opts.maxZoom || 17, duration: 500, bearing: 0, pitch: 0 });
}

// ---------------------------------------------------------------- bottom sheet (peek / half / full, draggable)
const GRAB = 24;
function sheetHeights() {
  const body = $('sheetBody');
  const content = GRAB + body.scrollHeight;
  const peekEl = body.querySelector('[data-peek]');
  const peek = Math.min(content, peekEl ? GRAB + peekEl.offsetTop + peekEl.offsetHeight + 14 : 180);
  const half = Math.max(peek, Math.min(content, Math.round(innerHeight * 0.52)));
  const full = Math.max(half, Math.min(content, innerHeight - 64));
  return { peek, half, full };
}
function setSnap(s) {
  S.snap = s;
  const el = $('sheet');
  el.dataset.snap = s;
  if (wide()) { el.style.height = ''; return; }
  const h = sheetHeights()[s];
  el.style.height = h + 'px';
  document.body.classList.toggle('sheet-full', s === 'full' && h > innerHeight - $('quick').getBoundingClientRect().bottom - 8);
  $('sheetBody').style.overflowY = s === 'full' || sheetHeights().full === sheetHeights()[s] ? 'auto' : 'hidden';
  afterSheetMove();
}
function afterSheetMove() {
  placePin();
  clearTimeout(afterSheetMove.t);
  afterSheetMove.t = setTimeout(() => { placePin(); if (S.fit && !N.on) fitTo(S.fit, { maxZoom: S.fitMaxZoom }); }, 280);
}
function wireSheetDrag() {
  const el = $('sheet'), body = $('sheetBody');
  let st = null;
  el.addEventListener('touchstart', (e) => {
    if (wide() || e.touches.length > 1) { st = null; return; }
    const y = e.touches[0].clientY;
    st = { y, x: e.touches[0].clientX, h: el.offsetHeight, grab: !!e.target.closest('.grab'), mode: null, lastY: y, lastT: performance.now(), vy: 0 };
  }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (!st) return;
    const y = e.touches[0].clientY, dy = y - st.y, dx = e.touches[0].clientX - st.x;
    if (!st.mode) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      st.H = sheetHeights();
      if (Math.abs(dx) > Math.abs(dy)) st.mode = 'none';
      else if (st.grab) st.mode = 'drag';
      else if (dy < 0) st.mode = st.h < st.H.full - 2 ? 'drag' : 'scroll';
      else st.mode = body.scrollTop <= 0 ? 'drag' : 'scroll';
      if (st.mode === 'drag') el.classList.add('dragging');
    }
    if (st.mode !== 'drag') return;
    if (e.cancelable) e.preventDefault();
    el.style.height = Math.max(st.H.peek * 0.7, Math.min(st.H.full, st.h - dy)) + 'px';
    const now = performance.now();
    st.vy = (y - st.lastY) / Math.max(1, now - st.lastT); st.lastY = y; st.lastT = now;
  }, { passive: false });
  const end = () => {
    if (!st) return;
    const s = st; st = null;
    if (s.mode !== 'drag') return;
    el.classList.remove('dragging');
    const h = el.offsetHeight, H = s.H;
    let snap;
    if (s.vy > 0.4) snap = h > H.half + 4 ? 'half' : 'peek';
    else if (s.vy < -0.4) snap = h < H.half - 4 ? 'half' : 'full';
    else snap = ['peek', 'half', 'full'].sort((a, b) => Math.abs(h - H[a]) - Math.abs(h - H[b]))[0];
    setSnap(snap);
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
  el.querySelector('.grab').addEventListener('click', () => setSnap(S.snap === 'peek' ? 'half' : 'peek'));
  addEventListener('resize', () => { if (!$('sheet').hidden) setSnap(S.snap); });
}

// ---------------------------------------------------------------- points A / B
function makeMarker(which, p) {
  if (markers[which]) markers[which].remove();
  const m = new maplibregl.Marker({ element: pinEl(which.toLowerCase(), which), draggable: true }).setLngLat([p.lng, p.lat]).addTo(map);
  m.on('dragend', () => setPoint(which, m.getLngLat()));
  markers[which] = m;
}
function setPoint(which, lngLat, label, quiet = false) {
  S[which] = { lng: lngLat.lng, lat: lngLat.lat, label: label || L('Punto en el mapa') };
  makeMarker(which, S[which]);
  $(which === 'A' ? 'from' : 'to').value = S[which].label;
  if (!label) reverseName(lngLat).then((n) => { if (n && S[which] && S[which].lng === lngLat.lng) { S[which].label = n; $(which === 'A' ? 'from' : 'to').value = n; } });
  document.body.classList.toggle('has-route', !!(S.A && S.B));
  if (S.A && S.B) computeRoutes();
  else if (!quiet) toast(which === 'A' ? L('Ahora elige el destino: búscalo o toca el mapa.') : L('Ahora elige el origen.'));
}
function clearAll() {
  for (const w of ['A', 'B']) { if (markers[w]) markers[w].remove(); markers[w] = null; S[w] = null; }
  clearVia(false);
  $('from').value = ''; $('to').value = '';
  S.routes = { infra: null, balanced: null, fast: null, cv: null };
  S.fit = null;
  document.body.classList.remove('has-route');
  drawRoutes(); show(S.saved.length ? 'home' : null);
}

// ---------------------------------------------------------------- Nominatim (1 request per second, shared queue)
// One scheduler for every Nominatim call so searches and name lookups never share a second.
// Searches go to the front of the line; street-name lookups wait behind them.
const nomCache = new Map();
const nomJobs = { hi: [], lo: [] };
let nomBusy = false;
function nomRun() {
  if (nomBusy) return;
  const job = nomJobs.hi.shift() || nomJobs.lo.shift();
  if (!job) return;
  nomBusy = true;
  job().finally(() => setTimeout(() => { nomBusy = false; nomRun(); }, 1100));
}
function nomEnqueue(fn, hi) {
  return new Promise((ok, fail) => {
    nomJobs[hi ? 'hi' : 'lo'].push(() => fn().then(ok, fail));
    nomRun();
  });
}
function nomSearch(url) {
  return nomEnqueue(async () => {
    const r = await fetchT(url, {}, 12000);
    if (r.status === 429) throw new Error('busy');
    if (!r.ok) throw new Error('Nominatim ' + r.status);
    return r.json();
  }, true);
}
function nomReverse(lat, lng, zoom, poly) {
  const k = `${zoom}${poly ? 'p' : ''}:${lat.toFixed(5)},${lng.toFixed(5)}`;
  if (nomCache.has(k)) return nomCache.get(k);
  const p = nomEnqueue(async () => {
    try {
      const r = await fetchT(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(6)}&lon=${lng.toFixed(6)}&zoom=${zoom}&accept-language=es${poly ? '&polygon_geojson=1&polygon_threshold=0.00003' : ''}`, {}, 8000);
      return await r.json();
    } catch { return null; }
  }, false);
  nomCache.set(k, p);
  return p;
}
const roadOf = (j) => { const a = j?.address || {}; return a.road || a.pedestrian || a.cycleway || a.footway || a.path || null; };
function geoDist(p, g) {
  if (!g) return Infinity;
  const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' || g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : g.type === 'Point' ? [[g.coordinates]] : [];
  return Math.min(Infinity, ...lines.map((l) => distToLine(p, l)));
}
async function reverseName(ll) {
  const j = await nomReverse(ll.lat, ll.lng, 18, false);
  const a = j?.address || {};
  const road = roadOf(j);
  return road ? `${road}${a.house_number ? ' ' + a.house_number : ''}` : (j?.name || null);
}
// Name of the street a point on the route runs along. A major avenue wins only if the
// point really lies on it (cycleways beside avenues are often unnamed in OSM).
async function streetAt([lng, lat]) {
  const major = await nomReverse(lat, lng, 16, true);
  const n = roadOf(major);
  if (n && geoDist([lng, lat], major.geojson) < 35) return n;
  const minor = await nomReverse(lat, lng, 17, true);
  const m = roadOf(minor);
  if (m && geoDist([lng, lat], minor.geojson) < 35) return m;
  return null;
}
async function tramoName(s) {
  const k = key(s);
  if (S.names.has(k)) return S.names.get(k);
  if (s.cvName) return tramoLabel(s);
  const n = s.d > 1500 ? 3 : 1;
  const found = [];
  for (let q = 1; q <= n; q++) { const nm = await streetAt(pointAlong(s.coords, q / (n + 1))); if (nm) found.push(nm); }
  let name = null;
  if (found.length) {
    const count = new Map(); found.forEach((x) => count.set(x, (count.get(x) || 0) + 1));
    const top = [...count].sort((a, b) => b[1] - a[1])[0];
    name = top[1] > 1 || count.size === 1 ? top[0] : `${found[0]} → ${found[found.length - 1]}`;
  }
  S.names.set(k, name || null);
  return tramoLabel(s);
}
async function turnName(r, m) {
  if (m.arrive) return null;
  const k = 'turn:' + pointAtDist(r, m.at + 25).map((x) => x.toFixed(4)).join(',');
  if (S.names.has(k)) return S.names.get(k);
  const n = await streetAt(pointAtDist(r, m.at + 25));
  S.names.set(k, n);
  return n;
}

// ---------------------------------------------------------------- "Pasar por": a street or a point the route must go through
// S.via = { label, street: bool, pts: [[lng, lat], ...] }. A street becomes an entry point (closest to A),
// an exit point (closest to B) and points every ~2 km between them, so the route rides along it.
const wp = () => [[S.A.lng, S.A.lat], ...(S.via?.pts || []), [S.B.lng, S.B.lat]];
function nearestOnLines(p, lines) {
  let best = { d: Infinity, p: null };
  for (const l of lines) for (let i = 0; i < l.length - 1; i++) { const q = proj(p, l[i], l[i + 1]); if (q.d < best.d) best = q; }
  return best;
}
async function streetLines(name) {
  const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(name)}&viewbox=${BBOX.w},${BBOX.n},${BBOX.e},${BBOX.s}&bounded=1&limit=40&dedupe=0&countrycodes=co&polygon_geojson=1&polygon_threshold=0.00005&accept-language=es`;
  const j = await nomSearch(u);
  const roads = j.filter((r) => r.category === 'highway' && r.geojson);
  if (!roads.length) return [];
  const main = roads[0].name;
  const lines = [];
  for (const r of roads.filter((x) => x.name === main)) {
    const g = r.geojson;
    if (g.type === 'LineString') lines.push(g.coordinates);
    else if (g.type === 'MultiLineString') lines.push(...g.coordinates);
  }
  return lines;
}
async function streetVia(name) {
  const lines = await streetLines(name);
  if (!lines.length) return null;
  const A = [S.A.lng, S.A.lat], B = [S.B.lng, S.B.lat];
  const entry = nearestOnLines(A, lines).p, exit = nearestOnLines(B, lines).p;
  if (dist(entry, exit) < 400) {
    // short street: the single point with the smallest detour
    let best = null, bestD = Infinity;
    for (const l of lines) for (const q of l) { const d = dist(A, q) + dist(q, B); if (d < bestD) { bestD = d; best = q; } }
    return [best];
  }
  const pts = [entry];
  // dense enough (every ~800 m) that the router can't leave the street between two points for long
  const n = Math.floor(dist(entry, exit) / 800);
  for (let k = 1; k <= n; k++) {
    const t = k / (n + 1), target = [entry[0] + t * (exit[0] - entry[0]), entry[1] + t * (exit[1] - entry[1])];
    const q = nearestOnLines(target, lines);
    if (q.d < 1500) pts.push(q.p);
  }
  pts.push(exit);
  return pts.filter((q, i) => i === 0 || dist(q, pts[i - 1]) > 300);
}
async function setVia(p) {
  $('viaRow').hidden = false;
  $('via').value = p.name;
  S.viaPending = false;
  if (!S.A || !S.B) { toast(L('Elige primero el origen y el destino.')); return; }
  track('via_add', { kind: p.isStreet ? 'street' : 'place' });
  let pts = null;
  if (p.isStreet) {
    toast(L('Buscando {name}…', { name: p.name }), 2500);
    try { pts = await streetVia(p.name); } catch { /* fall back to the point */ }
  }
  // keep the name the rider typed ("Avenida Boyacá") when OSM's main name differs ("Avenida Carrera 72")
  const t = (p.typed || '').trim();
  const label = t.length >= 4 && !p.name.toLowerCase().includes(t.toLowerCase()) ? `${t} (${p.name})` : p.name;
  $('via').value = label;
  S.via = pts ? { label, street: true, pts } : { label, street: false, pts: [[p.lng, p.lat]] };
  drawVia();
  computeRoutes();
}
function setViaPoint(lngLat) {
  S.via = { label: L('Punto en el mapa'), street: false, pts: [[lngLat.lng, lngLat.lat]] };
  S.viaPending = false;
  track('via_add', { kind: 'point' });
  $('viaRow').hidden = false; $('via').value = S.via.label;
  const v = S.via;
  reverseName(lngLat).then((n) => { if (n && S.via === v) { v.label = n; $('via').value = n; if (S.view === 'route') rerender(); } });
  drawVia();
  computeRoutes();
}
function clearVia(recompute = true) {
  const had = !!S.via;
  S.via = null; S.viaPending = false;
  $('via').value = ''; $('viaRow').hidden = true;
  drawVia();
  if (had && recompute && S.A && S.B) computeRoutes();
}
function startVia() {
  S.viaPending = true;
  $('viaRow').hidden = false;
  if (!wide()) setSnap('peek');
  $('via').focus();
  toast(L('Escribe una calle (p. ej. Avenida Boyacá) o un lugar. También puedes tocar el mapa.'), 5000);
}
function drawVia() {
  (markers.via || []).forEach((m) => m.remove());
  markers.via = [];
  if (!S.via || !map) return;
  S.via.pts.forEach((p, i) => {
    const el = pinEl('via' + (S.via.street && i > 0 && i < S.via.pts.length - 1 ? ' mid' : ''), '');
    el.title = S.via.label;
    const m = new maplibregl.Marker({ element: el, draggable: !S.via.street }).setLngLat(p).addTo(map);
    if (!S.via.street) m.on('dragend', () => setViaPoint(m.getLngLat()));
    markers.via.push(m);
  });
}

// ---------------------------------------------------------------- location permission
// Browsers ask for location only when a page requests it, and once a rider says no (or the phone's location
// is off) they never ask again: the page has to say where to turn it back on. So before using the GPS:
// - already allowed: go straight on;
// - never asked: a short pop-up says why; its Allow button makes the browser show its own question;
// - blocked: a pop-up with steps for this phone and browser, and Try again.
function locPermState() {
  try { return navigator.permissions.query({ name: 'geolocation' }).then((s) => s.state, () => 'unknown'); } catch { return Promise.resolve('unknown'); }
}
// Ask the browser (shows its own question when it still can). 'ok' also covers "allowed but no fix yet".
function askBrowserLoc() {
  return new Promise((ok) => navigator.geolocation.getCurrentPosition(() => ok('ok'), (e) => ok(e.code === 1 ? 'denied' : 'ok'),
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 }));
}
function locDevice() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const browser = /CriOS/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /EdgiOS|EdgA|Edg\//.test(ua) ? 'Edge'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return { ios, android, browser };
}
// Step-by-step help for the rider's phone and browser (labels as the phone shows them in Spanish / English)
function locSteps() {
  const { ios, android, browser } = locDevice();
  if (window.BB_NATIVE) return [ // the Android app (native.js): the permission lives in the phone's settings for the app
    L('Toca <b>Abrir ajustes</b> → <b>Permisos</b> → <b>Ubicación</b> → <b>Permitir solo mientras se usa la app</b>.'),
    L('Revisa que la ubicación del teléfono esté encendida: desliza desde arriba de la pantalla y toca <b>Ubicación</b>.'),
    L('Vuelve aquí y toca <b>Reintentar</b>.'),
  ];
  if (ios && browser === 'Safari') return [
    L('En la barra de la dirección, toca el ícono de la izquierda (<b>aA</b> o <b>☰</b>) → <b>Configuración del sitio web</b> → <b>Ubicación</b> → <b>Permitir</b>.'),
    L('Si no funciona: abre <b>Ajustes</b> del iPhone → <b>Privacidad y seguridad</b> → <b>Localización</b>. Debe estar activada, y en <b>Sitios web de Safari</b> elige <b>Al usar la app</b>.'),
    L('Vuelve aquí y toca <b>Reintentar</b>.'),
  ];
  if (ios) return [
    L('Abre <b>Ajustes</b> del iPhone → <b>Privacidad y seguridad</b> → <b>Localización</b>. Debe estar activada.'),
    L('En esa misma lista toca <b>{b}</b> y elige <b>Al usar la app</b>.', { b: browser || 'tu navegador' }),
    L('Vuelve aquí y toca <b>Reintentar</b>. Si sigue bloqueada, toca el ícono junto a la dirección y permite la ubicación.'),
  ];
  if (android) return [
    L('Toca el ícono a la izquierda de la dirección (<b>⚙</b> o el candado) → <b>Permisos</b> → <b>Ubicación</b> → <b>Permitir</b>.'),
    L('Revisa que la ubicación del teléfono esté encendida: desliza desde arriba de la pantalla y toca <b>Ubicación</b>.'),
    browser === 'Chrome' || !browser
      ? L('Si no ves el ícono: en Chrome toca <b>⋮</b> → <b>Configuración</b> → <b>Configuración de sitios</b> → <b>Ubicación</b>, y permite esta página. Luego toca <b>Reintentar</b>.')
      : L('Vuelve aquí y toca <b>Reintentar</b>.'),
  ];
  return [
    L('Toca o haz clic en el ícono junto a la dirección (el candado) → <b>Ubicación</b> → <b>Permitir</b>.'),
    L('Revisa que la ubicación del dispositivo esté encendida.'),
    L('Vuelve aquí y toca <b>Reintentar</b>.'),
  ];
}
const LOC_WHY = {
  nav: 'Para guiarte giro a giro, Bogotá Bici necesita saber dónde estás mientras pedaleas.',
  origin: 'Para empezar la ruta donde estás, Bogotá Bici necesita tu ubicación.',
  map: 'Para mostrarte en el mapa, Bogotá Bici necesita tu ubicación.',
};
// Shows the pop-up; resolves true when location can be used, false when the rider closes it.
function locDialog(kind, why) {
  const back = $('locDlg'), body = $('locBody');
  locDialog.close?.(false);
  return new Promise((resolve) => {
    const prevFocus = document.activeElement;
    const close = (v) => {
      back.hidden = true; body.innerHTML = ''; locDialog.close = null;
      document.removeEventListener('keydown', onKey);
      try { prevFocus?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
      resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    locDialog.close = close;
    document.addEventListener('keydown', onKey);
    const render = (k, note = '') => {
      back.dataset.kind = k;
      if (k === 'ask') body.innerHTML = `
        <div class="dlg-icon">${ICONS.locate}</div>
        <h2 id="locTitle">${L('Activa tu ubicación')}</h2>
        <p>${L(LOC_WHY[why] || LOC_WHY.map)}</p>
        <p class="sub">${L(window.BB_NATIVE ? 'El teléfono te va a preguntar. Toca <b>Permitir</b>.' : 'Tu navegador te va a preguntar. Toca <b>Permitir</b>.')}</p>
        <div class="stack"><button class="btn primary" data-loc="allow">${L('Permitir ubicación')}</button><button class="btn" data-loc="no">${L('Ahora no')}</button></div>`;
      else body.innerHTML = `
        <div class="dlg-icon warn">${ICONS.locate}</div>
        <h2 id="locTitle">${L(k === 'none' ? 'Tu navegador no permite ubicación' : 'La ubicación está bloqueada')}</h2>
        <p>${L(k === 'none' ? 'Abre esta página en Chrome o Safari para usar el GPS.' : 'El navegador ya no vuelve a preguntar, así que hay que activarla a mano:')}</p>
        ${k === 'none' ? '' : `<ol class="dlg-steps">${locSteps().map((s) => `<li>${s}</li>`).join('')}</ol>`}
        ${note ? `<p class="dlg-note" role="alert">${note}</p>` : ''}
        <div class="stack">${window.BB_NATIVE && k !== 'none' ? `<button class="btn primary" data-loc="settings">${L('Abrir ajustes')}</button>` : ''}${k === 'none' ? '' : `<button class="btn${window.BB_NATIVE ? '' : ' primary'}" data-loc="retry">${L('Reintentar')}</button>`}<button class="btn" data-loc="no">${L('Cerrar')}</button></div>`;
      back.hidden = false;
      body.querySelector('.btn')?.focus({ preventScroll: true });
    };
    body.onclick = async (e) => {
      const b = e.target.closest('[data-loc]');
      if (!b) return;
      if (b.dataset.loc === 'settings') { window.BB_openSettings?.(); return; }
      if (b.dataset.loc === 'no') { track('loc_dialog', { kind: back.dataset.kind, why, answer: 'no' }); return close(false); }
      LS.set('bb_locasked', 1);
      for (const x of body.querySelectorAll('.btn')) x.disabled = true;
      b.textContent = L('Esperando tu respuesta…');
      const r = await askBrowserLoc();
      if (locDialog.close !== close) return; // closed meanwhile
      track('loc_dialog', { kind: back.dataset.kind, why, answer: r });
      if (r === 'ok') return close(true);
      render('blocked', back.dataset.kind === 'ask' ? '' : L('Sigue bloqueada. Si ya cambiaste el permiso, recarga la página.'));
    };
    back.onclick = (e) => { if (e.target === back) close(false); };
    render(kind);
  });
}
// Resolves true when the GPS can be used, asking (with our pop-up first) when needed.
async function ensureLocation(why) {
  if (SIM) return true;
  if (!navigator.geolocation) return locDialog('none', why);
  const st = await locPermState();
  if (st === 'granted') return true;
  if (st === 'denied') return locDialog('blocked', why);
  // already explained once: let the browser ask straight away (iPhones ask again every day)
  if (LS.get('bb_locasked', 0)) {
    if (await askBrowserLoc() === 'ok') return true;
    return locDialog('blocked', why);
  }
  return locDialog('ask', why);
}

// ---------------------------------------------------------------- search
let suggestFor = null, suggestTimer = null;
const INPUT = { A: 'from', B: 'to', V: 'via' };
// Current GPS position as origin (or destination). Tries a precise fix first, then a quick rough one,
// so it still works indoors or when the GPS is slow.
function getPos(precise, ms) {
  return new Promise((ok, fail) => navigator.geolocation.getCurrentPosition(
    (p) => ok({ lng: p.coords.longitude, lat: p.coords.latitude }), fail,
    precise ? { enableHighAccuracy: true, timeout: ms, maximumAge: 30000 } : { enableHighAccuracy: false, timeout: ms, maximumAge: 300000 }));
}
async function useMyLocation(which = 'A', quiet = false) {
  hideSuggest();
  if (!navigator.geolocation) { if (!quiet) locDialog('none', 'origin'); return false; }
  if (!quiet && !(await ensureLocation('origin'))) return false;
  if (!quiet) toast(L('Buscando tu ubicación…'));
  const inp = $(INPUT[which]), typed0 = inp.value;
  let ll = null;
  try { ll = await getPos(true, 8000); } catch (e) {
    if (e?.code === 1) { if (!quiet && await locDialog('blocked', 'origin')) return useMyLocation(which); return false; }
    try { ll = await getPos(false, 8000); } catch { /* below */ }
  }
  if (!ll) { if (!quiet) toast(L('No pude obtener tu ubicación. Revisa que la ubicación del teléfono esté encendida.'), 5000); return false; }
  // the rider picked a point or started typing while we waited: keep theirs
  if (quiet && (S[which] || inp.value !== typed0 || document.activeElement === inp)) return false;
  document.activeElement?.blur?.();
  const other = which === 'A' ? S.B : S.A;
  if (!other) map.flyTo({ center: [ll.lng, ll.lat], zoom: 15 });
  setPoint(which, ll, L('Mi ubicación'), quiet);
  return true;
}
function wireSearch() {
  for (const [which, id] of Object.entries(INPUT)) {
    const inp = $(id);
    inp.addEventListener('focus', () => { inp.select(); if (!$('sheet').hidden && !wide()) setSnap('peek'); if (which === 'A') showSuggest(which, []); });
    inp.addEventListener('input', () => {
      clearTimeout(suggestTimer);
      const q = inp.value.trim();
      if (q.length < 3) { if (which === 'A') showSuggest(which, []); else hideSuggest(); return; }
      suggestTimer = setTimeout(() => photon(q, which), 400);
    });
  }
  // the form has several fields and no submit button, so browsers never submit it on Enter: handle the key ourselves
  const go = async (which) => {
    const q = $(INPUT[which]).value.trim();
    if (q.length < 2) return;
    if (suggestFor?.which === which && suggestFor.list.length && !$('suggest').hidden) { pickPlace(which, { ...suggestFor.list[0], typed: q }); return; }
    const list = await nominatim(q);
    if (!list) return;
    if (list.length) pickPlace(which, { ...list[0], typed: q }); else toast(L('No encontré ese lugar en Bogotá.'));
  };
  $('search').addEventListener('submit', (e) => e.preventDefault());
  for (const [which, id] of Object.entries(INPUT)) $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(which); } });
  $('suggest').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b?.dataset.i === 'gps') useMyLocation(suggestFor.which);
    else if (b) pickPlace(suggestFor.which, suggestFor.list[+b.dataset.i]);
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#search')) hideSuggest(); });
}
function hideSuggest() { $('suggest').hidden = true; }
function showSuggest(which, list) {
  suggestFor = { which, list };
  // the origin field always offers "my location" first
  const gps = which !== 'A' ? '' : `<li><button type="button" data-i="gps" class="gpsrow">${ICONS.locate}<span><strong>${L('Mi ubicación')}</strong><span>${L('Usar el GPS del teléfono')}</span></span></button></li>`;
  $('suggest').innerHTML = gps + list.map((p, i) => `<li><button type="button" data-i="${i}"><strong>${esc(p.name)}</strong><span>${esc(p.sub)}</span></button></li>`).join('');
  $('suggest').hidden = !gps && !list.length;
}
async function photon(q, which) {
  try {
    const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&bbox=${BBOX.w},${BBOX.s},${BBOX.e},${BBOX.n}&lat=${BOGOTA[1]}&lon=${BOGOTA[0]}`;
    const j = await (await fetchT(u, {}, 6000)).json();
    if (document.activeElement !== $(INPUT[which])) return;
    showSuggest(which, j.features.map((f) => {
      const p = f.properties;
      const name = p.name || [p.street, p.housenumber].filter(Boolean).join(' ');
      return { name, sub: [p.osm_key === 'highway' ? L('Calle') : null, p.street !== name ? p.street : null, p.district || p.locality, p.city].filter(Boolean).join(', '), lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], isStreet: p.osm_key === 'highway' };
    }).filter((p) => p.name));
  } catch { /* suggestions are optional; Enter still searches with Nominatim */ }
}
async function nominatim(q) {
  try {
    const u = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(q)}&viewbox=${BBOX.w},${BBOX.n},${BBOX.e},${BBOX.s}&bounded=1&limit=5&accept-language=es&countrycodes=co`;
    const j = await nomSearch(u);
    return j.map((r) => ({ name: r.name || r.display_name.split(',')[0], sub: r.display_name, lng: +r.lon, lat: +r.lat, isStreet: r.category === 'highway' }));
  } catch (e) { toast(e.message === 'busy' ? L('El buscador está ocupado. Intenta en unos segundos.') : L('La búsqueda no respondió. Intenta de nuevo.')); return null; }
}
function pickPlace(which, p) {
  hideSuggest();
  document.activeElement?.blur?.();
  if (which === 'V') { setVia(p); return; }
  const other = which === 'A' ? S.B : S.A;
  if (!other) map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14) });
  setPoint(which, { lng: p.lng, lat: p.lat }, p.name);
}

// ---------------------------------------------------------------- bottom sheet views
const DEFAULT_SNAP = { ciclovia: 'half', services: 'half', route: 'peek', steps: 'half', report: 'half', layers: 'half', home: 'peek', place: 'half', reportView: 'half', loading: 'peek', error: 'half', arrived: 'half' };
function show(view, snap) {
  if (S.view === 'ciclovia' && view !== 'ciclovia') highlight(null);
  S.view = view;
  if (!['services', 'place'].includes(view) && markers.services?.length) { markers.services.forEach((m) => m.remove()); markers.services = []; }
  const sheet = $('sheet'), body = $('sheetBody');
  document.body.classList.toggle('has-sheet', !!view);
  $('placePin').hidden = view !== 'report';
  if (!view) { sheet.hidden = true; document.body.classList.remove('sheet-full'); afterSheetMove(); return; }
  sheet.hidden = false;
  body.innerHTML = VIEWS[view]();
  body.scrollTop = 0;
  setSnap(snap || DEFAULT_SNAP[view] || 'half');
  if (view === 'steps') loadNames();
}
function rerender() { // re-render the current view keeping scroll position and sheet height
  const body = $('sheetBody'), top = body.scrollTop;
  body.innerHTML = VIEWS[S.view]();
  body.scrollTop = top;
  setSnap(S.snap);
}

const bar = (pct) => `<div class="bar" role="img" aria-label="${ORDER.map((k) => `${TYPES[k].label} ${pct[k]} %`).join(', ')}">${ORDER.filter((k) => pct[k] > 0).map((k) => `<div class="${k}" style="width:${pct[k]}%"></div>`).join('')}</div>`;
const badge = (r) => `<span class="badge ${r.noCars >= 70 ? 'good' : r.noCars >= 40 ? 'mid' : 'bad'}">${L('{n} % sin carros', { n: r.noCars })}</span>`;
const ORD = ['', 'primera', 'segunda', 'tercera', 'cuarta', 'quinta', 'sexta'];
const kmAt = (m) => dec(m / 1000);
function manText(m) {
  if (m.arrive) return L('Llegas a tu destino');
  if (m.cv === 'in') return L('Entra a la Ciclovía ({n})', { n: m.name });
  if (m.cv === 'switch') return L('Sigue por la Ciclovía ({n})', { n: m.name });
  if (m.cv === 'out') return L('Sal de la Ciclovía');
  if (m.exit > 0) return L('En la glorieta, toma la {n} salida', { n: (LANG === 'en' ? ORD_EN : ORD)[m.exit] || m.exit + (LANG === 'en' ? 'th' : '.ª') });
  if (m.cmd === 8) return L('Mantente a la izquierda');
  if (m.cmd === 9) return L('Mantente a la derecha');
  const a = Math.abs(m.angle), side = m.angle > 0 ? 'derecha' : 'izquierda';
  if (a < 25) return L('Sigue derecho');
  if (a < 55) return L(`Gira levemente a la ${side}`);
  if (a < 135) return L(`Gira a la ${side}`);
  if (a < 165) return L(`Gira cerrado a la ${side}`);
  return L('Da la vuelta en U');
}
// lower-case first letter, for joining an instruction into a sentence
const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);
function manIcon(m) {
  if (m.arrive) return ICONS.flag;
  if (m.exit > 0) return ICONS.round;
  const a = m.cmd === 8 ? -35 : m.cmd === 9 ? 35 : Math.max(-150, Math.min(150, m.angle));
  return `<svg viewBox="0 0 24 24" style="transform:rotate(${Math.round(a)}deg)"><path d="M12 21V4M6 10l6-6 6 6"/></svg>`;
}
function tramos(r) {
  // merge very short stretches (< 60 m) into the previous one so the list stays readable
  const out = [];
  for (const s of r.segs) {
    const last = out[out.length - 1];
    if (last && (s.d < 60 || last.t === s.t) && !(s.cvName && last.cvName && s.cvName !== last.cvName && s.d >= 60)) { last.d += s.d; last.i1 = s.i1; last.coords = last.coords.concat(s.coords.slice(1)); }
    else out.push({ t: s.t, d: s.d, i0: s.i0, i1: s.i1, coords: s.coords.slice(), cvName: s.cvName });
  }
  return out;
}
if (!tramos.cache) tramos.cache = new WeakMap();
const tramosOf = (r) => { if (!tramos.cache.has(r)) tramos.cache.set(r, tramos(r)); return tramos.cache.get(r); };
const key = (s) => s.coords[Math.floor(s.coords.length / 2)].map((x) => x.toFixed(4)).join(',') + ':' + Math.round(s.d);
// stretch name for display: the street, a fallback when OSM has none, or a placeholder while loading
const tramoLabel = (s) => (s.cvName ? L('Ciclovía: {n}', { n: s.cvName }) : S.names.has(key(s)) ? S.names.get(key(s)) || L('{t} sin nombre', { t: TYPES[s.t].label }) : L('Buscando nombre…'));
const placeKind = (p) => (SVC[p.k] ? SVC[p.k].one : p.kind);

const VIEWS = {
  loading: () => `<div class="stack"><div class="row" data-peek style="align-items:center;gap:12px;min-height:48px"><div class="spin"></div><span>${L('Buscando rutas: más ciclorruta, equilibrada y más rápida…')}</span></div></div>`,
  error: () => `<div class="stack"><strong>${L('No se pudo calcular la ruta.')}</strong><span class="sub">${esc(S.errorMsg)}</span><div class="row" data-peek><button class="btn" data-act="clear">${L('Limpiar')}</button><button class="btn primary" data-act="retry">${L('Reintentar')}</button></div></div>`,
  home: () => `<div class="stack">
      <div class="head"><h2>${L('Mis rutas')}</h2></div>
      <ul class="saved">${S.saved.map((s, i) => `<li ${i === Math.min(1, S.saved.length - 1) ? 'data-peek' : ''}><button class="savedgo" data-act="openSaved" data-i="${i}">${ICONS.star}<span><strong>${esc(s.A.label)} → ${esc(s.B.label)}</strong><small>${esc(MODES[s.mode]?.label || '')}${s.via ? ' · ' + L('Pasando por') + ' ' + esc(s.via.label) : ''}</small></span></button><button class="mini" data-act="delSaved" data-i="${i}" aria-label="${L('Borrar')}">${ICONS.trash}</button></li>`).join('')}</ul>
      <span class="small">${L('Para una ruta nueva, busca el origen y el destino arriba o toca el mapa.')}</span>
    </div>`,
  route: () => {
    const r = cur();
    const fast = S.routes.fast, infra = S.routes.infra;
    const eta = new Date(Date.now() + rTime(r) * 1000);
    const chips = modeKeys().map((k) => {
      const x = S.routes[k];
      return `<button data-act="mode" data-mode="${k}" aria-pressed="${S.mode === k}" ${x ? '' : 'disabled'}><span>${MODES[k].label}</span><b>${x ? fmtMin(rTime(x)) : '—'}</b><small>${x ? L('{n} % sin carros', { n: x.noCars }) : k === 'cv' ? L(x === undefined ? 'buscando…' : S.via ? 'no con “Pasar por”' : 'lejos') : L('sin ruta')}</small></button>`;
    }).join('');
    let blurb = '';
    if (S.mode !== 'fast' && fast) { const d = Math.round((rTime(r) - rTime(fast)) / 60); blurb = d > 0 ? L('{d} min más que la más rápida', { d }) : L('Igual de rápida que la más rápida'); }
    else if (infra && infra.noCars > r.noCars) blurb = L('La de más ciclorruta va {n} % sin carros', { n: infra.noCars });
    const ts = tramosOf(r);
    const worst = ts.map((s, i) => ({ s, i })).filter((x) => x.s.t === 'ca').sort((a, b) => b.s.d - a.s.d)[0];
    const near = reportsNear(r);
    return `<div class="stack">
      <div class="chips${S.cvPlan ? ' four' : ''}">${chips}</div>
      <div class="stats">
        <div class="statsmain"><span class="big">${fmtMin(rTime(r))}</span><span class="sub">${fmtKm(r.length)}${r.ascend ? ` · ↑ ${r.ascend} m` : ''} · ${L('llegas {t}', { t: clock(eta) })}</span></div>
        ${badge(r)}
      </div>
      ${bar(r.pct)}
      <div class="row" data-peek>
        <button class="btn primary" data-act="nav">${ICONS.go} ${L('Iniciar')}</button>
        <button class="btn" data-act="steps">${ICONS.list} ${L('Tramos')}</button>
      </div>
      ${S.via ? `<div class="vialine">${ICONS.via}<span>${L('Pasando por')} <b>${esc(S.via.label)}</b></span><button class="mini" data-act="clearVia" aria-label="${L('Quitar punto de paso')}">${ICONS.close}</button></div>` : ''}
      ${r.totals.cv > 0 ? cvRouteNote(r) : ''}
      ${blurb ? `<span class="sub">${blurb}${S.alt[S.mode] ? ` · ${L('alternativa {n}', { n: S.alt[S.mode] + 1 })}` : ''}</span>` : ''}
      <div class="legend">${ORDER.filter((k) => k !== 'cv' || r.totals.cv > 0).map((k) => `<div><span class="sw ${k}"></span><span>${TYPES[k].short}</span><b>${r.pct[k]} %</b></div>`).join('')}</div>
      ${worst && worst.s.d >= 400 ? `<button class="alert" data-act="selTramo" data-i="${worst.i}">${ICONS.warn}<span style="flex:1"><strong>${L('Tramo con carros más largo: {d}', { d: fmtM(worst.s.d) })}</strong><span>${L('En el km {km}. Toca para verlo en el mapa.', { km: kmAt(r.cum[worst.s.i0]) })}</span></span></button>` : ''}
      ${(() => { const m = ts.map((s, i) => ({ s, i })).filter((x) => x.s.idu); return m.length ? `<button class="alert idu" data-act="selTramo" data-i="${m[0].i}">${ICONS.flag}<span style="flex:1"><strong>${L(m.length === 1 ? 'Un tramo “con carros” tiene ciclorruta según la ciudad' : '{n} tramos “con carros” tienen ciclorruta según la ciudad', { n: m.length })}</strong><span>${L('Toca para verlo y decirnos cuál es correcto.')}</span></span></button>` : ''; })()}
      ${near.length
        ? `<button class="alert" data-act="openReport" data-id="${near[0].id}">${ICONS.warn}<span style="flex:1"><strong>${L(near.length === 1 ? '{n} reporte activo en esta ruta' : '{n} reportes activos en esta ruta', { n: near.length })}</strong><span>${esc(near.map((x) => REPORT_TYPES[x.type].label).join(' · '))}</span></span></button>`
        : `<div class="okline">${ICONS.check} ${L('Sin reportes activos en esta ruta')}</div>`}
      <div class="tools">
        <button data-act="addVia">${ICONS.via}<span>${L('Pasar por')}</span></button>
        <button data-act="altRoute">${ICONS.alt}<span>${L('Otra ruta')}</span></button>
        <button data-act="save">${ICONS.star}<span>${isSaved() ? L('Guardada') : L('Guardar')}</span></button>
        <button data-act="share">${ICONS.share}<span>${L('Compartir')}</span></button>
        <button data-act="clear">${ICONS.close}<span>${L('Limpiar')}</span></button>
      </div>
      <span class="small">${L('Tipos de vía según etiquetas de OpenStreetMap; pueden tener errores.')} ${L('Tiempos con ritmo {p} (cámbialo en Capas y opciones). Ruta: BRouter.', { p: PACE[S.prefs.pace].label.toLowerCase() })}</span>
    </div>`;
  },
  steps: () => {
    const r = cur();
    const near = reportsNear(r);
    const head = `<div class="head"><button class="back" data-act="back" aria-label="${L('Volver')}">${ICONS.back}</button><div style="min-width:0"><h2>${MODES[S.mode].label}</h2><span class="sub">${fmtMin(rTime(r))} · ${fmtKm(r.length)} · ${L('{n} % sin carros', { n: r.noCars })}</span></div></div>
      <div class="tabs" ${S.sel == null ? 'data-peek' : ''}><button data-act="tab" data-tab="tramos" aria-pressed="${S.stepsTab === 'tramos'}">${L('Tramos')}</button><button data-act="tab" data-tab="turns" aria-pressed="${S.stepsTab === 'turns'}">${L('Indicaciones')}</button></div>`;
    if (S.stepsTab === 'tramos') {
      const ts = tramosOf(r);
      const selCard = S.sel != null && ts[S.sel] ? (() => {
        const s = ts[S.sel];
        return `<div class="selcard"><div class="rail ${s.t}"></div><div class="body"><div class="top"><span class="nm" data-k="${esc(key(s))}">${esc(tramoLabel(s))}</span><span>${fmtM(s.d)}</span></div><span class="small">${L('Tramo {i} de {n}', { i: S.sel + 1, n: ts.length })} · km ${kmAt(r.cum[s.i0])} · ${TYPES[s.t].label}</span></div>
          <div class="stepper"><button class="mini" data-act="selTramo" data-i="${S.sel - 1}" ${S.sel === 0 ? 'disabled' : ''} aria-label="${L('Tramo anterior')}">${ICONS.back}</button><button class="mini" data-act="selTramo" data-i="${S.sel + 1}" ${S.sel === ts.length - 1 ? 'disabled' : ''} aria-label="${L('Tramo siguiente')}" style="transform:scaleX(-1)">${ICONS.back}</button></div></div>
          ${s.idu ? `<div class="idunote">${ICONS.flag}<span>${L('La ciudad (IDU) tiene una ciclorruta aquí, pero OpenStreetMap dice “con carros”. ¿Cuál es correcto?')}</span></div>` : ''}
          ${s.t === 'cv' ? `<span class="small" data-peek>${esc(cvHoursText())}</span>` : `<button class="linkbtn" data-peek data-act="flag">${S.flagged?.has(key(s)) ? L('Gracias, ya nos avisaste de este tramo') : L('¿Este tramo está mal marcado? Avísanos')}</button>`}`;
      })() : '';
      const items = ts.map((s, i) => {
        const reps = near.filter((x) => distToLine([x.lng, x.lat], s.coords) < 35);
        return `<li><button class="steprow${S.sel === i ? ' on' : ''}" data-act="selTramo" data-i="${i}"><div class="rail ${s.t}"></div><div class="body">
          <div class="top"><span class="nm" data-k="${esc(key(s))}">${esc(tramoLabel(s))}</span><span>${fmtM(s.d)}</span></div>
          <span class="small">km ${kmAt(r.cum[s.i0])} · ${TYPES[s.t].label}</span>
          ${s.idu ? `<span class="rep idutag">${L('Ciclorruta según la ciudad')}</span>` : ''}
          ${reps.map((x) => `<span class="rep">⚠ ${esc(REPORT_TYPES[x.type].label)}</span>`).join('')}
        </div></button></li>`;
      }).join('');
      return `<div class="stack">${head}${selCard}${bar(r.pct)}<ol class="steps">${items}</ol>
        <span class="small">${L('Toca un tramo para verlo en el mapa. Nombres de calles aproximados (OpenStreetMap / Nominatim).')}</span></div>`;
    }
    const list = [{ start: true, at: 0 }, ...r.man];
    const turnStreet = (m) => { const n = S.names.get(turnKey(r, m)); return n ? L('por {n}', { n }) : ''; };
    const selCard = S.sel != null && list[S.sel] ? (() => {
      const m = list[S.sel];
      return `<div class="selcard" data-peek><div class="turnic">${m.start ? ICONS.go : manIcon(m)}</div><div class="body"><div class="top"><span>${m.start ? esc(L('Sal de {p}', { p: S.A.label })) : esc(manText(m))}</span></div><span class="small tn" data-i="${S.sel}">${esc(m.start || m.arrive ? '' : turnStreet(m))}</span></div>
        <div class="stepper"><button class="mini" data-act="selTurn" data-i="${S.sel - 1}" ${S.sel === 0 ? 'disabled' : ''} aria-label="${L('Anterior')}">${ICONS.back}</button><button class="mini" data-act="selTurn" data-i="${S.sel + 1}" ${S.sel === list.length - 1 ? 'disabled' : ''} aria-label="${L('Siguiente')}" style="transform:scaleX(-1)">${ICONS.back}</button></div></div>`;
    })() : '';
    const items = list.map((m, i) => {
      const next = list[i + 1];
      const leg = next ? next.at - m.at : 0;
      return `<li><button class="steprow${S.sel === i ? ' on' : ''}" data-act="selTurn" data-i="${i}"><div class="turnic">${m.start ? ICONS.go : manIcon(m)}</div><div class="body">
        <div class="top"><span>${m.start ? esc(L('Sal de {p}', { p: S.A.label })) : esc(manText(m))}</span><span>${m.arrive ? '' : fmtM(leg)}</span></div>
        <span class="small tn" data-i="${i}">${m.start || m.arrive ? `km ${kmAt(m.at)}` : esc(turnStreet(m))}</span>
      </div></button></li>`;
    }).join('');
    return `<div class="stack">${head}${selCard}<ol class="steps turns">${items}</ol>
      <span class="small">${L('Indicaciones de BRouter. Nombres de calles aproximados.')}</span></div>`;
  },
  report: () => `<div class="stack">
      <div class="head" data-peek><button class="back" data-act="cancelReport" aria-label="${L('Cancelar')}">${ICONS.close}</button><div><h2>${L('¿Qué encontraste?')}</h2><span class="sub">${L('Mueve el mapa para poner el pin en el sitio exacto.')}</span></div></div>
      <div class="cats">${Object.entries(REPORT_TYPES).map(([k, v]) => `<button data-act="cat" data-k="${k}" aria-pressed="${S.draftType === k}">${v.icon}${v.label}</button>`).join('')}</div>
      <div><label class="lbl" for="note">${L('Detalle (opcional)')}</label><textarea id="note" rows="2" maxlength="280" placeholder="${L('Ej.: hueco profundo en el carril sentido sur')}"></textarea></div>
      <button class="btn primary" data-act="publish">${L('Publicar reporte')}</button>
      <span class="small" style="text-align:center">${L('Todos los ciclistas verán tu reporte. No necesitas cuenta.')}</span>
    </div>`,
  reportView: () => {
    const r = S.current, t = REPORT_TYPES[r.type];
    const total = r.still + r.fixed || 1;
    return `<div class="stack">
      <div class="head"><button class="back" data-act="${cur() ? 'backRoute' : 'close'}" aria-label="${L('Volver')}">${ICONS.back}</button>
        <div><h2>${esc(t.label)}</h2><span class="sub">${L('Reportado {t}', { t: timeAgo(r.created) })}${r.pending ? ' · ' + L('pendiente de enviar') : ''}</span></div></div>
      ${r.note ? `<p style="margin:0">${esc(r.note)}</p>` : ''}
      <div class="votes"><span>${L('{n} dicen que sigue ahí', { n: `<b>${r.still}</b>` })}</span><span>${L('{n} dicen que ya está arreglado', { n: `<b>${r.fixed}</b>` })}</span></div>
      <div class="vbar"><div style="width:${(r.still / total) * 100}%;background:var(--warn)"></div><div style="width:${(r.fixed / total) * 100}%;background:var(--brand)"></div></div>
      <strong style="font-size:14px">${L('¿Pasaste por aquí hoy?')}</strong>
      <div class="row" data-peek>
        <button class="btn warn" data-act="vote" data-v="still" ${r.myVote ? 'disabled' : ''}>${L('Sigue ahí')}</button>
        <button class="btn ghost-ok" data-act="vote" data-v="fixed" ${r.myVote ? 'disabled' : ''}>${L('Ya está arreglado')}</button>
      </div>
      ${r.myVote ? `<span class="small">${L(r.myVote === 'still' ? 'Ya votaste: sigue ahí. ¡Gracias!' : 'Ya votaste: arreglado. ¡Gracias!')}</span>` : ''}
    </div>`;
  },
  flag: () => {
    const s = tramosOf(cur())[S.sel];
    const opts = [...ORDER.filter((k) => k !== 'cv').map((k) => [k, TYPES[k].label]), ['none', L('No se puede pasar en bici')]];
    return `<div class="stack">
      <div class="head" data-peek><button class="back" data-act="flagBack" aria-label="${L('Volver')}">${ICONS.back}</button><div style="min-width:0"><h2>${L('¿Cómo es este tramo en realidad?')}</h2><span class="sub">${esc(tramoLabel(s))} · ${fmtM(s.d)} · ${L('la app dice: {t}', { t: lc(TYPES[s.t].label) })}</span></div></div>
      <div class="cats">${opts.filter(([k]) => k !== s.t).map(([k, l]) => `<button data-act="flagType" data-k="${k}" aria-pressed="${S.flagType === k}">${k === 'none' ? ICONS.close : `<span class="sw ${k}" style="width:22px;height:6px;border-radius:3px"></span>`}${l}</button>`).join('')}</div>
      <div><label class="lbl" for="flagNote">${L('Detalle (opcional)')}</label><textarea id="flagNote" rows="2" maxlength="280" placeholder="${L('Ej.: hay ciclorruta en el separador desde la calle 100')}"></textarea></div>
      <button class="btn primary" data-act="flagSend" ${S.flagType ? '' : 'disabled'}>${L('Enviar')}</button>
      <span class="small" style="text-align:center">${L('Revisamos estos avisos y corregimos OpenStreetMap, que es de donde salen los tipos de vía.')}</span>
    </div>`;
  },
  layers: () => `<div class="stack">
      <div class="head" data-peek><button class="back" data-act="close" aria-label="${L('Cerrar')}">${ICONS.close}</button><h2>${L('Capas y opciones')}</h2></div>
      <div><label class="lbl">${L('Idioma')} / Language</label>
        <div class="tabs"><button data-act="lang" data-k="es" aria-pressed="${LANG === 'es'}">Español</button><button data-act="lang" data-k="en" aria-pressed="${LANG === 'en'}">English</button></div></div>
      <div><label class="lbl">${L('Tu ritmo (ajusta los tiempos)')}</label>
        <div class="tabs">${Object.entries(PACE).map(([k, v]) => `<button data-act="pace" data-k="${k}" aria-pressed="${S.prefs.pace === k}">${v.label}</button>`).join('')}</div></div>
      <div>
        <label class="toggle"><input type="checkbox" data-pref="voice" ${S.prefs.voice ? 'checked' : ''}><span>${L('Voz durante la navegación')}<small>${L('Anuncia giros y tramos con carros.')}</small></span></label>
        <label class="toggle"><input type="checkbox" data-layer="idu" ${S.layers.idu ? 'checked' : ''}><span class="sw" style="background:var(--idu)"></span><span>${L('Red oficial de ciclorrutas (IDU)')}<small>${L('Datos IDU / IDECA, CC BY 4.0. Acércate para verla.')}</small></span></label>
        <label class="toggle"><input type="checkbox" data-layer="cv" ${S.layers.cv ? 'checked' : ''}><span class="sw cv"></span><span>${L('Ciclovía (domingos y festivos)')}<small>${L('Recorridos 2026 (OpenStreetMap e IDRD).')}</small></span></label>
        <label class="toggle"><input type="checkbox" data-layer="reports" ${S.layers.reports ? 'checked' : ''}><span class="sw" style="background:var(--warn)"></span><span>${L('Reportes')}</span></label>
        <label class="toggle"><input type="checkbox" data-pref="stats" ${S.prefs.stats !== false ? 'checked' : ''}><span>${L('Compartir estadísticas anónimas de uso')}<small>${L('Nos ayuda a mejorar la app y, más adelante, a mostrar las rutas más usadas. No guarda tu nombre ni el inicio y el final de tus recorridos.')}</small></span></label>
      </div>
      ${installBox()}
      <div class="legend">${ORDER.map((k) => `<div><span class="sw ${k}"></span><span>${TYPES[k].label}</span></div>`).join('')}</div>
      <span class="small">${L('Rutas: “Más ciclorruta” usa el perfil safety de BRouter, “Equilibrada” el perfil trekking y “Más rápida” el perfil fastbike.')}</span>
    </div>`,
  services: () => {
    const r = cur();
    const vis = svcVisible();
    const items = vis.map((p, i) => `<li><button class="steprow svcrow" data-act="openPlace" data-i="${i}"><span class="pin ${SVC[p.k].cls}">${SVC[p.k].icon}</span><div class="body">
        <div class="top"><span>${esc(p.name)}</span><span>${p.at != null ? `km ${kmAt(p.at)}` : fmtM(p.d)}</span></div>
        <span class="small">${esc(placeKind(p))}${p.at != null && p.off > 60 ? ' · ' + L('a {d} de la ruta', { d: fmtM(p.off) }) : ''}${p.hours ? ' · ' + esc(p.hours) : ''}</span></div></button></li>`).join('');
    return `<div class="stack">
      <div class="head"><button class="back" data-act="close" aria-label="${L('Cerrar')}">${ICONS.close}</button><div><h2>${L('Lugares para ciclistas')}</h2><span class="sub">${r && SV.where === 'route' ? L('A menos de 300 m de tu ruta') : SV.center ? L('A menos de 3 km') : ''}</span></div></div>
      ${r ? `<div class="tabs"><button data-act="svcWhere" data-w="near" aria-pressed="${SV.where === 'near'}">${L('Cerca de ti')}</button><button data-act="svcWhere" data-w="route" aria-pressed="${SV.where === 'route'}">${L('En tu ruta')}</button></div>` : ''}
      <div class="filters" data-peek>${[['all', L('Todos')], ...Object.entries(SVC).map(([k, v]) => [k, v.label])].map(([k, l]) => `<button data-act="svcFilter" data-k="${k}" aria-pressed="${SV.filter === k}">${l}</button>`).join('')}</div>
      ${SV.loading ? `<div class="row" style="align-items:center;gap:12px"><div class="spin"></div><span>${L('Buscando en OpenStreetMap…')}</span></div>` : ''}
      ${SV.error ? `<span class="sub">${esc(L(SV.error))}</span><button class="btn" data-act="svcRetry">${L('Reintentar')}</button>` : ''}
      ${!SV.loading && !SV.error && !vis.length ? `<span class="sub">${L('No hay lugares de este tipo registrados aquí en OpenStreetMap.')}</span>` : ''}
      ${vis.length ? `<ol class="steps">${items}</ol>` : ''}
      <span class="small">${L('Datos de OpenStreetMap: puede faltar alguno.')} ${L('¿Conoces un taller o una bomba que no aparece?')} <a href="https://www.openstreetmap.org/edit" target="_blank" rel="noopener">${L('Agrégalo en OpenStreetMap')}</a>.</span>
    </div>`;
  },
  place: () => {
    const p = S.current;
    return `<div class="stack">
      <div class="head"><button class="back" data-act="${SV.list.includes(p) ? 'backServices' : 'close'}" aria-label="${L('Volver')}">${ICONS.back}</button><div><h2>${esc(p.name)}</h2><span class="sub">${esc(placeKind(p))}${p.at != null ? ' · ' + L('km {km} de tu ruta', { km: kmAt(p.at) }) : p.d != null ? ' · ' + L('a {d}', { d: fmtM(p.d) }) : ''}</span></div></div>
      ${p.hours ? `<span class="sub">${esc(L('Horario: {h}', { h: p.hours }))}</span>` : ''}
      ${p.address ? `<span class="sub">${esc(p.address)}</span>` : ''}
      <div class="row" data-peek>
        ${cur() ? `<button class="btn primary" data-act="viaPlace">${L('Parar aquí en mi ruta')}</button>` : `<button class="btn primary" data-act="goPlace">${L('Cómo llegar en bici')}</button>`}
        ${p.phone ? `<a class="btn" style="flex:none;width:110px;text-decoration:none;color:inherit" href="tel:${esc(p.phone.replace(/\s/g, ''))}">${L('Llamar')}</a>` : ''}
      </div>
      <span class="small">${L('Datos de OpenStreetMap.')} ${L('¿Falta un taller?')} <a href="https://www.openstreetmap.org/edit#map=18/${p.lat}/${p.lng}" target="_blank" rel="noopener">${L('Agrégalo')}</a>.</span>
    </div>`;
  },
  ciclovia: () => {
    const st = cvStatus();
    const fs = CV.data?.features || [];
    // official km per corridor (IDRD); the drawn lines count both carriageways of some avenues
    const km = (f) => (f.properties.km || f.geometry.coordinates.reduce((a, p) => a + lineLength(p), 0) / 1000) * 1000;
    const total = (CV.data?.total_km || fs.reduce((a, f) => a + km(f), 0) / 1000) * 1000;
    const missing = CV.data?.missing || [];
    const sel = CV.sel != null ? fs[CV.sel] : null;
    const items = fs.map((f, i) => `<li><button class="steprow${CV.sel === i ? ' on' : ''}" data-act="cvSel" data-i="${i}"><div class="rail cv"></div><div class="body">
        <div class="top"><span>${esc(f.properties.name)}</span><span>${fmtKm(km(f))}</span></div>
        <span class="small">${esc(f.properties.where)}</span></div></button></li>`).join('');
    return `<div class="stack">
      <div class="head"><button class="back" data-act="close" aria-label="${L('Cerrar')}">${ICONS.close}</button><div style="min-width:0"><h2>${L('Ciclovía dominical')}</h2><span class="sub">${L('Domingos y festivos, 7:00 a. m. a 2:00 p. m.')}</span></div></div>
      <div class="cvstatus${st.open ? ' open' : ''}">${ICONS.sun}<span><strong>${esc(cvHoursText())}</strong>${st.holiday || st.nextHoliday ? `<small>${esc(L('Festivo: {n}', { n: L(st.holiday || st.nextHoliday) }))}</small>` : ''}</span></div>
      ${sel ? `<div class="selcard"><div class="rail cv"></div><div class="body"><div class="top"><span>${esc(sel.properties.name)}</span><span>${fmtKm(km(sel))}</span></div><span class="small">${esc(sel.properties.where)} · ${esc(L('Horario: {h}', { h: sel.properties.hours.toLowerCase() }))}</span></div></div>
        <div class="row" data-peek><button class="btn" data-act="cvAll">${L('Ver toda la red')}</button><button class="btn primary" data-act="cvGo" data-i="${CV.sel}">${L('Cómo llegar en bici')}</button></div>` : ''}
      <label class="toggle" ${sel ? '' : 'data-peek'}><input type="checkbox" data-cvplan ${S.cvPlan ? 'checked' : ''}><span class="sw cv"></span><span>${L('Planear mis rutas con la Ciclovía')}<small>${L('Agrega la ruta “Por la Ciclovía” y cuenta sus tramos como sin carros.')}</small></span></label>
      ${sel ? '' : `<div class="row"><button class="btn primary" data-act="cvPlan">${ICONS.bike} ${L('Planear un recorrido')}</button><button class="btn" data-act="cvGo">${L('Ir a la más cercana')}</button></div>`}
      ${CV.data ? `<strong style="font-size:14px">${L('{n} corredores · {km}', { n: fs.length + missing.length, km: fmtKm(total) })}</strong><ol class="steps">${items}${missing.map((m) => `<li><div class="steprow off"><div class="rail cv"></div><div class="body"><div class="top"><span>${esc(m.name)}</span><span>${fmtKm(m.km * 1000)}</span></div><span class="small">${esc(m.where)} · ${L('aún no está dibujado en el mapa')}</span></div></div></li>`).join('')}</ol>` : `<div class="row" style="align-items:center;gap:12px"><div class="spin"></div><span>${L('Cargando la Ciclovía…')}</span></div>`}
      <span class="small">${L('Recorridos de OpenStreetMap (editado hasta el {d}) con los cambios que anunció la ciudad en 2025 y 2026, como la extensión de la Av. Boyacá a la calle 183 y el desvío por la carrera 15. Nombres y kilómetros: mapa oficial del IDRD. El horario cambia a veces por eventos; confírmalo en', { d: CV.data?.osm_last_edit ? cvDateText(Date.parse(CV.data.osm_last_edit)).replace(/^[^,]*, /, '') : '2026' })} <a href="https://www.idrd.gov.co" target="_blank" rel="noopener">idrd.gov.co</a>.</span>
    </div>`;
  },
  arrived: () => `<div class="stack">
      <div class="head" data-peek><div><h2>${L('¡Llegaste!')}</h2><span class="sub">${esc(S.B?.label || '')}</span></div></div>
      <span class="sub">${L('¿Encontraste algún problema en el camino? Repórtalo para avisar a otros ciclistas.')}</span>
      <div class="row"><button class="btn" data-act="backRoute">${L('Cerrar')}</button><button class="btn warn" data-act="startReport">${L('Reportar')}</button></div>
    </div>`,
};
const turnKey = (r, m) => 'turn:' + pointAtDist(r, m.at + 25).map((x) => x.toFixed(4)).join(',');

// names load one by one (Nominatim allows 1 request per second) and fill in as they arrive
async function loadNames() {
  const r = cur(), tab = S.stepsTab;
  const still = () => S.view === 'steps' && cur() === r && S.stepsTab === tab;
  if (tab === 'tramos') {
    const ts = tramosOf(r);
    const order = S.sel != null ? [S.sel, ...ts.keys()] : [...ts.keys()];
    for (const i of order) {
      if (!still()) return;
      const k = key(ts[i]);
      const n = await tramoName(ts[i]);
      document.querySelectorAll('#sheetBody .nm').forEach((el) => { if (el.dataset.k === k) el.textContent = n; });
    }
  } else {
    for (let i = 0; i < r.man.length; i++) {
      if (!still()) return;
      const m = r.man[i];
      if (m.arrive) continue;
      const n = await turnName(r, m);
      document.querySelectorAll(`#sheetBody .tn[data-i="${i + 1}"]`).forEach((el) => { el.textContent = n ? L('por {n}', { n }) : ''; });
    }
  }
}
function selectTramo(i) {
  const r = cur(), ts = tramosOf(r);
  if (!ts[i]) return;
  S.stepsTab = 'tramos'; S.sel = i;
  if (S.view !== 'steps') S.view = 'steps';
  $('sheetBody').innerHTML = VIEWS.steps(); $('sheetBody').scrollTop = 0;
  $('sheet').hidden = false;
  setSnap('peek');
  highlight(ts[i].coords);
  S.fitMaxZoom = 17;
  fitTo(ts[i].coords, { maxZoom: 17 });
  loadNames();
}
function selectTurn(i) {
  const r = cur(), list = [{ start: true, at: 0 }, ...r.man];
  const m = list[i];
  if (!m) return;
  S.sel = i;
  $('sheetBody').innerHTML = VIEWS.steps(); $('sheetBody').scrollTop = 0;
  setSnap('peek');
  const seg = sliceByDist(r, m.at - 40, m.at + 60);
  highlight(seg);
  S.fitMaxZoom = 17.5;
  fitTo(seg, { maxZoom: 17.5 });
  loadNames();
}
function timeAgo(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 2) return L('hace un momento');
  if (m < 60) return L('hace {n} min', { n: m });
  const h = Math.round(m / 60);
  if (h < 24) return L('hace {n} h', { n: h });
  const d = Math.round(h / 24);
  return d === 1 ? L('hace 1 día') : L('hace {n} días', { n: d });
}

// a rider says a stretch's path type is wrong: goes to the stretch_flags table for review
function sendFlag() {
  const s = tramosOf(cur())[S.sel];
  if (!s || !S.flagType) return;
  const mid = pointAlong(s.coords, 0.5);
  const args = { p_device: DEVICE, p_client_id: uuid(), p_lat: +mid[1].toFixed(6), p_lng: +mid[0].toFixed(6), p_osm_type: s.t, p_real_type: S.flagType,
    p_idu: !!s.idu, p_length: Math.round(s.d), p_name: S.names.get(key(s)) || null, p_note: ($('flagNote')?.value || '').trim().slice(0, 280) || null };
  (S.flagged ||= new Set()).add(key(s));
  track('flag_stretch', { osm: s.t, real: S.flagType, idu: !!s.idu });
  sbCall('flag_stretch', args).catch((e) => { if (!e.status || e.status >= 500) queue({ kind: 'flag', args }); });
  toast(L('¡Gracias! Revisaremos este tramo.'));
  selectTramo(S.sel);
}

// ---------------------------------------------------------------- saved routes and sharing
const isSaved = () => S.A && S.B && S.saved.some((s) => dist([s.A.lng, s.A.lat], [S.A.lng, S.A.lat]) < 30 && dist([s.B.lng, s.B.lat], [S.B.lng, S.B.lat]) < 30 && (s.via?.label || '') === (S.via?.label || ''));
function saveRoute() {
  if (isSaved()) { toast(L('Esta ruta ya está en Mis rutas.')); return; }
  S.saved.unshift({ A: S.A, B: S.B, via: S.via && { ...S.via, pts: S.via.pts.map((q) => [...q]) }, mode: S.mode, cv: S.cvPlan || undefined });
  S.saved = S.saved.slice(0, 12);
  LS.set('bb_saved', S.saved);
  toast(L('Ruta guardada. La verás en Mis rutas al abrir la app.'));
  rerender();
}
function shareUrl() {
  const u = new URL(location.href.split('?')[0]);
  u.searchParams.set('a', `${S.A.lat.toFixed(6)},${S.A.lng.toFixed(6)}`);
  u.searchParams.set('b', `${S.B.lat.toFixed(6)},${S.B.lng.toFixed(6)}`);
  u.searchParams.set('an', S.A.label); u.searchParams.set('bn', S.B.label);
  u.searchParams.set('m', S.mode);
  if (S.cvPlan) u.searchParams.set('cv', '1');
  if (S.via) { u.searchParams.set('v', S.via.pts.map((p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';')); u.searchParams.set('vn', S.via.label); if (S.via.street) u.searchParams.set('vs', '1'); }
  return u.toString();
}
async function share() {
  const url = shareUrl();
  try {
    if (navigator.share) { await navigator.share({ title: L('Ruta en bici'), text: `${S.A.label} → ${S.B.label}`, url }); return; }
    await navigator.clipboard.writeText(url); toast(L('Enlace copiado.'));
  } catch (e) { if (e?.name !== 'AbortError') toast(L('No se pudo compartir.')); }
}

// sheet actions
function wireSheet() {
  $('sheetBody').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'mode') { track('mode_pick', { mode: b.dataset.mode }); S.mode = b.dataset.mode; S.sel = null; rerender(); drawRoutes(true); }
    else if (act === 'steps') { track('tramos_open', { mode: S.mode }); S.sel = null; show('steps'); highlight(null); }
    else if (act === 'tab') { S.stepsTab = b.dataset.tab; S.sel = null; highlight(null); rerender(); if (S.snap === 'peek') setSnap('half'); loadNames(); }
    else if (act === 'selTramo') selectTramo(+b.dataset.i);
    else if (act === 'selTurn') selectTurn(+b.dataset.i);
    else if (act === 'back' || act === 'backRoute') { S.sel = null; show(cur() ? 'route' : null); drawRoutes(true); }
    else if (act === 'nav') { if (await ensureLocation('nav') && !N.on) startNav(); }
    else if (act === 'clear') clearAll();
    else if (act === 'retry') computeRoutes();
    else if (act === 'altRoute') nextAlternative();
    else if (act === 'addVia') startVia();
    else if (act === 'clearVia') clearVia();
    else if (act === 'save') { if (!isSaved()) track('save_route'); saveRoute(); }
    else if (act === 'share') { track('share_route'); share(); }
    else if (act === 'openSaved') { const s = S.saved[+b.dataset.i]; S.mode = s.mode || 'infra'; if (s.cv && !S.cvPlan) { S.cvPlan = true; cvShowLayer(true); } openRoute(s.A, s.B, s.via); }
    else if (act === 'delSaved') { S.saved.splice(+b.dataset.i, 1); LS.set('bb_saved', S.saved); show(S.saved.length ? 'home' : null); }
    else if (act === 'close') show(cur() ? 'route' : S.saved.length && !S.A ? 'home' : null);
    else if (act === 'lang') { setLang(b.dataset.k); track('lang', { lang: b.dataset.k }); }
    else if (act === 'install') install();
    else if (act === 'pace') { S.prefs.pace = b.dataset.k; LS.set('bb_prefs', S.prefs); rerender(); }
    else if (act === 'cat') { S.draftType = b.dataset.k; $('sheetBody').querySelectorAll('[data-act="cat"]').forEach((x) => x.setAttribute('aria-pressed', x === b)); }
    else if (act === 'cancelReport') show(cur() ? 'route' : null);
    else if (act === 'startReport') startReport();
    else if (act === 'publish') publishReport();
    else if (act === 'openReport') openReport(S.reports.find((r) => r.id === b.dataset.id));
    else if (act === 'vote') vote(b.dataset.v);
    else if (act === 'flag') { if (!S.flagged?.has(key(tramosOf(cur())[S.sel]))) { S.flagType = null; show('flag', 'half'); } }
    else if (act === 'flagBack') selectTramo(S.sel);
    else if (act === 'flagType') { S.flagType = b.dataset.k; $('sheetBody').querySelectorAll('[data-act="flagType"]').forEach((x) => x.setAttribute('aria-pressed', x === b)); $('sheetBody').querySelector('[data-act="flagSend"]').disabled = false; }
    else if (act === 'flagSend') sendFlag();
    else if (act === 'openPlace') openPlace(svcVisible()[+b.dataset.i]);
    else if (act === 'backServices') { show('services'); drawServices(true); }
    else if (act === 'svcFilter') { SV.filter = b.dataset.k; rerender(); drawServices(true); }
    else if (act === 'svcWhere') { SV.where = b.dataset.w; loadServices(); }
    else if (act === 'svcRetry') loadServices();
    else if (act === 'openServices') openServices();
    else if (act === 'cvSel') cvSelect(+b.dataset.i);
    else if (act === 'cvAll') { CV.sel = null; highlight(null); rerender(); cvFitAll(); }
    else if (act === 'cvGo') cvGoTo(b.dataset.i != null ? +b.dataset.i : null);
    else if (act === 'cvPlan') cvPlanTrip();
    else if (act === 'viaPlace') { const p = S.current; markers.services.forEach((m) => m.remove()); markers.services = []; setVia({ name: p.name, lng: p.lng, lat: p.lat }); }
    else if (act === 'goPlace') {
      const p = S.current;
      markers.services.forEach((m) => m.remove()); markers.services = [];
      if (!S.A && SV.center && SV.where === 'near') { const c = SV.center; S.A = { lng: c[0], lat: c[1], label: L('Mi ubicación') }; makeMarker('A', S.A); $('from').value = S.A.label; }
      if (!S.A) toast(L('Elige también el origen.'));
      setPoint('B', { lng: p.lng, lat: p.lat }, p.name);
    }
  });
  $('sheetBody').addEventListener('change', (e) => {
    const l = e.target.dataset.layer, p = e.target.dataset.pref;
    if (p) {
      if (p === 'stats' && !e.target.checked) { track('stats_off'); flushEvents(); }
      S.prefs[p] = e.target.checked; LS.set('bb_prefs', S.prefs);
      if (p === 'stats' && !e.target.checked) { EV.q = EV.q.filter((x) => x.n === 'stats_off'); LS.set('bb_events', EV.q); }
      return;
    }
    if (e.target.dataset.cvplan != null) { cvSetPlan(e.target.checked); return; }
    if (!l) return;
    if (l === 'cv') { cvShowLayer(e.target.checked); return; }
    S.layers[l] = e.target.checked;
    applyLayers();
  });
}
function openRoute(A, B, via) {
  makeMarker('A', A); makeMarker('B', B);
  S.A = A; S.B = B;
  S.via = via || null;
  $('viaRow').hidden = !S.via; $('via').value = S.via?.label || '';
  drawVia();
  $('from').value = A.label; $('to').value = B.label;
  document.body.classList.add('has-route');
  computeRoutes();
}

// ---------------------------------------------------------------- reports (shared through Supabase)
// The publishable key is meant to be public: the database only lets it call list_reports,
// add_report and vote_report (see supabase/schema.sql), never read or change the tables directly.
const SB = { url: 'https://xyxalfmyethcsyrurmkf.supabase.co/rest/v1/rpc/', key: 'sb_publishable_lqEWRpuUlZsWYmGzqmSUlQ_lmz2yuEV' };
// a random id for this phone: one vote per phone per report, and a posting limit per phone
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
const DEVICE = (() => {
  let d = LS.get('bb_device', null);
  if (!/^[0-9a-f-]{36}$/.test(d || '')) { d = uuid(); LS.set('bb_device', d); }
  return d;
})();
// cid: made on the phone, so sending the same report twice (lost answer, retry) never creates a duplicate
const addArgs = (r) => ({ p_type: r.type, p_note: r.note || null, p_lat: r.lat, p_lng: r.lng, p_device: DEVICE, p_client_id: r.cid || (r.cid = uuid()) });
async function sbCall(fn, body, keepalive) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(SB.url + fn, { method: 'POST', keepalive: !!keepalive, signal: ctl.signal, headers: { apikey: SB.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    const txt = await res.text();
    const data = txt ? JSON.parse(txt) : null;
    if (!res.ok) { const e = new Error(data?.message || res.status); e.status = res.status; throw e; }
    return data;
  } finally { clearTimeout(t); }
}
// shown at once from the last download, then refreshed from the server
function loadReports() {
  const myVotes = LS.get('bb_votes', {});
  return LS.get('bb_reports_cache', []).map((r) => ({ ...r, myVote: myVotes[r.id] || null }))
    .concat(LS.get('bb_outbox', []).filter((o) => o.kind === 'add').map((o) => o.report));
}
function saveReports() {
  LS.set('bb_reports_cache', S.reports.filter((r) => !r.pending).map(({ myVote, ...r }) => r));
}
function remember(id, v) { const m = LS.get('bb_votes', {}); m[id] = v; LS.set('bb_votes', m); }
// reports and votes wait here while there is no signal, and go out on the next sync
function queue(item) { const q = LS.get('bb_outbox', []); q.push(item); LS.set('bb_outbox', q); }
let syncing = false;
async function syncReports() {
  if (syncing) return; syncing = true;
  try {
    // reports this phone made before sharing existed are sent once
    const old = LS.get('bb_reports', null);
    if (Array.isArray(old)) {
      for (const r of old) if (r.myVote !== 'fixed' && Date.now() - r.created < 30 * 864e5 && REPORT_TYPES[r.type]) queue({ kind: 'add', report: { ...r, pending: true } });
      try { localStorage.removeItem('bb_reports'); } catch { /* ignore */ }
    }
    const q = LS.get('bb_outbox', []), left = [];
    for (const o of q) {
      try {
        if (o.kind === 'add') {
          const r = o.report;
          const id = await sbCall('add_report', addArgs(r));
          remember(id, 'still');
        } else if (o.kind === 'flag') {
          await sbCall('flag_stretch', o.args);
        } else if (o.kind === 'ride') {
          if (S.prefs.stats !== false) await sbCall('log_ride', o.args);
        } else if (!String(o.id).startsWith('r')) {
          await sbCall('vote_report', { p_report: o.id, p_vote: o.vote, p_device: DEVICE });
        }
      } catch (e) {
        // no signal or server busy: try again later; anything else (e.g. outside Bogotá) is dropped
        if (!e.status || e.status >= 500 || /rate_limited/.test(e.message)) left.push(o);
      }
    }
    LS.set('bb_outbox', left);
    const myVotes = LS.get('bb_votes', {});
    const rows = await sbCall('list_reports');
    const pend = left.filter((o) => o.kind === 'add').map((o) => o.report);
    S.reports = rows.map((x) => ({ id: x.id, type: REPORT_TYPES[x.type] ? x.type : 'other', note: x.note || '', lat: x.lat, lng: x.lng, created: Date.parse(x.created_at), still: x.still, fixed: x.fixed, myVote: myVotes[x.id] || null })).concat(pend);
    S.reportsSynced = Date.now();
    saveReports(); drawReports();
    if (['route', 'reportView', 'home'].includes(S.view)) {
      if (S.view === 'reportView' && S.current) S.current = S.reports.find((r) => r.id === S.current.id) || S.current;
      rerender();
    }
  } catch { /* offline: keep showing the last download */ } finally { syncing = false; }
}
// the server already drops old reports (60 days after posting or the last "still there"); this only
// applies a phone's own fresh "fixed" vote right away
function activeReports() {
  return S.reports.filter((r) => !(r.fixed >= 3 && r.fixed > r.still));
}
function reportsNear(route) {
  if (!route) return [];
  return activeReports().filter((r) => distToLine([r.lng, r.lat], route.coords) < 35);
}
function startReport() {
  S.draftType = 'pothole';
  // when coming from navigation, put the pin where the rider is (and don't let a pending refit move it)
  const at = N.lastPos;
  N.lastPos = null;
  show('report');
  if (at) {
    S.fit = null;
    map.jumpTo({ center: at, zoom: Math.max(map.getZoom(), 17), bearing: 0, pitch: 0 });
    const px = wide() ? (innerWidth + 450) / 2 : innerWidth / 2;
    map.panBy([innerWidth / 2 - px, innerHeight / 2 - pinY()], { duration: 0 });
  }
}
// the placement pin sits in the middle of the map area left visible between the search box and the sheet
function pinY() {
  const top = $('quick').getBoundingClientRect().bottom;
  const bottom = $('sheet').hidden || wide() ? innerHeight : innerHeight - (parseFloat($('sheet').style.height) || $('sheet').offsetHeight);
  return Math.round((top + bottom) / 2);
}
function placePin() { if (S.view === 'report') { $('placePin').style.top = pinY() + 'px'; $('placePin').style.left = (wide() ? (innerWidth + 450) / 2 : innerWidth / 2) + 'px'; } }
async function publishReport() {
  const c = map.unproject([wide() ? (innerWidth + 450) / 2 : innerWidth / 2, pinY()]);
  const r = { id: 'r' + Date.now(), cid: uuid(), type: S.draftType, note: ($('note')?.value || '').trim().slice(0, 280), lng: c.lng, lat: c.lat, created: Date.now(), still: 1, fixed: 0, myVote: 'still' };
  if (r.lat < BBOX.s || r.lat > BBOX.n || r.lng < BBOX.w || r.lng > BBOX.e) { toast(L('Solo se pueden reportar sitios en Bogotá.')); return; }
  S.reports.push(r); drawReports();
  track('report_add', { type: r.type, note: !!r.note });
  show(cur() ? 'route' : null);
  try {
    const id = await sbCall('add_report', addArgs(r));
    r.id = id; remember(id, 'still'); saveReports(); drawReports();
    toast(L('Reporte publicado. Todos los ciclistas lo verán. ¡Gracias!'));
  } catch (e) {
    if (/rate_limited/.test(e.message)) { S.reports.splice(S.reports.indexOf(r), 1); drawReports(); toast(L('Has enviado muchos reportes seguidos. Intenta más tarde.')); return; }
    if (e.status && e.status < 500) { S.reports.splice(S.reports.indexOf(r), 1); drawReports(); toast(L('No se pudo publicar el reporte.')); return; }
    r.pending = true; queue({ kind: 'add', report: r });
    toast(L('Sin señal: tu reporte se enviará cuando vuelva la conexión.'), 5000);
  }
}
function openReport(r) { if (!r) return; S.current = r; show('reportView'); S.fit = null; map.easeTo({ center: [r.lng, r.lat], zoom: Math.max(map.getZoom(), 15) }); }
function vote(v) { voteOn(S.current, v, 'sheet'); }
function voteOn(r, v, from) {
  if (!r || r.myVote) return;
  track('report_vote', { vote: v, type: r.type, from });
  r[v] += 1; r.myVote = v; remember(r.id, v); saveReports(); drawReports(); if (S.view && !N.on) rerender();
  if (r.pending) return; // its "still there" goes with the report itself
  sbCall('vote_report', { p_report: r.id, p_vote: v, p_device: DEVICE })
    .catch((e) => {
      if (!e.status || e.status >= 500) { queue({ kind: 'vote', id: r.id, vote: v }); return; }
      // refused (e.g. too many votes this hour): undo it so the rider can vote again later
      r[v] -= 1; r.myVote = null; const m = LS.get('bb_votes', {}); delete m[r.id]; LS.set('bb_votes', m);
      saveReports(); drawReports(); if (S.view && !N.on) rerender();
      toast(L(/rate_limited/.test(e.message) ? 'Has votado muchas veces seguidas. Intenta más tarde.' : 'No se pudo guardar tu voto.'));
    });
}
function drawReports() {
  markers.reports.forEach((m) => m.remove()); markers.reports = [];
  if (!S.layers.reports) return;
  for (const r of activeReports()) {
    const el = pinEl('rep', '!');
    el.setAttribute('role', 'button'); el.setAttribute('aria-label', REPORT_TYPES[r.type].label);
    el.addEventListener('click', (e) => { e.stopPropagation(); if (!N.on) openReport(r); });
    markers.reports.push(new maplibregl.Marker({ element: el }).setLngLat([r.lng, r.lat]).addTo(map));
  }
}

// ---------------------------------------------------------------- anonymous usage stats
// Small events ("searched a route", "started navigation", "answered a report pop-up") go to Supabase in
// batches, with the phone's random id and no names or places. Riders can turn this off in Capas y opciones.
// With signal they go out every ~20 s; without signal they wait on the phone (at most 300).
const EV = { q: LS.get('bb_events', []), timer: null, busy: false };
function track(n, p) {
  if (S.prefs.stats === false && n !== 'stats_off') return;
  EV.q.push({ n, p: p || {}, t: Date.now() });
  if (EV.q.length > 300) EV.q = EV.q.slice(-300);
  LS.set('bb_events', EV.q);
  clearTimeout(EV.timer); EV.timer = setTimeout(flushEvents, 20000);
}
async function flushEvents() {
  clearTimeout(EV.timer); EV.timer = null;
  if (EV.busy || !EV.q.length || NOSTATS) return;
  EV.busy = true;
  const batch = EV.q.slice(0, 50);
  try {
    await sbCall('log_events', { p_device: DEVICE, p_events: batch }, true);
    EV.q = EV.q.slice(batch.length);
  } catch (e) {
    if (e.status && e.status < 500 && !/rate_limited/.test(e.message)) EV.q = EV.q.slice(batch.length); // refused: drop, don't retry forever
  } finally {
    LS.set('bb_events', EV.q); EV.busy = false;
  }
  if (EV.q.length && !EV.timer) EV.timer = setTimeout(flushEvents, 5000);
}
// The part of the route the rider actually followed, without everything within 400 m (straight line) of where
// the ride started and ended, so home and work are never stored; simplified to a point every ~15 m.
// Used later to show popular routes.
const RIDE_TRIM = 400;
function rideGeom(lines) {
  const all = [];
  for (const l of lines) for (const p of l) if (!all.length || dist(all[all.length - 1], p) > 0.5) all.push(p);
  if (all.length < 2) return null;
  const a = all[0], b = all[all.length - 1];
  const far = (p) => dist(p, a) >= RIDE_TRIM && dist(p, b) >= RIDE_TRIM;
  let i0 = all.findIndex(far), i1 = all.length - 1;
  while (i1 >= 0 && !far(all[i1])) i1--;
  if (i0 < 0 || i1 - i0 < 1) return null;
  const cut = all.slice(i0, i1 + 1);
  const km = lineLength(cut) / 1000;
  if (km < 0.5) return null;
  const out = [cut[0]];
  for (const p of cut.slice(1)) if (dist(out[out.length - 1], p) >= 15) out.push(p);
  if (out[out.length - 1] !== cut[cut.length - 1]) out.push(cut[cut.length - 1]);
  return { km, geom: out.slice(0, 3000).map((p) => [+p[0].toFixed(4), +p[1].toFixed(4)]) };
}
function logRide(lines, mode, noCars) {
  if (S.prefs.stats === false || NOSTATS) return;
  const g = rideGeom(lines);
  if (!g) return;
  const args = { p_device: DEVICE, p_client_id: uuid(), p_mode: mode, p_km: +g.km.toFixed(2), p_no_cars: noCars, p_geom: g.geom };
  sbCall('log_ride', args).catch((e) => { if (!e.status || e.status >= 500) queue({ kind: 'ride', args }); });
}

// ---------------------------------------------------------------- navigation (follow the route with GPS)
const N = { on: false, route: null, watch: null, wake: null, sim: null, follow: true, idx: 0, progress: 0, offCount: 0, rerouting: false, lastReroute: 0, said: {}, marker: null, lastPos: null, first: true, man: null, nameFor: null };
function navPadding() {
  return { top: Math.round(innerHeight * 0.42), bottom: $('navBottom').offsetHeight + 16, left: 0, right: 0 };
}
async function requestWake() {
  try { if ('wakeLock' in navigator && document.visibilityState === 'visible') N.wake = await navigator.wakeLock.request('screen'); } catch { /* not supported or denied */ }
}
document.addEventListener('visibilitychange', () => { if (N.on && document.visibilityState === 'visible') requestWake(); });
let voices = [];
function loadVoices() { voices = window.speechSynthesis?.getVoices?.() || []; }
if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function speak(txt) {
  if (!S.prefs.voice || !window.speechSynthesis) return;
  try {
    const u = new SpeechSynthesisUtterance(txt);
    u.lang = LANG === 'en' ? 'en-US' : 'es-CO';
    u.voice = LANG === 'en' ? voices.find((v) => v.lang?.startsWith('en')) || null : voices.find((v) => v.lang === 'es-CO') || voices.find((v) => v.lang?.startsWith('es')) || null;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { /* ignore */ }
}
function startNav() {
  const r = cur();
  if (!r) return;
  if (!SIM && !navigator.geolocation) { toast(L('Tu navegador no permite ubicación.')); return; }
  Object.assign(N, { on: true, route: r, follow: true, idx: 0, progress: 0, offCount: 0, said: {}, first: true, man: null, ridden: [], reroutes: 0, t0: Date.now(), asked: {}, ask: null, mode: S.mode, noCars: r.noCars });
  N.viaAt = (S.via?.pts || []).map((p) => ({ p, at: snapTo(r, p, 0).along }));
  N.reps = repsAlong(r);
  track('nav_start', { mode: S.mode, km: +(r.length / 1000).toFixed(1), no_cars: r.noCars, via: !!S.via, voice: !!S.prefs.voice });
  document.body.classList.add('navigating');
  $('nav').hidden = false;
  $('sheet').hidden = true; $('placePin').hidden = true;
  hideSuggest();
  map.getSource('route-alt').setData({ type: 'FeatureCollection', features: [] });
  highlight(null);
  if (!N.marker) {
    const el = document.createElement('div'); el.className = 'me';
    el.innerHTML = '<div class="cone"></div><div class="dot"></div>';
    N.marker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', pitchAlignment: 'map' });
  }
  $('navVoice').innerHTML = S.prefs.voice ? ICONS.sound : ICONS.mute;
  $('navRecenter').hidden = true;
  requestWake();
  N.said[r.id + ':' + r.man[0].i + 'f'] = 1; // the first turn is announced with the start message
  renderNav();
  setNavText(L('Buscando señal GPS…'), '');
  speak(L('Iniciando {m}. {min} minutos.', { m: MODES[S.mode].label.toLowerCase(), min: Math.round(rTime(r) / 60) }) + (r.man[0].arrive ? '' : ' ' + L('{t} en {n} metros.', { t: manText(r.man[0]), n: Math.round(r.man[0].at / 10) * 10 })));
  // start from the beginning of the route until the first GPS fix arrives
  map.easeTo({ center: r.coords[0], zoom: 17, pitch: 45, bearing: bearing(r.coords[0], r.coords[Math.min(3, r.coords.length - 1)]), padding: navPadding(), duration: 800 });
  if (r.totals.cv > 0 && !cvStatus().open) toast(L('Ojo: la Ciclovía no está funcionando ahora; esos tramos tienen carros.'), 6000);
  if (SIM) startSim();
  else N.watch = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
}
function stopNav(arrived) {
  if (!N.on) return;
  N.on = false;
  N.ridden.push(sliceByDist(N.route, 0, N.progress));
  const km = N.ridden.reduce((a, l) => a + lineLength(l), 0) / 1000;
  track('nav_end', { arrived: !!arrived, mode: N.mode, km: +km.toFixed(1), min: Math.round((Date.now() - N.t0) / 60000), reroutes: N.reroutes });
  logRide(N.ridden, N.mode, N.noCars);
  if (N.ask && !N.ask.answered) track('report_popup', { answer: 'ignored', type: N.ask.x.r.type });
  N.ask = null; $('navAlert').hidden = true;
  if (N.watch != null) navigator.geolocation.clearWatch(N.watch);
  clearInterval(N.sim); N.watch = null; N.sim = null;
  try { N.wake?.release(); } catch { /* ignore */ }
  N.wake = null;
  window.speechSynthesis?.cancel();
  N.marker?.remove();
  document.body.classList.remove('navigating');
  $('nav').hidden = true;
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  map.getSource('route').setData(routeFC(cur()));
  show(arrived ? 'arrived' : 'route');
  drawRoutes(true);
}
function onPosErr(e) {
  if (e.code === 1) {
    // pause the trip (keep progress and what was ridden), and resume it if the rider turns location back on
    if (N.watch != null) navigator.geolocation.clearWatch(N.watch);
    N.watch = null;
    setNavText(L('Sin permiso de ubicación'), '');
    locDialog('blocked', 'nav').then((ok) => {
      if (!N.on) return;
      if (ok && N.watch == null) N.watch = navigator.geolocation.watchPosition(onPos, onPosErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
      else if (!ok) stopNav();
    });
  }
  else setNavText(L('Sin señal GPS…'), L('Sigue la línea en el mapa.'));
}
// nearest point on the route, searching first around the last known position
function snapTo(r, p, hint) {
  let best = { d: Infinity };
  const scan = (a, b) => {
    for (let i = Math.max(0, a); i < Math.min(r.coords.length - 1, b); i++) {
      const q = proj(p, r.coords[i], r.coords[i + 1]);
      if (q.d < best.d) best = { d: q.d, i, p: q.p, along: r.cum[i] + q.t * (r.cum[i + 1] - r.cum[i]) };
    }
  };
  scan(hint - 5, hint + 400);
  if (best.d > 40) scan(0, r.coords.length);
  return best;
}
function onPos(pos) {
  if (!N.on) return;
  const c = pos.coords, pt = [c.longitude, c.latitude], acc = c.accuracy || 20;
  N.lastPos = pt;
  const r = N.route;
  const s = snapTo(r, pt, N.idx);
  const limit = Math.max(30, Math.min(acc, 60));
  if (s.d > limit) N.offCount++; else N.offCount = 0;
  if ((N.first && s.d > 80) || N.offCount >= 3) reroute(pt);
  N.first = false;
  if (s.d <= limit) { N.idx = s.i; N.progress = Math.max(N.progress - 30, s.along); }
  const moving = c.speed != null && c.speed > 1.5 && c.heading != null && !isNaN(c.heading);
  const hd = moving ? c.heading : bearing(r.coords[Math.max(0, N.idx)], r.coords[Math.min(r.coords.length - 1, N.idx + 1)]);
  const shown = s.d < 20 ? s.p : pt;
  N.marker.setLngLat(shown).setRotation(hd).addTo(map);
  if (N.follow) map.easeTo({ center: shown, bearing: hd, pitch: 45, zoom: 17, padding: navPadding(), duration: 950, easing: (t) => t });
  renderNav();
  const toB = dist(pt, [S.B.lng, S.B.lat]);
  if (toB < 25 || (r.length - N.progress < 20 && s.d < limit)) { speak(L('Llegaste a tu destino.')); stopNav(true); }
}
async function reroute(pt) {
  if (N.rerouting || Date.now() - N.lastReroute < 15000) return;
  N.rerouting = true; N.lastReroute = Date.now(); N.offCount = 0;
  setNavText(L('Recalculando la ruta…'), '');
  speak(L('Recalculando'));
  try {
    const ahead = (N.viaAt || []).filter((v) => v.at > N.progress + 30).map((v) => v.p);
    const r = (N.mode === 'cv' && !ahead.length ? await cvRoute(pt, [S.B.lng, S.B.lat]).catch(() => null) : null)
      || withCv(await brouter(MODES[N.mode === 'cv' ? 'cv' : S.mode].profile, [pt, ...ahead, [S.B.lng, S.B.lat]]));
    if (!N.on) return;
    N.ridden.push(sliceByDist(N.route, 0, N.progress)); N.reroutes++;
    Object.assign(N, { route: r, idx: 0, progress: 0, said: {}, man: null });
    N.viaAt = ahead.map((p) => ({ p, at: snapTo(r, p, 0).along }));
    N.reps = repsAlong(r);
    map.getSource('route').setData(routeFC(r));
    renderNav();
  } catch { toast(L('No pude recalcular. Sigue hacia el destino.')); }
  finally { N.rerouting = false; }
}
function timeLeft(r, prog) {
  if (!r.times) return r.time * (1 - prog / r.length) * pace();
  const i = Math.max(0, N.idx), seg = r.cum[i + 1] - r.cum[i] || 1;
  const t = r.times[i] + Math.max(0, Math.min(1, (prog - r.cum[i]) / seg)) * ((r.times[i + 1] ?? r.times[i]) - r.times[i]);
  return Math.max(0, r.times[r.times.length - 1] - t) * pace();
}
function setNavText(text, next) { $('navText').textContent = text; if (next != null) $('navNext').textContent = next; $('navNext').hidden = !$('navNext').textContent; }
function renderNav() {
  const r = N.route, prog = N.progress;
  const mi = r.man.findIndex((m) => m.at > prog + 8);
  const m = r.man[mi < 0 ? r.man.length - 1 : mi];
  const dTo = Math.max(0, m.at - prog);
  const name = m.arrive ? S.B.label : S.names.get(turnKey(r, m));
  if (N.man !== m) { // new maneuver: fetch its street name and the following one
    N.man = m;
    for (const x of [m, r.man[mi + 1]]) if (x && !x.arrive && !S.names.has(turnKey(r, x))) turnName(r, x).then(() => { if (N.on && N.man === m) renderNav(); });
  }
  $('navIcon').innerHTML = manIcon(m);
  $('navDist').textContent = fmtM(dTo);
  const nx = r.man[mi + 1];
  let next = nx && nx.at - m.at < 200 ? L('Luego: {t}', { t: lc(manText(nx)) }) : '';
  if (!N.rerouting) setNavText(`${manText(m)}${name ? (m.arrive ? ': ' + name : ' ' + L('por {n}', { n: name })) : ''}`, next);
  // what kind of path you are on now, and when it changes
  const si = r.segs.findIndex((s) => r.cum[s.i1] > prog);
  const seg = r.segs[si < 0 ? r.segs.length - 1 : si];
  let change = null;
  for (let k = si + 1; si >= 0 && k < r.segs.length; k++) if (r.segs[k].t !== seg.t && r.segs[k].d >= 40) { change = r.segs[k]; break; }
  const dChange = change ? r.cum[change.i0] - prog : 0;
  $('navType').innerHTML = `<span class="sw ${seg.t}"></span><span>${TYPES[seg.t].label}${change && dChange < 2000 ? ` <em>· ${esc(L('{t} en {d}', { t: lc(TYPES[change.t].short), d: fmtM(dChange) }))}</em>` : ''}</span>`;
  const left = timeLeft(r, prog);
  $('navTime').textContent = fmtMin(left);
  $('navRest').textContent = `${fmtKm(Math.max(0, r.length - prog))} · ${L('llegas {t}', { t: clock(new Date(Date.now() + left * 1000)) })}`;
  // voice prompts
  const id = r.id + ':' + m.i;
  if (!m.arrive && !N.rerouting) {
    if (dTo < 170 && dTo > 70 && !N.said[id + 'f']) { N.said[id + 'f'] = 1; speak(L('En {n} metros, {t}', { n: Math.round(dTo / 50) * 50, t: lc(manText(m)) }) + (name ? ' ' + L('por {n}', { n: name }) : '')); }
    else if (dTo <= 35 && !N.said[id + 'n']) { N.said[id + 'n'] = 1; N.said[id + 'f'] = 1; speak(manText(m)); navigator.vibrate?.([70, 50, 70]); }
  }
  if (change && change.t === 'ca' && dChange < 120 && dChange > 20 && !N.said[r.id + 'ca' + change.i0]) {
    N.said[r.id + 'ca' + change.i0] = 1;
    if (!(dTo < 170 && Math.abs(dTo - dChange) < 60)) speak(L('Atención: en {n} metros, tramo con carros.', { n: Math.round(dChange / 10) * 10 }));
  }
  navReports(prog);
}
// Reports on the route, shown as a small silent line under the directions (no voice, no vibration):
// "Hueco en 180 m" while you approach, then for 15 s after you pass it "¿Sigue ahí?" with two buttons.
// Ignoring it is fine; it disappears by itself.
function repsAlong(r) {
  return activeReports().filter((x) => distToLine([x.lng, x.lat], r.coords) < 35)
    .map((x) => ({ r: x, at: snapTo(r, [x.lng, x.lat], 0).along })).sort((a, b) => a.at - b.at);
}
function navReports(prog) {
  const el = $('navAlert'), now = Date.now();
  if (el.dataset.k === 'thanks') return;
  el.style.top = Math.round($('navTop').getBoundingClientRect().bottom + 8) + 'px';
  if (N.ask && (now > N.ask.until || N.ask.answered)) {
    if (!N.ask.answered) track('report_popup', { answer: 'ignored', type: N.ask.x.r.type });
    N.ask = null;
  }
  if (!N.ask) {
    const passed = (N.reps || []).find((x) => prog - x.at >= 15 && prog - x.at < 150 && !N.asked[x.r.id]);
    if (passed) {
      N.asked[passed.r.id] = 1;
      if (!passed.r.myVote && !passed.r.pending) N.ask = { x: passed, until: now + 15000 };
    }
  }
  if (N.ask) {
    const r = N.ask.x.r;
    const html = `<span class="ic">${REPORT_TYPES[r.type].icon}</span><span class="tx">${esc(L('{t}: ¿sigue ahí?', { t: REPORT_TYPES[r.type].label }))}</span><button type="button" data-a="still">${L('Sí')}</button><button type="button" data-a="fixed">${L('Ya no')}</button>`;
    if (el.dataset.k !== 'ask' + r.id) { el.innerHTML = html; el.dataset.k = 'ask' + r.id; }
    el.className = 'navalert ask'; el.hidden = false;
    return;
  }
  const next = (N.reps || []).find((x) => x.at - prog > -10 && x.at - prog < 250);
  if (next) {
    const d = Math.max(0, next.at - prog);
    el.innerHTML = `<span class="ic">${REPORT_TYPES[next.r.type].icon}</span><span class="tx">${esc(d < 20 ? L('{t} aquí', { t: REPORT_TYPES[next.r.type].label }) : L('{t} en {d}', { t: REPORT_TYPES[next.r.type].label, d: fmtM(d) }))}</span>`;
    el.dataset.k = 'near'; el.className = 'navalert'; el.hidden = false;
    return;
  }
  el.hidden = true; el.dataset.k = '';
}
function answerAsk(a) {
  if (!N.ask) return;
  const r = N.ask.x.r;
  N.ask.answered = true;
  track('report_popup', { answer: a, type: r.type });
  voteOn(r, a, 'nav');
  const el = $('navAlert');
  el.innerHTML = `<span class="ic">${ICONS.check}</span><span class="tx">${esc(L('¡Gracias!'))}</span>`;
  el.dataset.k = 'thanks'; el.className = 'navalert';
  setTimeout(() => { if (N.on && el.dataset.k === 'thanks') { el.hidden = true; el.dataset.k = ''; N.ask = null; } }, 1800);
}
function startSim() {
  let d = 0;
  const speed = +(QS.get('simspeed') ?? 25); // metres per tick (one tick per second); 0 = positions come from the test
  if (!(speed > 0)) return;
  N.sim = setInterval(() => {
    if (!N.on) return;
    d += speed;
    const p = pointAtDist(N.route, Math.min(d, N.route.length));
    onPos({ coords: { longitude: p[0], latitude: p[1], accuracy: 5, speed: null, heading: null } });
    if (d > N.route.length + speed) clearInterval(N.sim);
  }, 1000);
}
function wireNav() {
  $('navExit').addEventListener('click', () => stopNav());
  $('navVoice').addEventListener('click', () => {
    S.prefs.voice = !S.prefs.voice; LS.set('bb_prefs', S.prefs);
    $('navVoice').innerHTML = S.prefs.voice ? ICONS.sound : ICONS.mute;
    toast(S.prefs.voice ? L('Voz activada') : L('Voz desactivada'), 1500);
    if (!S.prefs.voice) window.speechSynthesis?.cancel();
  });
  $('navOverview').addEventListener('click', () => { N.follow = false; $('navRecenter').hidden = false; fitTo(N.route.coords); });
  $('navRecenter').addEventListener('click', () => {
    N.follow = true; $('navRecenter').hidden = true;
    if (N.lastPos) map.easeTo({ center: N.marker.getLngLat(), zoom: 17, pitch: 45, bearing: N.marker.getRotation(), padding: navPadding(), duration: 600 });
  });
  $('navReport').addEventListener('click', () => { stopNav(); startReport(); });
  $('navAlert').addEventListener('click', (e) => { const b = e.target.closest('button[data-a]'); if (b) answerAsk(b.dataset.a); });
}

// ---------------------------------------------------------------- IDU overlay (loaded per view from the city map server)
const IDU_URL = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/Mapa_Referencia/Mapa_Referencia/MapServer/18/query';
const SURFACE = { 0: 'Sin dato', 1: 'Concreto', 2: 'Asfalto', 3: 'Mixtos', 4: 'Adoquín concreto', 5: 'Adoquín arcilla' }; // translated when shown
const iduFeatures = new Map();
const IDU_STEP = 0.05;
const iduLoading = new Map(); // tile -> promise, so the map and the route check never fetch the same tile twice
async function loadIdu() {
  if (!S.layers.idu || map.getZoom() < 12.5) return;
  // load in 0.05° tiles so panning back and forth doesn't repeat requests
  const b = map.getBounds();
  await loadIduBox(b.getWest(), b.getSouth(), b.getEast(), b.getNorth(), 12);
  map.getSource('idu')?.setData({ type: 'FeatureCollection', features: [...iduFeatures.values()] });
}
async function loadIduBox(w, s, e, n, max = 40) {
  const tiles = [];
  for (let x = Math.floor(w / IDU_STEP); x <= Math.floor(e / IDU_STEP); x++)
    for (let y = Math.floor(s / IDU_STEP); y <= Math.floor(n / IDU_STEP); y++) tiles.push([x, y]);
  await Promise.all(tiles.slice(0, max).map(([x, y]) => {
    const k = x + ',' + y;
    if (!iduLoading.has(k)) iduLoading.set(k, loadIduTile(x, y).catch(() => iduLoading.delete(k)));
    return iduLoading.get(k);
  }));
}
async function loadIduTile(x, y) {
  const step = IDU_STEP;
  {
    try {
      for (let offset = 0; offset < 4000; offset += 1000) {
        const q = new URLSearchParams({
          where: '1=1', geometry: `${x * step},${y * step},${(x + 1) * step},${(y + 1) * step}`, geometryType: 'esriGeometryEnvelope',
          inSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'OBJECTID,CICTSUPERF', outSR: '4326', geometryPrecision: '6',
          resultOffset: String(offset), resultRecordCount: '1000', f: 'geojson',
        });
        const j = await (await fetchT(`${IDU_URL}?${q}`, {}, 20000)).json();
        for (const f of j.features || []) if (f.geometry) iduFeatures.set(f.id ?? f.properties.OBJECTID, { type: 'Feature', properties: { s: SURFACE[f.properties.CICTSUPERF] ?? 'Sin dato' }, geometry: f.geometry });
        if (!j.properties?.exceededTransferLimit && !j.exceededTransferLimit) break;
      }
    } catch (e) { console.warn('IDU', e); throw e; }
  }
}

// ---------------------------------------------------------------- city map vs OpenStreetMap
// A stretch OSM tags as "with cars" but where the city's ciclorruta layer (IDU) runs alongside is
// probably mislabelled in OSM (or the city layer is out of date). Mark it so riders can say which is right.
function iduIndex() {
  // bounding boxes of the city polygons in local metres, rebuilt only when new tiles arrived
  if (iduIndex.n === iduFeatures.size) return iduIndex.list;
  const list = [];
  for (const f of iduFeatures.values()) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
    for (const poly of polys) {
      let w = 180, s = 90, e = -180, n = -90;
      for (const [x, y] of poly[0]) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
      list.push({ w, s, e, n, rings: poly });
    }
  }
  iduIndex.n = iduFeatures.size; iduIndex.list = list;
  return list;
}
function nearIdu(p, list, m = 14) {
  const dx = m / (111320 * Math.cos(p[1] * Math.PI / 180)), dy = m / 110540;
  for (const q of list) {
    if (p[0] < q.w - dx || p[0] > q.e + dx || p[1] < q.s - dy || p[1] > q.n + dy) continue;
    for (const ring of q.rings) {
      let inside = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i], [xj, yj] = ring[j];
        if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
        if (proj(p, ring[j], ring[i]).d < m) return true;
      }
      if (inside) return true;
    }
  }
  return false;
}
async function checkIdu() {
  const routes = MODE_KEYS.map((k) => S.routes[k]).filter(Boolean);
  if (!routes.length) return;
  let w = 180, s = 90, e = -180, n = -90;
  for (const r of routes) for (const [x, y] of r.coords) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  try { await loadIduBox(w, s, e, n); } catch { return; }
  const list = iduIndex();
  let found = 0;
  for (const r of routes) {
    if (!MODE_KEYS.some((k) => S.routes[k] === r)) continue; // a new search replaced it meanwhile
    for (const t of tramosOf(r)) {
      if (t.t !== 'ca' || t.d < 60 || t.idu != null) continue;
      const len = lineLength(t.coords), k = Math.max(3, Math.min(40, Math.round(len / 25)));
      let hit = 0;
      for (let i = 0; i <= k; i++) if (nearIdu(pointAlong(t.coords, i / k), list)) hit++;
      t.idu = hit / (k + 1) >= 0.6;
      if (t.idu) found++;
    }
  }
  if (found) {
    track('idu_mismatch', { n: found });
    if (['route', 'steps'].includes(S.view) && !N.on) rerender();
  }
}

// ---------------------------------------------------------------- places for cyclists (Overpass / OpenStreetMap)
// Bike shops and workshops, self-service repair stations, air pumps and "montallantas" (tyre shops, which
// in Colombia also fix bike punctures). Search near the rider, or along the current route.
const SVC = {
  repair: { get label() { return L('Talleres'); }, get one() { return L('Taller de bicicletas'); }, icon: ICONS.wrench, cls: 'shop' },
  station: { get label() { return L('Estaciones'); }, get one() { return L('Estación de reparación'); }, icon: ICONS.wrench, cls: 'station' },
  air: { get label() { return L('Aire'); }, get one() { return L('Aire / bomba'); }, icon: ICONS.pump, cls: 'air' },
  tyre: { get label() { return L('Montallantas'); }, get one() { return L('Montallanta'); }, icon: ICONS.tyre, cls: 'tyre' },
};
// Public Overpass servers are often overloaded (overpass-api.de answers "at capacity" or takes a minute),
// so ask all of them at once and use the first good answer. Answers are kept for a day on the phone.
const OVERPASS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const SVC_TTL = 24 * 3600e3;
// Main source: a snapshot of every place in Bogotá shipped with the app (data/places.json, refreshed weekly
// by a GitHub Action). Live Overpass is only a fallback if that file can't be read.
let placesFile = null;
function placesSnapshot() {
  placesFile = placesFile || fetchT('data/places.json', {}, 15000).then((r) => { if (!r.ok) throw new Error('places ' + r.status); return r.json(); })
    .then((j) => { if (!Array.isArray(j.elements) || !j.elements.length) throw new Error('places empty'); return j; })
    .catch((e) => { placesFile = null; throw e; });
  return placesFile;
}
const SV = { filter: 'all', where: 'near', list: [], loading: false, error: '', center: null, key: '' };
function svcKind(t) {
  if (t.shop === 'bicycle' || t['service:bicycle:repair'] === 'yes') return 'repair';
  if (t.amenity === 'bicycle_repair_station') return 'station';
  if (t.shop === 'tyres' || t.craft === 'tyre') return 'tyre';
  return 'air';
}
async function overpass(q) {
  const ctl = new AbortController();
  const one = async (u) => {
    const r = await fetchT(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctl.signal }, 45000);
    if (!r.ok) throw new Error('Overpass ' + r.status);
    const j = await r.json();
    if (!Array.isArray(j.elements) || (j.remark && /error|timed out|runtime/i.test(j.remark) && !j.elements.length)) throw new Error('Overpass ' + (j.remark || 'bad answer'));
    return j;
  };
  try { return await Promise.any(OVERPASS.map(one)); }
  catch (e) { throw (e.errors && e.errors[0]) || e; }
  finally { ctl.abort(); }
}
function svcCache(key, val) {
  const all = LS.get('bb_places', {});
  const now = Date.now();
  if (val === undefined) { const c = all[key]; return c && now - c.t < SVC_TTL ? c.j : null; }
  for (const k of Object.keys(all)) if (now - all[k].t >= SVC_TTL) delete all[k];
  const keys = Object.keys(all); while (keys.length >= 8) delete all[keys.shift()];
  all[key] = { t: now, j: val };
  try { LS.set('bb_places', all); } catch { /* full: skip */ }
}
function myPosition(ms = 7000) {
  return new Promise((ok) => {
    if (N.lastPos) return ok(N.lastPos);
    if (!navigator.geolocation) return ok(null);
    navigator.geolocation.getCurrentPosition((p) => ok([p.coords.longitude, p.coords.latitude]), () => ok(null), { enableHighAccuracy: false, timeout: ms, maximumAge: 120000 });
  });
}
function openServices(filter) {
  if (filter) SV.filter = filter;
  SV.where = cur() ? 'route' : 'near';
  track('services_open', { where: SV.where });
  show('services');
  loadServices();
}
async function loadServices() {
  const r = cur();
  const where = r ? SV.where : 'near';
  SV.loading = true; SV.error = ''; SV.list = [];
  if (S.view === 'services') rerender();
  const key = Math.random().toString(36);
  SV.key = key;
  let box, ref = null;
  if (where === 'route') {
    const b = new maplibregl.LngLatBounds(); r.coords.forEach((c) => b.extend(c));
    box = [b.getSouth() - 0.004, b.getWest() - 0.004, b.getNorth() + 0.004, b.getEast() + 0.004];
  } else {
    ref = (await myPosition()) || map.getCenter().toArray();
    SV.center = ref;
    const dy = 0.027, dx = 0.027 / Math.cos(ref[1] * Math.PI / 180); // about 3 km
    box = [ref[1] - dy, ref[0] - dx, ref[1] + dy, ref[0] + dx];
  }
  // rounded so nearby searches share the cached answer
  const bbox = box.map((v, i) => (i < 2 ? Math.floor(v * 200) : Math.ceil(v * 200)) / 200).map((v) => v.toFixed(3)).join(',');
  const q = `[out:json][timeout:25][bbox:${bbox}];(nwr[shop~"^(bicycle|tyres)$"];nwr[amenity~"^(bicycle_repair_station|compressed_air)$"];nwr["service:bicycle:repair"="yes"];nwr["service:bicycle:pump"="yes"];nwr[craft=tyre];);out center 400;`;
  try {
    let j = null;
    try {
      const all = await placesSnapshot();
      const [s0, w0, n0, e0] = box;
      j = { elements: all.elements.filter((el) => el.lat >= s0 && el.lat <= n0 && el.lon >= w0 && el.lon <= e0) };
    } catch (e) { console.warn('places snapshot', e); }
    if (!j) j = svcCache(bbox);
    if (!j) { j = await overpass(q); svcCache(bbox, { elements: j.elements }); }
    if (SV.key !== key) return;
    const seen = new Set();
    let list = [];
    for (const el of j.elements || []) {
      const t = el.tags || {};
      const lng = el.lon ?? el.center?.lon, lat = el.lat ?? el.center?.lat;
      if (lng == null || seen.has(el.type + el.id)) continue;
      seen.add(el.type + el.id);
      const kind = svcKind(t);
      const p = { id: el.type + el.id, k: kind, get name() { return t.name || SVC[kind].one; }, kind: SVC[kind].one, lng, lat, hours: t.opening_hours, phone: t.phone || t['contact:phone'], address: [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' '), air: kind === 'air' || t['service:bicycle:pump'] === 'yes' || t.pump === 'yes' };
      if (where === 'route') {
        const s2 = snapTo(r, [lng, lat], 0);
        if (s2.d > 300) continue;
        p.off = s2.d; p.at = s2.along;
      } else { p.d = dist(ref, [lng, lat]); if (p.d > 3500) continue; }
      list.push(p);
    }
    list.sort((a, b) => (where === 'route' ? a.at - b.at : a.d - b.d));
    SV.list = list.slice(0, 80);
  } catch (e) { console.warn(e); SV.error = 'No se pudieron cargar los lugares (el servidor de OpenStreetMap no respondió). Intenta de nuevo.'; } // message translated when shown
  SV.loading = false;
  if (S.view === 'services' || S.view === 'place') { if (S.view === 'services') rerender(); drawServices(true); }
}
const svcVisible = () => SV.list.filter((p) => SV.filter === 'all' || p.k === SV.filter || (SV.filter === 'air' && p.air) || (SV.filter === 'repair' && p.k === 'station'));
function drawServices(fit) {
  markers.services.forEach((m) => m.remove()); markers.services = [];
  if (!['services', 'place'].includes(S.view)) return;
  const vis = svcVisible();
  for (const p of vis) {
    const pe = pinEl(SVC[p.k].cls, SVC[p.k].icon);
    pe.setAttribute('role', 'button'); pe.setAttribute('aria-label', p.name);
    pe.addEventListener('click', (e) => { e.stopPropagation(); if (!N.on) openPlace(p); });
    markers.services.push(new maplibregl.Marker({ element: pe }).setLngLat([p.lng, p.lat]).addTo(map));
  }
  if (fit && vis.length) {
    const pts = vis.slice(0, 12).map((p) => [p.lng, p.lat]);
    if (SV.where === 'near' && SV.center && !cur()) pts.push(SV.center);
    if (cur() && SV.where === 'route') fitTo(cur().coords); else fitTo(pts, { maxZoom: 16 });
  }
}
function openPlace(p) {
  track('place_open', { kind: p.k || null });
  S.current = p;
  show('place');
  S.fit = null;
  map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 16), padding: { top: 0, bottom: (parseFloat($('sheet').style.height) || 0) / 2, left: 0, right: 0 }, duration: 500 });
  map.once('moveend', () => map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }));
}

function applyLayers() {
  const v = S.layers.idu ? 'visible' : 'none';
  for (const id of ['idu-line', 'idu-fill']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', v);
  loadIdu(); drawReports();
}

// ---------------------------------------------------------------- Ciclovía (Sundays and holidays, 7 a.m. to 2 p.m.)
// The city closes ~141 km of main roads to cars on Sundays and public holidays. data/ciclovia.geojson is the 2026
// network: OpenStreetMap's Ciclovía routes + changes the city announced (scripts/fetch-ciclovia.mjs). With "plan with the Ciclovía" on:
// - every route counts its stretches on the Ciclovía as car-free (type 'cv', only where OSM said cars or a painted lane);
// - a fourth route, "Por la Ciclovía", rides along it: BRouter to the best entry point, the Ciclovía itself, BRouter
//   from the exit. Entry and exit come from a shortest-path search where Ciclovía km "cost" less than km on streets.
const CV = { data: null, loading: null, graph: null, grid: null, sel: null };
const CV_SPEED = 4.5; // m/s (16 km/h): the Ciclovía is shared with runners, skaters and families
const CV_NEAR = 30;   // a route point this close to the Ciclovía's line is on it (lines follow the road's centre)
function loadCiclovia() {
  if (CV.data) return Promise.resolve(CV.data);
  if (!CV.loading) {
    CV.loading = fetchT('data/ciclovia.geojson', {}, 20000).then((r) => r.json()).then((j) => {
      CV.data = j;
      map?.getSource('cv')?.setData(j);
      return j;
    }).catch((e) => { CV.loading = null; throw e; });
  }
  return CV.loading;
}
// Colombian public holidays (Ley Emiliani: most move to the next Monday). The Ciclovía also runs on these days.
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day);
}
const DAY = 864e5;
const ymd = (t) => new Date(t).toISOString().slice(0, 10);
function holidaysCO(y) {
  const out = new Map();
  const add = (t, n) => out.set(ymd(t), n);
  const monday = (t) => { const w = new Date(t).getUTCDay(); return w === 1 ? t : t + (((8 - w) % 7) * DAY); };
  [[1, 1, 'Año Nuevo'], [5, 1, 'Día del Trabajo'], [7, 20, 'Día de la Independencia'], [8, 7, 'Batalla de Boyacá'], [12, 8, 'Inmaculada Concepción'], [12, 25, 'Navidad']]
    .forEach(([m, d, n]) => add(Date.UTC(y, m - 1, d), n));
  [[1, 6, 'Reyes Magos'], [3, 19, 'San José'], [6, 29, 'San Pedro y San Pablo'], [8, 15, 'Asunción de la Virgen'], [10, 12, 'Día de la Raza'], [11, 1, 'Todos los Santos'], [11, 11, 'Independencia de Cartagena']]
    .forEach(([m, d, n]) => add(monday(Date.UTC(y, m - 1, d)), n));
  const e = easter(y);
  add(e - 3 * DAY, 'Jueves Santo'); add(e - 2 * DAY, 'Viernes Santo');
  add(e + 43 * DAY, 'Ascensión del Señor'); add(e + 64 * DAY, 'Corpus Christi'); add(e + 71 * DAY, 'Sagrado Corazón');
  return out;
}
// Bogotá is UTC-5 all year (no daylight saving), so "local" dates are UTC dates shifted by 5 h
function cvStatus(now = Date.now()) {
  const loc = now - 5 * 3600e3;
  const isDay = (t) => new Date(t).getUTCDay() === 0 || holidaysCO(new Date(t).getUTCFullYear()).has(ymd(t));
  const holiday = (t) => holidaysCO(new Date(t).getUTCFullYear()).get(ymd(t)) || null;
  const mins = new Date(loc).getUTCHours() * 60 + new Date(loc).getUTCMinutes();
  const today = isDay(loc);
  const st = { today: today && mins < 14 * 60, open: today && mins >= 7 * 60 && mins < 14 * 60, soon: today && mins < 7 * 60, holiday: today ? holiday(loc) : null, minsLeft: 14 * 60 - mins };
  let t = loc + (st.today ? 0 : DAY);
  while (!isDay(t)) t += DAY;
  st.next = t; st.nextHoliday = holiday(t); st.nextIsToday = st.today;
  return st;
}
function cvDateText(t) {
  const d = new Date(t);
  return d.toLocaleDateString(LANG === 'en' ? 'en-US' : 'es-CO', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
}
function cvHoursText() {
  const st = cvStatus();
  if (st.open) return L('Hoy hay Ciclovía hasta las 2:00 p. m. (quedan {t}).', { t: fmtMin(st.minsLeft * 60) });
  if (st.soon) return L('Hoy hay Ciclovía de 7:00 a. m. a 2:00 p. m.');
  return L('Próxima Ciclovía: {d}, de 7:00 a. m. a 2:00 p. m.', { d: cvDateText(st.next) }) + (st.nextHoliday ? ` (${L('festivo')})` : '');
}
// a warning on routes that use the Ciclovía when it isn't running now
function cvRouteNote(r) {
  const st = cvStatus();
  const km = fmtKm(r.totals.cv);
  if (st.open) return `<div class="cvnote ok">${ICONS.bike}<span>${L('{km} por la Ciclovía, abierta ahora hasta las 2:00 p. m.', { km })}</span></div>`;
  return `<div class="cvnote">${ICONS.warn}<span>${L('{km} por la Ciclovía. Solo está cerrada a los carros domingos y festivos de 7:00 a. m. a 2:00 p. m.; a otras horas esos tramos tienen carros.', { km })} ${esc(cvHoursText())}</span></div>`;
}

// graph of the Ciclovía: lines cut every ≤ 60 m, joined where lines meet
function cvBuild() {
  if (CV.graph || !CV.data) return CV.graph;
  const nodes = [], fid = [], adj = [], end = [];
  const link = (a, b, w) => { adj[a].push([b, w]); adj[b].push([a, w]); };
  CV.data.features.forEach((f, fi) => {
    for (const part of f.geometry.coordinates) {
      let prev = -1;
      for (let i = 0; i < part.length; i++) {
        const pts = [part[i]];
        if (i > 0) { const d = dist(part[i - 1], part[i]), n = Math.ceil(d / 60); pts.length = 0; for (let k = 1; k <= n; k++) pts.push([part[i - 1][0] + (part[i][0] - part[i - 1][0]) * k / n, part[i - 1][1] + (part[i][1] - part[i - 1][1]) * k / n]); }
        for (const p of pts) {
          const id = nodes.length; nodes.push(p); fid.push(fi); adj.push([]); end.push(false);
          if (prev >= 0) link(prev, id, dist(nodes[prev], p));
          prev = id;
        }
        if (i === 0 || i === part.length - 1) end[prev] = true;
      }
    }
  });
  const G = 0.002, cell = (p) => Math.floor(p[0] / G) + ',' + Math.floor(p[1] / G);
  const grid = new Map();
  nodes.forEach((p, i) => { const c = cell(p); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(i); });
  const around = (p) => { const x = Math.floor(p[0] / G), y = Math.floor(p[1] / G), out = []; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.push(...(grid.get((x + dx) + ',' + (y + dy)) || [])); return out; };
  // join lines that cross or touch (40 m), and loose line ends to anything close (130 m)
  nodes.forEach((p, i) => {
    for (const j of around(p)) {
      if (j <= i || adj[i].some(([k]) => k === j)) continue;
      const d = dist(p, nodes[j]);
      if (d < 40 && (fid[i] !== fid[j] || d < 15) && Math.abs(i - j) > 2) link(i, j, d);
      else if (d < 130 && (end[i] || end[j]) && Math.abs(i - j) > 3) link(i, j, d);
    }
  });
  CV.graph = { nodes, fid, adj, around };
  return CV.graph;
}
// distance from a point to the Ciclovía, and which stretch it is
function cvNear(p) {
  const g = cvBuild();
  if (!g) return { d: Infinity };
  let best = { d: Infinity };
  for (const i of g.around(p)) for (const [j] of g.adj[i]) {
    if (g.fid[j] !== g.fid[i]) continue;
    const q = proj(p, g.nodes[i], g.nodes[j]);
    if (q.d < best.d) best = { d: q.d, p: q.p, f: g.fid[i] };
  }
  return best;
}
// stretches that OSM marks "with cars" or "painted lane" but are on the Ciclovía become 'cv' (≥ 150 m in a row)
function cvMark(r) {
  r.rawSegs ||= r.segs;
  r.segs = r.rawSegs;
  if (S.cvPlan && cvBuild()) {
    const near = r.coords.map((p) => cvNear(p));
    const out = [];
    for (const s of r.rawSegs) {
      if (s.t !== 'ca' && s.t !== 'pa') { out.push(s); continue; }
      let j0 = s.i0;
      const flush = (j1, on) => {
        if (j1 <= j0) return;
        const d = r.cum[j1] - r.cum[j0];
        const t = on && d >= 150 ? 'cv' : s.t;
        const last = out[out.length - 1];
        const piece = { t, d: s.d * (d / Math.max(1, r.cum[s.i1] - r.cum[s.i0])), i0: j0, i1: j1, coords: r.coords.slice(j0, j1 + 1) };
        if (t === 'cv') piece.cvName = CV.data.features[near[Math.floor((j0 + j1) / 2)].f]?.properties.name;
        if (last && last.t === t && last.i1 === j0 && t !== 'cv') { last.d += piece.d; last.i1 = j1; last.coords.push(...piece.coords.slice(1)); }
        else out.push(piece);
        j0 = j1;
      };
      let on = near[s.i0].d < CV_NEAR;
      for (let k = s.i0 + 1; k <= s.i1; k++) {
        const nowOn = near[k].d < CV_NEAR && near[k - 1].d < CV_NEAR;
        if (nowOn !== on) { flush(k - 1, on); on = nowOn; }
      }
      flush(s.i1, on);
    }
    r.segs = out;
  }
  const { totals, pct } = shares(r.segs);
  Object.assign(r, { totals, pct, noCars: 100 - pct.ca });
  return r;
}
const withCv = (r) => (r.isCv ? r : cvMark(r));

// best way to use the Ciclovía from a to b: Dijkstra where each node can be reached straight from a (cost ×1.7,
// streets are slower and less pleasant) and riding the Ciclovía costs ×0.8; then leave it for b (×1.7 again)
function cvPlanPath(a, b) {
  const g = cvBuild();
  if (!g) return null;
  const n = g.nodes.length, ACC = 1.7, RIDE = 0.8;
  const cost = new Float64Array(n), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
  for (let i = 0; i < n; i++) cost[i] = ACC * dist(a, g.nodes[i]);
  let best = -1, bestCost = Infinity;
  for (let it = 0; it < n; it++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || cost[i] < cost[u])) u = i;
    if (u < 0 || cost[u] >= bestCost) break;
    done[u] = 1;
    const total = cost[u] + ACC * dist(g.nodes[u], b);
    if (total < bestCost && prev[u] >= 0) { bestCost = total; best = u; }
    for (const [v, w] of g.adj[u]) if (!done[v] && cost[u] + RIDE * w < cost[v]) { cost[v] = cost[u] + RIDE * w; prev[v] = u; }
  }
  if (best < 0) return null;
  const path = [];
  for (let u = best; u >= 0; u = prev[u]) path.push(u);
  path.reverse();
  const coords = path.map((i) => g.nodes[i]);
  const cvLen = lineLength(coords);
  if (cvLen < 800) return null; // not worth it: less than 800 m on the Ciclovía
  // nor when it means a huge detour (then "lejos" shows on the card)
  if (dist(a, coords[0]) + cvLen + dist(coords[coords.length - 1], b) > 1.8 * dist(a, b) + 1500) return null;
  return { coords, fids: path.map((i) => g.fid[i]) };
}
async function cvRoute(a, b) {
  await loadCiclovia();
  const plan = cvPlanPath(a, b);
  if (!plan) return null;
  const entry = plan.coords[0], exit = plan.coords[plan.coords.length - 1];
  const [l1, l3] = await Promise.all([
    dist(a, entry) > 40 ? brouter(MODES.cv.profile, [a, entry]) : null,
    dist(exit, b) > 40 ? brouter(MODES.cv.profile, [exit, b]) : null,
  ]);
  return cvJoin(l1 && cvMark(l1), plan, l3 && cvMark(l3));
}
// one route object (same shape as parseRoute's) from: street leg, Ciclovía, street leg
function cvJoin(l1, plan, l3) {
  const coords = [], segs = [], man = [], times = [];
  let t0 = 0;
  const lastT = () => (times.length ? times[times.length - 1] : 0);
  const addLeg = (r) => {
    const off = coords.length;
    if (off) t0 = lastT() + dist(coords[off - 1], r.coords[0]) / 4.5;
    const tt = r.times || r.cum.map((d) => (d / (r.length || 1)) * r.time);
    r.coords.forEach((c, i) => { coords.push(c); times.push(t0 + tt[i]); });
    for (const s of r.segs) segs.push({ ...s, i0: s.i0 + off, i1: s.i1 + off });
    for (const m of r.man) if (!m.arrive) man.push({ ...m, i: m.i + off });
    return off;
  };
  if (l1) addLeg(l1);
  // the Ciclovía part
  const off = coords.length;
  t0 = off ? lastT() + dist(coords[off - 1], plan.coords[0]) / 4.5 : 0;
  let d = 0;
  plan.coords.forEach((c, i) => { if (i) d += dist(plan.coords[i - 1], c); coords.push(c); times.push(t0 + d / CV_SPEED); });
  const names = CV.data.features.map((f) => f.properties.name);
  // one stretch per Ciclovía corridor, a direction at each change of corridor and at sharp turns
  let k0 = 0;
  for (let k = 1; k <= plan.fids.length; k++) {
    if (k < plan.fids.length && plan.fids[k] === plan.fids[k0]) continue;
    const sc = plan.coords.slice(k0, Math.min(k + 1, plan.coords.length));
    segs.push({ t: 'cv', d: lineLength(sc), i0: off + k0, i1: off + Math.min(k, plan.coords.length - 1), coords: sc, cvName: names[plan.fids[k0]] });
    k0 = k;
  }
  const angleAt = (pts, i) => {
    const back = pts[Math.max(0, i - 2)], here = pts[i], fwd = pts[Math.min(pts.length - 1, i + 2)];
    if (back === here || fwd === here) return 0;
    return ((bearing(here, fwd) - bearing(back, here) + 540) % 360) - 180;
  };
  const before = off ? coords[off - 1] : null;
  man.push({ i: off, cv: 'in', name: names[plan.fids[0]], angle: before ? ((bearing(plan.coords[0], plan.coords[Math.min(2, plan.coords.length - 1)]) - bearing(before, plan.coords[0]) + 540) % 360) - 180 : 0 });
  let lastAt = 0;
  for (let k = 1; k < plan.coords.length - 1; k++) {
    const a = angleAt(plan.coords, k);
    const sw = plan.fids[k] !== plan.fids[k - 1];
    if ((sw || Math.abs(a) >= 50) && lineLength(plan.coords.slice(lastAt, k + 1)) > 80) {
      man.push(sw ? { i: off + k, cv: 'switch', name: names[plan.fids[k]], angle: a } : { i: off + k, cmd: 2, exit: 0, angle: a });
      lastAt = k;
    }
  }
  if (l3) {
    const o3 = coords.length;
    addLeg(l3);
    man.push({ i: o3 - 1, cv: 'out', angle: ((bearing(l3.coords[0], l3.coords[Math.min(2, l3.coords.length - 1)]) - bearing(coords[o3 - 2], coords[o3 - 1]) + 540) % 360) - 180 });
  }
  man.sort((x, y) => x.i - y.i);
  man.push({ i: coords.length - 1, arrive: true });
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + dist(coords[i - 1], coords[i]));
  for (const m of man) m.at = cum[m.i];
  const { totals, pct } = shares(segs);
  return {
    id: ++routeSeq, isCv: true, coords, cum, segs, rawSegs: segs, totals, pct, man, times,
    length: cum[cum.length - 1], time: times[times.length - 1], ascend: (l1?.ascend || 0) + (l3?.ascend || 0), noCars: 100 - pct.ca,
  };
}

// map layer, the planner view and its actions
function cvShowLayer(on) {
  S.layers.cv = on;
  if (on) loadCiclovia().catch(() => toast(L('No se pudo cargar el mapa de la Ciclovía.')));
  for (const id of ['cv-casing', 'cv-line']) if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}
function cvSetPlan(on) {
  if (S.cvPlan === on) return;
  S.cvPlan = on;
  track('cv_plan', { on });
  if (on) cvShowLayer(true);
  if (!on && S.mode === 'cv') S.mode = 'infra';
  if (S.A && S.B && !N.on) computeRoutes();
}
async function openCiclovia() {
  track('cv_open', { day: cvStatus().today });
  cvShowLayer(true);
  CV.sel = null;
  show('ciclovia');
  try { await loadCiclovia(); if (S.view === 'ciclovia') { rerender(); if (!cur()) cvFitAll(); } } catch { if (S.view === 'ciclovia') rerender(); }
}
const cvFlat = (f) => f.geometry.coordinates.flat();
function cvFitAll() { if (CV.data) { S.fitMaxZoom = 13; fitTo(CV.data.features.flatMap(cvFlat), { maxZoom: 13 }); } }
function cvSelect(i) {
  const f = CV.data?.features[i];
  if (!f) return;
  CV.sel = i;
  rerender();
  if (S.snap === 'full') setSnap('half');
  map.getSource('hl')?.setData({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: f.geometry }] });
  S.fitMaxZoom = 15;
  fitTo(cvFlat(f), { maxZoom: 15 });
}
// ride from where you are (or the origin you picked) to the closest point of the Ciclovía, or of one stretch
async function cvGoTo(fi) {
  await loadCiclovia();
  let from = S.A ? [S.A.lng, S.A.lat] : null;
  if (!from) {
    if (!(await ensureLocation('origin'))) return;
    toast(L('Buscando tu ubicación…'), 2500);
    from = await myPosition();
    if (!from) { toast(L('No pude saber dónde estás. Elige el origen arriba.')); return; }
    S.A = { lng: from[0], lat: from[1], label: L('Mi ubicación') }; makeMarker('A', S.A); $('from').value = S.A.label;
  }
  const g = cvBuild();
  let best = { d: Infinity };
  g.nodes.forEach((p, i) => { if (fi == null || g.fid[i] === fi) { const d = dist(from, p); if (d < best.d) best = { d, p, f: g.fid[i] }; } });
  if (!best.p) return;
  if (best.d < 60) { toast(L('Ya estás en la Ciclovía.')); return; }
  track('cv_goto', { km: +(best.d / 1000).toFixed(1), one: fi != null });
  map.getSource('hl')?.setData({ type: 'FeatureCollection', features: [] });
  setPoint('B', { lng: best.p[0], lat: best.p[1] }, L('Ciclovía: {n}', { n: CV.data.features[best.f].properties.name }));
}
function cvPlanTrip() {
  cvSetPlan(true);
  if (S.A && S.B) return;
  show(null);
  toast(L('Elige el origen y el destino: verás la opción “Por la Ciclovía”.'), 4500);
  $(S.A ? 'to' : 'from').focus();
}

// ---------------------------------------------------------------- menu (☰)
function setMenu(open) {
  $('menu').hidden = !open; $('menuBack').hidden = !open;
  $('menuBtn').setAttribute('aria-expanded', open);
  if (open) {
    const st = cvStatus();
    $('cvMenuText').textContent = st.open ? L('¡Hoy hay Ciclovía! Hasta las 2:00 p. m.') : st.soon ? L('Hoy desde las 7:00 a. m.') : L('Próxima: {d}', { d: cvDateText(st.next) });
    $('menu').querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lang === LANG));
    $('savedBtn').hidden = !S.saved.length;
    track('menu_open');
  }
}
function cvChip() {
  const st = cvStatus();
  $('cvChip').hidden = !st.today;
}
function wireMenu() {
  $('menuBtn').addEventListener('click', () => setMenu($('menu').hidden));
  $('menuBack').addEventListener('click', () => setMenu(false));
  $('menuClose').addEventListener('click', () => setMenu(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('menu').hidden) setMenu(false); });
  // any item closes the menu; each item's own action is wired in init()
  $('menu').addEventListener('click', (e) => {
    const lang = e.target.closest('[data-lang]');
    if (lang) { setLang(lang.dataset.lang); track('lang', { lang: lang.dataset.lang }); setMenu(true); return; }
    if (e.target.closest('.mitem')) setMenu(false);
  });
  $('cvBtn').addEventListener('click', openCiclovia);
  $('cvChip').addEventListener('click', openCiclovia);
  $('savedBtn').addEventListener('click', () => show('home'));
  $('optsBtn').addEventListener('click', () => show('layers'));
  cvChip();
  setInterval(cvChip, 10 * 60e3);
}

// ---------------------------------------------------------------- install as an app (PWA)
// Android/desktop Chrome: a real install prompt. iPhone: instructions (Safari has no prompt).
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installBox() {
  if (standalone()) return '';
  if (installEvt) return `<div class="installbox"><strong>${L('Instala Bogotá Bici')}</strong><span>${L('Ábrela desde la pantalla de inicio, a pantalla completa y con tus rutas aunque no haya señal.')}</span><button class="btn primary" data-act="install">${L('Instalar app')}</button></div>`;
  if (isIOS()) return `<div class="installbox"><strong>${L('Instala Bogotá Bici')}</strong><span>${L('En Safari, toca Compartir y luego “Agregar a pantalla de inicio”.')}</span></div>`;
  return '';
}
async function install() {
  if (!installEvt) return;
  installEvt.prompt();
  try { const c = await installEvt.userChoice; track('install', { outcome: c.outcome }); } catch { /* ignore */ }
  installEvt = null;
  if (S.view === 'layers') rerender();
}

// ---------------------------------------------------------------- map
const RASTER = {
  version: 8,
  sources: { osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' } },
  layers: [{ id: 'osm', type: 'raster', source: 'osm' }],
};
async function pickStyle() {
  const url = 'https://tiles.openfreemap.org/styles/positron';
  try { const r = await fetchT(url, {}, 5000); if (r.ok) return url; } catch { /* fall back */ }
  return RASTER;
}

function setLang(l) {
  LANG = l;
  LS.set('bb_lang', l);
  applyStatic();
  if (S.view) rerender();
  if (S.via && $('via').value) $('via').value = S.via.label;
  if (N.on) renderNav();
}

async function init() {
  applyStatic();
  // on Sundays and holidays (until 2 p.m.) routes are planned with the Ciclovía by default; shared links can ask for it
  S.cvPlan = QS.get('cv') === '1' || (QS.get('cv') !== '0' && cvStatus().today);
  S.layers.cv = S.cvPlan;
  if (S.cvPlan) loadCiclovia().catch(() => {});
  wireMenu();
  map = new maplibregl.Map({ container: 'map', style: await pickStyle(), center: BOGOTA, zoom: 12, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false });
  map.touchZoomRotate.disableRotation();
  if (!matchMedia('(pointer: coarse)').matches) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  geoCtl = new maplibregl.GeolocateControl({ trackUserLocation: false, positionOptions: { enableHighAccuracy: true }, fitBoundsOptions: { maxZoom: 16 } });
  map.addControl(geoCtl, 'top-right');

  map.on('load', () => {
    map.addSource('idu', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, attribution: 'Ciclorrutas: IDU / IDECA (CC BY 4.0)' });
    map.addLayer({ id: 'idu-line', type: 'line', source: 'idu', paint: { 'line-color': '#7C3AED', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.2, 15, 2.2], 'line-opacity': 0.75 } });
    map.addLayer({ id: 'idu-fill', type: 'fill', source: 'idu', minzoom: 15, paint: { 'fill-color': '#7C3AED', 'fill-opacity': 0.35 } });
    // Ciclovía (Sundays and holidays): under the routes, shown when planning for it or from the menu / layers
    map.addSource('cv', { type: 'geojson', data: CV.data || { type: 'FeatureCollection', features: [] }, attribution: 'Ciclovía: © OpenStreetMap, IDRD' });
    const cvVis = S.layers.cv ? 'visible' : 'none';
    map.addLayer({ id: 'cv-casing', type: 'line', source: 'cv', layout: { visibility: cvVis, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 16, 11], 'line-opacity': 0.9 } });
    map.addLayer({ id: 'cv-line', type: 'line', source: 'cv', layout: { visibility: cvVis, 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': TYPES.cv.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 7], 'line-opacity': 0.85 } });
    map.on('click', 'cv-line', (e) => {
      // in the Ciclovía view a tap selects the corridor; elsewhere taps keep picking origin and destination
      if (S.view !== 'ciclovia' || N.on) return;
      const id = e.features[0]?.properties?.id, i = CV.data?.features.findIndex((f) => f.properties.id === id);
      if (i >= 0) { cvSelect(i); e.preventDefault(); }
    });
    for (const id of ['route-alt', 'hl', 'route']) map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'route-alt', type: 'line', source: 'route-alt', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8A948F', 'line-width': 5, 'line-opacity': 0.75 } });
    map.addLayer({ id: 'route-alt-hit', type: 'line', source: 'route-alt', paint: { 'line-color': '#000', 'line-width': 24, 'line-opacity': 0 } });
    map.addLayer({ id: 'hl', type: 'line', source: 'hl', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#17201C', 'line-width': 18, 'line-opacity': 0.55 } });
    map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 10 } });
    map.addLayer({ id: 'route', type: 'line', source: 'route', filter: ['!=', ['get', 't'], 'ca'], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 6 } });
    map.addLayer({ id: 'route-ca', type: 'line', source: 'route', filter: ['==', ['get', 't'], 'ca'], layout: { 'line-join': 'round' }, paint: { 'line-color': TYPES.ca.color, 'line-width': 5, 'line-dasharray': [1.6, 1.1] } });
    map.on('click', 'idu-fill', (e) => {
      if (S.view === 'report' || N.on) return;
      new maplibregl.Popup({ offset: 8 }).setLngLat(e.lngLat).setHTML(`<strong>${L('Ciclorruta oficial (IDU)')}</strong><br>${esc(L('Superficie: {s}', { s: L(e.features[0].properties.s) }))}`).addTo(map);
      e.preventDefault();
    });
    // tap a grey alternative to switch to it
    map.on('click', 'route-alt-hit', (e) => {
      if (S.view === 'report' || N.on) return;
      const k = e.features[0]?.properties?.mode;
      if (k && S.routes[k]) { S.mode = k; S.sel = null; show('route'); drawRoutes(true); e.preventDefault(); }
    });
    drawReports(); loadIdu();
    // ?a=lat,lng&b=lat,lng opens a route directly (shared links and testing)
    const parse = (v) => { const [lat, lng] = (v || '').split(',').map(Number); return isFinite(lat) && isFinite(lng) && v ? { lat, lng } : null; };
    const a = parse(QS.get('a')), b = parse(QS.get('b'));
    const vpts = (QS.get('v') || '').split(';').map(parse).filter(Boolean).map((p) => [p.lng, p.lat]);
    const via = vpts.length ? { label: QS.get('vn') || L('Punto de paso'), street: QS.get('vs') === '1', pts: vpts } : null;
    if (a && b) openRoute({ ...a, label: QS.get('an') || L('Origen') }, { ...b, label: QS.get('bn') || L('Destino') }, via);
    else if (S.saved.length) show('home');
    // If the rider already allowed location for this page, start from where they are (like other map apps);
    // we never trigger the permission prompt on our own, only from the "my location" buttons.
    if (!(a && b) && !SIM) navigator.permissions?.query({ name: 'geolocation' }).then((st) => { if (st.state === 'granted' && !S.A) useMyLocation('A', true); }).catch(() => {});
  });
  map.on('click', (e) => {
    if (e.defaultPrevented || S.view === 'report' || N.on) return;
    hideSuggest();
    if (!S.A) setPoint('A', e.lngLat);
    else if (!S.B) setPoint('B', e.lngLat);
    else if (S.viaPending) setViaPoint(e.lngLat);
    else if (!$('sheet').hidden && S.snap !== 'peek' && !wide()) setSnap('peek');
  });
  // long-press (or right click) on the map adds a point the route must pass through
  map.on('contextmenu', (e) => {
    if (N.on || S.view === 'report' || !S.A || !S.B) return;
    setViaPoint(e.lngLat);
    toast(L('La ruta pasará por ese punto. Arrástralo para ajustarlo.'));
  });
  map.on('movestart', (e) => {
    if (!e.originalEvent) return;
    S.fit = null;
    if (N.on && N.follow) { N.follow = false; $('navRecenter').hidden = false; }
  });
  map.on('moveend', () => {
    loadIdu();
  });
  map.on('move', () => { if (S.view === 'report') placePin(); });

  wireSearch(); wireSheet(); wireSheetDrag(); wireNav();
  $('viaClear').addEventListener('click', () => clearVia());
  $('swap').addEventListener('click', () => {
    const a = S.A, b = S.B;
    S.A = b; S.B = a;
    if (S.via) { S.via = { ...S.via, pts: [...S.via.pts].reverse() }; drawVia(); }
    for (const w of ['A', 'B']) { if (markers[w]) markers[w].remove(); markers[w] = null; if (S[w]) makeMarker(w, S[w]); }
    $('from').value = S.A?.label || ''; $('to').value = S.B?.label || '';
    if (S.A && S.B) computeRoutes();
  });
  $('gps').addEventListener('click', () => useMyLocation('A'));
  $('locateBtn').addEventListener('click', async () => { S.fit = null; if (await ensureLocation('map')) geoCtl.trigger(); });
  $('layersBtn').addEventListener('click', () => show(S.view === 'layers' ? (cur() ? 'route' : null) : 'layers'));
  $('reportFab').addEventListener('click', startReport);
  syncReports();
  track('app_open', { lang: LANG, standalone: standalone(), saved: S.saved.length, shared_link: !!QS.get('a'), w: innerWidth >= 900 ? 'wide' : 'phone' });
  flushEvents();
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (S.view === 'layers') rerender(); });
  addEventListener('appinstalled', () => { track('install', { outcome: 'installed' }); installEvt = null; });
  addEventListener('offline', () => toast(L('Sin conexión. Tus rutas guardadas, los reportes descargados y el mapa ya visto siguen disponibles.'), 5000));
  // keep street names and pending stats when the app is closed or sent to the background
  const keep = () => { LS.set('bb_names', [...S.names].slice(-600)); flushEvents(); };
  addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keep(); });
  setInterval(() => { if (document.visibilityState === 'visible') syncReports(); }, 3 * 60e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - (S.reportsSynced || 0) > 60e3) syncReports(); });
  addEventListener('online', () => syncReports());
  $('svcBtn').addEventListener('click', () => openServices());
}

// sw.js: keeps the app, MapLibre and map tiles already seen, so it opens and shows the map without signal
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !SIM) navigator.serviceWorker.register('sw.js').catch(() => { /* not allowed: the app still works online */ });
if (window.maplibregl) init();
else document.body.insertAdjacentHTML('beforeend', `<p style="position:fixed;top:40%;left:16px;right:16px;text-align:center">${L('No se pudo cargar el mapa. Revisa tu conexión.')}</p>`);
