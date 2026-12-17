// Snapshot of the official Sunday/holiday Ciclovía network (IDRD) to data/ciclovia.geojson.
// Source: IDECA map server, layer "Ciclovía" (recreaciondeporte/recreacion/MapServer/1), IDRD, open data.
// The layer was last updated by IDRD in 2019 (~127 km); newer stretches the city opened since then are not in it.
// Run: node scripts/fetch-ciclovia.mjs   (in a proxied workspace: NODE_USE_ENV_PROXY=1)
import { mkdirSync, writeFileSync } from 'node:fs';

const URL = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/recreaciondeporte/recreacion/MapServer/1/query?where=1%3D1&outFields=*&outSR=4326&geometryPrecision=5&f=geojson';
// readable names (the source has upper case and a few broken accents)
const NAMES = {
  TRM01: 'Av. Boyacá norte', TRM02: 'Calle 116 (Pepe Sierra) y Av. Córdoba', TRM03: 'Carrera 7 norte y Carrera 15',
  TRM04: 'Carrera 9, Calle 147 y Calle 170', TRM05: 'Calle 72 y Carrera 60', TRM06: 'Av. Boyacá sur', TRM07: 'Carrera 50',
  TRM08: 'Carrera 7 sur', TRM09: 'Calle 26 oriental', TRM10: 'Calle 26 occidental', TRM11: 'Park Way y Parque Nacional',
  TRM12: 'Bosa y conexión Soacha', TRM13: 'Yomasa', TRM14: 'Calle 17 sur y Calle 39 sur',
};
const fix = (s) => String(s || '').replace(/\s+/g, ' ').trim();

const r = await fetch(URL, { signal: AbortSignal.timeout(60000) });
if (!r.ok) throw new Error('HTTP ' + r.status);
const j = await r.json();
const byId = new Map();
for (const f of j.features || []) {
  const p = f.properties, g = f.geometry;
  if (!g || p.ESTADO_TRAMO !== 'Activo') continue;
  const parts = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates];
  const id = p.ID_TRAMO;
  if (!byId.has(id)) byId.set(id, { id, name: NAMES[id] || fix(p.NOMB_TRAMO), where: fix(p.DIRECCION), hours: fix(p.HORARIO), parts: [] });
  byId.get(id).parts.push(...parts);
}
if (byId.size < 10) throw new Error('Too few stretches: ' + byId.size);
const features = [...byId.values()].sort((a, b) => a.id.localeCompare(b.id)).map(({ parts, ...props }) => ({
  type: 'Feature', properties: props, geometry: { type: 'MultiLineString', coordinates: parts },
}));
mkdirSync('data', { recursive: true });
writeFileSync('data/ciclovia.geojson', JSON.stringify({
  type: 'FeatureCollection',
  source: 'IDRD, Ciclovía (IDECA map server, recreaciondeporte/recreacion/MapServer/1). Last updated by IDRD in 2019.',
  fetched: new Date().toISOString().slice(0, 10), features,
}));
console.log('stretches', features.length);
