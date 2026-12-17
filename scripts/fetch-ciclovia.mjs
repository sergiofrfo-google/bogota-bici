// Builds data/ciclovia.geojson: the Sunday/holiday Ciclovía network as it runs now, one feature per corridor.
// Sources, newest first:
//  1. OpenStreetMap: the "Ciclovías de Bogotá" network relation (13430937, operator IDRD) and its 16 route relations,
//     kept up to date by local mappers (https://wiki.openstreetmap.org/wiki/ES:Colombia/Proyecto/Ciclovías/Bogotá).
//  2. data/ciclovia-changes.json: changes announced by the city that OSM doesn't have yet (new stretches, detours).
//  3. The IDRD open-data layer (IDECA map server, last updated 2019) only fills gaps OSM doesn't cover.
// Corridor names and official km come from IDRD's 2025 map (idrd.gov.co, "Mapa rutas Ciclovía por corredores") plus
// the April 2026 extension (Av. Boyacá to Calle 183), 141.46 km in total.
// Run: node scripts/fetch-ciclovia.mjs   (in a proxied workspace: NODE_USE_ENV_PROXY=1). A GitHub Action runs it monthly.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const UA = { 'user-agent': 'bogota-bici ciclovia snapshot (github.com/sergiofrfo-google/bogota-bici)' };
const OSM = 'https://api.openstreetmap.org/api/0.6';
const NETWORK = 13430937;
const IDRD = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/recreaciondeporte/recreacion/MapServer/1/query?where=1%3D1&outFields=ID_TRAMO&outSR=4326&geometryPrecision=5&f=geojson';
const IDRD_REF = { TRM01: 'N1', TRM02: 'N2', TRM03: 'N3', TRM04: 'N4', TRM05: 'N5', TRM06: 'C1', TRM07: 'C2', TRM08: 'C3', TRM09: 'C4', TRM10: 'C5', TRM11: 'C6', TRM12: 'S1', TRM13: 'S2', TRM14: 'S3' };
const H = '7:00 a. m. a 2:00 p. m.', H26 = '6:30 a. m. a 2:00 p. m.';
const CORRIDORS = {
  N1: { name: 'Norte 1: Boyacá Norte', km: 13.44, hours: H, where: 'Av. Boyacá de la calle 66A a la calle 183, y calle 183 hasta la carrera 54D' },
  N2: { name: 'Norte 2: Av. Pepe Sierra y Av. Córdoba', km: 9.57, hours: H, where: 'Calle 116, Av. Córdoba y carrera 9 entre calles 116 y 134' },
  N3: { name: 'Norte 3: Séptima Norte y Carrera 15', km: 10.07, hours: H, where: 'Carrera 7 de la calle 72 a la 92, calle 92 y carrera 15 (desde junio de 2026 por las obras de la Séptima)' },
  N4: { name: 'Norte 4: Carrera 9, Calle 147 y Calle 170', km: 11.15, hours: H, where: 'Carrera 9 de la calle 116 a la 170, calle 147 y calle 170' },
  N5: { name: 'Norte 5: Calle 72 y Carrera 60', km: 7.06, hours: H, where: 'Calle 72 de la carrera 7 a la 58 y carrera 60 de la calle 72 a la 26' },
  C1: { name: 'Centro 1: Boyacá Sur', km: 10.74, hours: H, where: 'Av. Boyacá de la calle 66 a la calle 44 sur' },
  C2: { name: 'Centro 2: Carrera 50', km: 9.73, hours: H, where: 'Carrera 50 de la calle 26 a la Autopista Sur y calle 44 sur' },
  C3: { name: 'Centro 3: Séptima Sur', km: 10.77, hours: H, where: 'Carrera 7 y carrera 6 de la calle 72 a la Av. Primero de Mayo' },
  C4: { name: 'Centro 4: Calle 26 Oriental', km: 7.61, hours: H26, where: 'Calle 26 de la carrera 7 a la 60' },
  C5: { name: 'Centro 5: Calle 26 Occidental', km: 10.38, hours: H26, where: 'Calle 26 de la carrera 60 a la 96' },
  C6: { name: 'Centro 6: Park Way y Parque Nacional', km: 4.46, hours: H, where: 'Park Way (carrera 24), calle 37, diagonales 40 y 42 y Parque Nacional' },
  S1: { name: 'Sur 1: Bosa y conexión Soacha', km: 8.64, hours: H, where: 'Calle 39 sur con Av. Boyacá hasta la conexión con Soacha' },
  S2: { name: 'Sur 2: Yomasa', km: 9.49, hours: H, where: 'Av. Boyacá de la calle 44 sur a Yomasa (carrera 3)' },
  S3: { name: 'Sur 3: Calle 17 Sur y Calle 39 Sur', km: 7.8, hours: H, where: 'Calle 17 sur de la carrera 7 a la 50 y calle 39 sur de la carrera 50 a la Av. Boyacá' },
  S4: { name: 'Sur 4: Carrera 24 y Calle 44 Sur', km: 3.25, hours: H, where: 'Av. carrera 24 desde la Av. Boyacá (parque El Tunal) y calle 44 sur hasta la Autopista Sur' },
  S5: { name: 'Sur 5: Ciclorruta Porvenir y Av. Guayacanes', km: 7.3, hours: H, where: 'Del parque El Porvenir (carrera 100 con calle 54 sur) a la Av. Guayacanes con Av. Boyacá' },
};

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function getJson(url) {
  for (let i = 0; i < 5; i++) {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(90000) });
    if (r.ok) return r.json();
    console.log(url, r.status);
    await sleep(5000 * (i + 1)); // 429: the OSM API asks for patience
  }
  throw new Error('failed: ' + url);
}
const R = 6371000, rad = Math.PI / 180;
const dist = (a, b) => { const h = Math.sin((b[1] - a[1]) * rad / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin((b[0] - a[0]) * rad / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const round = (c) => c.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)]);
// Douglas-Peucker, ~4 m: keeps the shape, drops most of OSM's closely spaced points (smaller file, faster route search)
function simplify(c, tol = 4) {
  if (c.length < 3) return c;
  const keep = new Uint8Array(c.length); keep[0] = keep[c.length - 1] = 1;
  const stack = [[0, c.length - 1]];
  while (stack.length) {
    const [i0, i1] = stack.pop();
    let best = 0, bi = -1;
    const a = c[i0], b = c[i1], kx = 111320 * Math.cos(a[1] * rad), ky = 110540;
    const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, l2 = dx * dx + dy * dy;
    for (let i = i0 + 1; i < i1; i++) {
      const px = (c[i][0] - a[0]) * kx, py = (c[i][1] - a[1]) * ky;
      const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const d = Math.hypot(px - t * dx, py - t * dy);
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([i0, bi], [bi, i1]); }
  }
  return c.filter((_, i) => keep[i]);
}
// OSM splits a street into many short ways: join ways of a corridor that continue one another end to start
function chain(ws) {
  const lines = ws.map((w) => w.c.slice());
  const key = (p) => p[0].toFixed(6) + ',' + p[1].toFixed(6);
  let merged = true;
  while (merged) {
    merged = false;
    const ends = new Map();
    lines.forEach((l, i) => { if (!l) return; const k = key(l[0]); if (!ends.has(k)) ends.set(k, i); });
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; if (!l) continue;
      const j = ends.get(key(l[l.length - 1]));
      if (j != null && j !== i && lines[j]) { lines[i] = l.concat(lines[j].slice(1)); lines[j] = null; merged = true; }
    }
  }
  return lines.filter(Boolean);
}

// 1. OpenStreetMap
const net = (await getJson(`${OSM}/relation/${NETWORK}.json`)).elements[0];
const byRef = {};
let osmLast = '';
for (const m of net.members.filter((x) => x.type === 'relation')) {
  await sleep(1500);
  const els = (await getJson(`${OSM}/relation/${m.ref}/full.json`)).elements;
  const nodes = new Map(els.filter((e) => e.type === 'node').map((e) => [e.id, [e.lon, e.lat]]));
  const ways = new Map(els.filter((e) => e.type === 'way').map((e) => [e.id, e]));
  const rel = els.find((e) => e.type === 'relation' && e.id === m.ref);
  const ref = rel.tags.ref;
  if (!CORRIDORS[ref]) { console.log('unknown ref', ref, rel.tags.name); continue; }
  for (const mm of rel.members) {
    const w = mm.type === 'way' && ways.get(mm.ref);
    if (!w) continue;
    if (w.timestamp > osmLast) osmLast = w.timestamp;
    (byRef[ref] ||= []).push({ name: w.tags?.name || '', c: w.nodes.map((n) => nodes.get(n)).filter(Boolean) });
  }
  console.log(ref, rel.tags.name, rel.members.length);
}

// 2. announced changes
const near = (p, lines, m) => {
  for (const c of lines) for (let i = 0; i < c.length - 1; i++) {
    const a = c[i], b = c[i + 1], kx = 111320 * Math.cos(p[1] * rad), ky = 110540;
    const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky, dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    if (Math.hypot(ax + t * dx, ay + t * dy) < m) return true;
  }
  return false;
};
const changes = JSON.parse(readFileSync('data/ciclovia-changes.json', 'utf8'));
// a removal is a straight line with a buffer: lines of that corridor inside it are cut out (OSM and IDRD 2019 alike)
const inRemoved = (ref, p) => changes.remove.some((rm) => rm.ref === ref && near(p, [rm.line], rm.m));
const cut = (ref, c) => { const out = []; let run = []; for (const p of c) { if (inRemoved(ref, p)) { if (run.length > 1) out.push(run); run = []; } else run.push(p); } if (run.length > 1) out.push(run); return out; };
for (const ref of Object.keys(byRef)) byRef[ref] = byRef[ref].flatMap((w) => cut(ref, w.c).map((c) => ({ name: w.name, c })));
for (const add of changes.add) (byRef[add.ref] ||= []).push({ name: '', c: add.coords });

// 3. IDRD 2019 pieces that nothing above covers (more than 60 m from every line), in runs of 200 m or more
const all = Object.values(byRef).flat().map((w) => w.c);
const idrd = await getJson(IDRD);
let filled = 0;
for (const f of idrd.features) {
  const ref = IDRD_REF[f.properties.ID_TRAMO];
  if (!ref || !f.geometry) continue;
  const parts = f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [f.geometry.coordinates];
  for (const part of parts) {
    // densify to ~25 m so short gaps are found
    const pts = [part[0]];
    for (let i = 1; i < part.length; i++) { const n = Math.ceil(dist(part[i - 1], part[i]) / 25); for (let k = 1; k <= n; k++) pts.push([part[i - 1][0] + (part[i][0] - part[i - 1][0]) * k / n, part[i - 1][1] + (part[i][1] - part[i - 1][1]) * k / n]); }
    let run = [];
    const flush = () => {
      let d = 0; for (let i = 1; i < run.length; i++) d += dist(run[i - 1], run[i]);
      if (d >= 200) { byRef[ref].push({ name: '', c: run }); filled += d; }
      run = [];
    };
    for (const p of pts) {
      if (!near(p, all, 60) && !inRemoved(ref, p)) run.push(p); else flush();
    }
    flush();
  }
}
console.log('filled from IDRD 2019:', Math.round(filled), 'm');

const features = Object.entries(CORRIDORS).filter(([ref]) => byRef[ref]?.length).map(([ref, c]) => ({
  type: 'Feature',
  properties: { id: ref, name: c.name, where: c.where, hours: c.hours, km: c.km },
  geometry: { type: 'MultiLineString', coordinates: chain(byRef[ref]).map((c) => round(simplify(c))) },
}));
const missing = Object.entries(CORRIDORS).filter(([ref]) => !byRef[ref]?.length).map(([ref, c]) => ({ id: ref, name: c.name, where: c.where, km: c.km }));
if (features.length < 14) throw new Error('Too few corridors: ' + features.length);
mkdirSync('data', { recursive: true });
writeFileSync('data/ciclovia.geojson', JSON.stringify({
  type: 'FeatureCollection',
  source: 'OpenStreetMap (© OpenStreetMap contributors, ODbL) network relation 13430937 + city announcements (data/ciclovia-changes.json) + IDRD open data (2019) for gaps. Names and km: IDRD 2025 map + 2026 extension.',
  osm_last_edit: osmLast.slice(0, 10), total_km: 141.46, missing, features,
}));
console.log('corridors', features.length, 'missing', missing.map((m) => m.id).join(',') || '-', 'osm last edit', osmLast.slice(0, 10));
