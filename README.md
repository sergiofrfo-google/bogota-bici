# Bogotá Bici

Planeador de rutas en bici para Bogotá, gratis y comunitario.

- Elige origen y destino y compara tres rutas: **más ciclorruta**, **equilibrada** y **más rápida** (más otras alternativas).
- **Navegación paso a paso** con GPS: próximo giro, voz en español, aviso de tramos con carros, recálculo si te sales de la ruta y pantalla siempre encendida.
- Tramos con nombre de calle; toca uno para verlo en el mapa y recórrelos con ‹ ›. También hay lista de indicaciones.
- Guarda tus rutas frecuentes, compártelas por enlace y ajusta tu ritmo (tranquilo, normal, rápido).
- Cada tramo se marca como ciclorruta exclusiva, compartida con peatones, carril pintado o con carros.
- Reporta huecos, cierres, conexiones faltantes, cruces peligrosos y zonas de robo, y confirma si "sigue ahí" o "ya está arreglado".
- **Pasar por**: escribe una calle (por ejemplo Avenida Boyacá) o mantén presionado el mapa para que la ruta pase por ahí; el punto se puede arrastrar.
- **Talleres y aire**: talleres, montallantas, bombas de aire y estaciones de reparación cerca de ti o a lo largo de tu ruta, con botón para parar ahí.
- **Menú ☰** con Ciclovía, Talleres y aire, Reportar problema, Mis rutas, Capas y opciones e idioma. Reportar también está en la navegación.
- **Ciclovía dominical**: recorridos 2026 (16 corredores, 141 km; OpenStreetMap más los cambios anunciados por la ciudad), estado de hoy o fecha de la próxima (domingos y festivos de Colombia, 7 a. m. a 2 p. m.), lista de corredores y "Ir a la más cercana". Con **Planear mis rutas con la Ciclovía** (activo solo los domingos y festivos hasta las 2 p. m.) aparece la ruta **Por la Ciclovía** y los tramos sobre ella cuentan como sin carros; fuera de horario la app avisa que esos tramos tienen carros.
- Español e inglés (según el idioma del teléfono, se cambia en Capas y opciones).
- Capa: red oficial de ciclorrutas (IDU).
- **Aviso silencioso de reportes al navegar**: una línea pequeña bajo las indicaciones ("Hueco en 180 m"), sin voz; al pasar pregunta "¿sigue ahí?" con Sí / Ya no y desaparece sola si no respondes.
- **¿Este tramo está mal marcado?**: en cada tramo se puede avisar el tipo de vía real. La app también marca los tramos "con carros" donde el mapa oficial de la ciudad (IDU) tiene ciclorruta.
- **App instalable y con poca señal**: se instala desde el navegador, abre sin conexión y muestra las rutas ya buscadas y el mapa ya visto.
- **Estadísticas anónimas de uso** (se pueden desactivar en Capas y opciones).

## How it works

A static site: no build step, no server, no API keys. Open `index.html` through any static host (GitHub Pages).

| Need | Free service |
|---|---|
| Routing, path types, turn hints | [BRouter](https://brouter.de) (`safety`, `trekking` and `fastbike` profiles, OSM way tags, voice hints) |
| Street names for stretches and turns | Nominatim reverse geocoding (1 request per second) |
| Base map | OpenFreeMap, falling back to OpenStreetMap raster tiles |
| Place search | Photon and Nominatim |
| Official ciclorruta network | IDU via IDECA map server (CC BY 4.0) |
| Bike shops and pumps | OpenStreetMap via Overpass, saved weekly to `data/places.json` by `.github/workflows/places.yml` (live Overpass only as a fallback) |

Reports are shared between all riders through a free Supabase project (`bogota-bici`). Riders need no account:
each phone keeps a random id that allows one vote per report and limits posting (10 reports and 60 votes per hour per phone,
300 reports per hour in total). The app can only call three database functions (`list_reports`, `add_report`, `vote_report`);
the tables themselves are closed. `supabase/schema.sql` is the exact setup. A report stays visible for 60 days after it was
posted or last confirmed "still there", and disappears once at least 3 riders say it is fixed and they outnumber "still there".
Without signal, reports and votes wait on the phone and are sent on the next sync. To hide an abusive report, set
`hidden = true` on its row in the Supabase table editor.

### Usage stats, ridden routes and stretch flags

`supabase/analytics.sql` adds three closed tables and four functions: `log_events` (small anonymous events in batches),
`log_ride` (the part of a route actually followed, without anything within 400 m of where the ride started and ended, for "popular routes" later),
`flag_stretch` ("this stretch is labelled wrong") and `usage_stats` (totals only). Each phone sends only its random id;
no names, no start or end points. Riders can turn stats off in Capas y opciones, and test runs (`?sim=1` or `?nostats=1`)
never send them. Usage is shown on a private dashboard that queries the database through the Supabase connector.

### Ciclovía

`data/ciclovia.geojson` is the network as it runs now (16 corridors, 141.46 km), made by `node scripts/fetch-ciclovia.mjs` and refreshed monthly by `.github/workflows/ciclovia.yml`. Lines come from OpenStreetMap's "Ciclovías de Bogotá" network relation (13430937, kept current by local mappers), plus `data/ciclovia-changes.json` for changes the city announced that OSM doesn't have yet (Av. Boyacá to Calle 183 from April 2026, Sur 4 Carrera 24 from July 2025, the June 2026 detour via Calle 92 and Carrera 15 while the Séptima is under works), plus the IDRD 2019 open-data layer only where neither covers a stretch. Names and official km per corridor: IDRD's 2025 map. Sur 5 (Porvenir – Av. Guayacanes) is listed but not drawn yet: add its line to `ciclovia-changes.json` once it is clear in OSM or from IDRD. "Por la Ciclovía" = BRouter (safety) to the best entry point + the Ciclovía line itself (16 km/h) + BRouter from the exit; entry and exit come from a Dijkstra search where Ciclovía metres cost 0.8 and straight-line access metres 1.7. Holidays follow Ley Emiliani (`holidaysCO`). Test: `node dev/v07-test.cjs <maplibre-dist> <out>`.

### Offline and install

`sw.js` caches the app files (network first, so updates arrive at once), MapLibre, and map tiles already seen (up to ~2,500).
The last ~30 routes found are kept with the Cache API, so saved routes open without signal. `manifest.webmanifest` has PNG icons
so Android offers a real install; iPhone users get instructions in Capas y opciones.

### Keeping the database awake

Supabase pauses free projects after about a week with little activity. `.github/workflows/keep-awake.yml` runs every 4 hours:
it writes a tiny heartbeat (`keep_alive()`, see `supabase/keep-alive.sql`) and asks for the report list. One read a day was
not enough (pause warnings in Dec 2026). GitHub turns off scheduled workflows in a repository with no commits for 60 days (it emails first);
re-enable it from the Actions tab.

Open a route directly with `?a=lat,lng&b=lat,lng&an=Name&bn=Name&m=infra|balanced|fast`, plus `&v=lat,lng;lat,lng&vn=Name` for via points.
Add `&sim=1` to replay the route instead of using GPS when testing navigation at a desk.

`dev/shared-reports-test.cjs` checks sharing with two simulated phones and a fake server.
`dev/v06-test.cjs` checks the report pop-up, stretch flags, the city-map check, stats batching, ride trimming and offline start.
`dev/mobile-audit.cjs` runs a phone-sized Playwright check (sheet drag, route fitting, tramos, navigation, reroute, arrival, via street, places, report, English).

Map data © OpenStreetMap contributors.
