// v0.7 checks: the ☰ menu, the Ciclovía layer and planner, the "Por la Ciclovía" route and Colombian holidays.
// Usage: node dev/v07-test.cjs <maplibre-dist-dir> <out-dir>
// Supabase and the city map server are faked; BRouter and Nominatim answers are recorded and replayed.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const APP = path.join(__dirname, '..');
const ML = process.argv[2];
const OUT = process.argv[3] || '/tmp/v07';
fs.mkdirSync(path.join(OUT, 'cache'), { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.geojson': 'application/json', '.json': 'application/json' };
const W = 412, H = 915;
const results = [], log = [], calls = [];
const check = (name, ok, extra = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
const A = '4.7180065,-74.0368149', B = '4.6636370,-74.1112144';
let fakeReports = [];

async function router(route) {
  const req = route.request(), u = new URL(req.url());
  const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  if (u.host === 'app.test') {
    const f = path.join(APP, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!fs.existsSync(f)) return route.fulfill({ status: 404, body: 'nf' });
    return route.fulfill({ status: 200, body: fs.readFileSync(f), headers: { 'content-type': types[path.extname(f)] || 'application/octet-stream' } });
  }
  if (u.host === 'unpkg.com') return route.fulfill({ status: 200, body: fs.readFileSync(path.join(ML, path.basename(u.pathname))), headers: { 'content-type': types[path.extname(u.pathname)], 'access-control-allow-origin': '*' } });
  if (u.host.endsWith('supabase.co')) {
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' } });
    const fn = u.pathname.split('/').pop(), body = JSON.parse(req.postData() || '{}');
    calls.push({ fn, body });
    if (fn === 'list_reports') return route.fulfill({ status: 200, headers: cors, body: JSON.stringify(fakeReports) });
    return route.fulfill({ status: 200, headers: cors, body: fn === 'log_events' ? String(body.p_events.length) : 'null' });
  }
  if (u.host.startsWith('serviciosgis')) return route.fulfill({ status: 200, headers: cors, body: JSON.stringify({ type: 'FeatureCollection', features: [] }) });
  if (/openstreetmap\.org$|openfreemap\.org$|komoot\.io$|overpass/.test(u.host) && !u.host.startsWith('nominatim')) return route.fulfill({ status: 404, body: '' });
  const ck = path.join(OUT, 'cache', require('crypto').createHash('sha1').update(u.toString()).digest('hex'));
  if (/nominatim|brouter/.test(u.host) && fs.existsSync(ck)) return route.fulfill({ status: 200, body: fs.readFileSync(ck), headers: cors });
  try {
    const r = await fetch(u, { headers: { 'user-agent': 'bogota-bici-test' } });
    const body = Buffer.from(await r.arrayBuffer());
    if (r.status === 200 && /nominatim|brouter/.test(u.host)) fs.writeFileSync(ck, body);
    return route.fulfill({ status: r.status, body, headers: cors });
  } catch (e) { log.push('NETFAIL ' + u.host); return route.abort(); }
}

async function newPage(b, opts = {}) {
  const ctx = await b.newContext({ viewport: { width: W, height: H }, isMobile: true, hasTouch: true, locale: 'es-CO', timezoneId: 'America/Bogota', ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GL Driver/.test(m.text()))) log.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => log.push('PAGEERROR ' + e.message));
  return { ctx, page };
}


const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png') });
const until = async (page, fn, ms = 60000) => { await page.waitForFunction(fn, null, { timeout: ms }); };
const evalIn = (page, fn) => page.evaluate(fn);

(async () => {
  const b = await chromium.launch();
  try {
    // 1. holidays and Ciclovía days (pure functions)
    {
      const { ctx, page } = await newPage(b);
      await ctx.route('**/*', router);
      await page.goto('https://app.test/?nostats=1');
      await until(page, () => window.map && map.loaded());
      const r = await page.evaluate(() => {
        const at = (y, m, d, h, mi = 0) => Date.UTC(y, m - 1, d, h + 5, mi); // Bogotá time
        const st = (t) => { const s = cvStatus(t); return { today: s.today, open: s.open, soon: s.soon, next: ymd(s.next), hol: s.holiday || s.nextHoliday }; };
        return {
          thu: st(at(2026, 12, 17, 10)), sun10: st(at(2026, 12, 20, 10)), sun6: st(at(2026, 12, 20, 6, 30)), sun15: st(at(2026, 12, 20, 15)),
          dec8: st(at(2026, 12, 8, 9)), sat: st(at(2027, 1, 9, 12)),
          h2026: [...holidaysCO(2026)].map(([d, n]) => d + ' ' + n).sort(),
        };
      });
      check('Thursday 17 Dec: next Ciclovía is Sunday 20 Dec', !r.thu.today && r.thu.next === '2026-12-20', JSON.stringify(r.thu));
      check('Sunday 10:00: open', r.sun10.open && r.sun10.today, JSON.stringify(r.sun10));
      check('Sunday 6:30: today, not yet open', r.sun6.today && r.sun6.soon && !r.sun6.open);
      check('Sunday 15:00: over, next is Friday 25 Dec (Navidad)', !r.sun15.today && r.sun15.next === '2026-12-25' && r.sun15.hol === 'Navidad', JSON.stringify(r.sun15));
      check('Tuesday 8 Dec 2026 is a holiday', r.dec8.today && r.dec8.open);
      check('Saturday 9 Jan 2027: next is Sunday 10 Jan, then Reyes is Monday 11 Jan', r.sat.next === '2027-01-10');
      const want = ['2026-01-01', '2026-01-12', '2026-03-23', '2026-04-02', '2026-04-03', '2026-05-01', '2026-05-18', '2026-06-08', '2026-06-15', '2026-06-29', '2026-07-20', '2026-08-07', '2026-08-17', '2026-10-12', '2026-11-02', '2026-11-16', '2026-12-08', '2026-12-25'];
      const got = r.h2026.map((x) => x.slice(0, 10));
      check('2026 Colombian holidays (18, official list)', JSON.stringify(got) === JSON.stringify(want), got.filter((x) => !want.includes(x)).concat(want.filter((x) => !got.includes(x)).map((x) => 'missing ' + x)).join(' '));
      // 2. menu and Ciclovía view (a Thursday: no chip, planner off by default)
      check('no "Ciclovía hoy" chip on a weekday', await page.$eval('#cvChip', (e) => e.hidden));
      await page.click('#menuBtn');
      check('menu opens', await page.isVisible('#menu'));
      await page.waitForTimeout(300);
      await shot(page, '01-menu');
      await page.click('#cvBtn');
      check('menu closes after choosing', await page.isHidden('#menu'));
      await until(page, () => document.querySelectorAll('#sheetBody [data-act="cvSel"]').length > 0, 20000);
      const n = await page.$$eval('#sheetBody [data-act="cvSel"]', (x) => x.length);
      check('Ciclovía view lists the corridors (15 drawn + Sur 5 listed)', n === 15 && (await page.$$eval('#sheetBody .steprow.off', (x) => x.length)) === 1, String(n));
      check('Ciclovía layer is shown', await page.evaluate(() => map.getLayoutProperty('cv-line', 'visibility') === 'visible' && map.getSource('cv')._data.features.length === 15));
      await page.waitForTimeout(1200);
      await shot(page, '02-ciclovia');
      await page.click('#sheetBody [data-act="cvSel"][data-i="0"]');
      await page.waitForTimeout(1200);
      await shot(page, '03-corridor');
      check('corridor selected card', await page.isVisible('#sheetBody .selcard'));
      // menu items
      await page.click('#menuBtn'); await page.click('#svcBtn');
      await until(page, () => S.view === 'services', 5000).catch(() => {});
      check('menu → Talleres y aire', await page.evaluate(() => S.view === 'services'));
      await page.click('#menuBtn'); await page.click('#reportFab');
      check('menu → Reportar problema', await page.evaluate(() => S.view === 'report'));
      await page.click('#menuBtn'); await page.click('#optsBtn');
      check('menu → Capas y opciones', await page.evaluate(() => S.view === 'layers'));
      await page.click('#menuBtn'); await page.click('#menu [data-lang="en"]');
      await page.waitForTimeout(300);
      check('menu language switch', (await page.textContent('#cvBtn b')).trim() === 'Sunday Ciclovía');
      await shot(page, '04-menu-en');
      await ctx.close();
    }
    // 3. the daily route planned with the Ciclovía, on a Sunday at 10 a.m. (chip shown, planner on by itself)
    {
      const { ctx, page } = await newPage(b);
      await ctx.route('**/*', router);
      await page.clock.install({ time: new Date('2026-12-20T10:00:00-05:00') });
      await page.goto(`https://app.test/?a=${A}&b=${B}&nostats=1&sim=1&simspeed=40`);
      await until(page, () => S.view === 'route' && S.routes.infra && S.routes.cv !== undefined && !document.querySelector('#sheetBody [data-mode="cv"]')?.textContent.includes('buscando'), 90000);
      await page.waitForTimeout(1000);
      check('Sunday: "Ciclovía hoy" chip', !(await page.$eval('#cvChip', (e) => e.hidden)));
      check('Sunday: planner on by default, 4 route cards', await page.evaluate(() => S.cvPlan && document.querySelectorAll('#sheetBody .chips button').length === 4));
      const info = await page.evaluate(() => Object.fromEntries(['cv', 'infra', 'balanced', 'fast'].map((k) => { const r = S.routes[k]; return [k, r && { km: +(r.length / 1000).toFixed(1), min: Math.round(r.time / 60), cvKm: +(r.totals.cv / 1000).toFixed(1), noCars: r.noCars, man: r.man.length, times: r.times?.length === r.coords.length }]; })));
      log.push('daily route ' + JSON.stringify(info));
      check('"Por la Ciclovía" route found and uses ≥ 3 km of Ciclovía', info.cv && info.cv.cvKm >= 3, JSON.stringify(info.cv));
      check('route times line up with points', info.cv?.times);
      await page.click('#sheetBody [data-act="mode"][data-mode="cv"]');
      await page.waitForTimeout(1500);
      await shot(page, '05-route-cv');
      await page.evaluate(() => setSnap('half')); await page.waitForTimeout(600);
      await shot(page, '06-route-cv-half');
      await page.click('#sheetBody [data-act="steps"]');
      await page.waitForTimeout(1500);
      await shot(page, '07-tramos-cv');
      await page.click('#sheetBody [data-act="tab"][data-tab="turns"]');
      await page.waitForTimeout(1500);
      await shot(page, '08-turns-cv');
      const turns = await page.$$eval('#sheetBody .steps.turns .top span:first-child', (x) => x.map((e) => e.textContent));
      check('directions say where to join and leave the Ciclovía', turns.some((t) => /Entra a la Ciclovía/.test(t)) && turns.some((t) => /Sal de la Ciclovía/.test(t)), turns.join(' | ').slice(0, 300));
      // navigation replay
      await page.click('#sheetBody [data-act="back"]');
      await page.click('#sheetBody [data-act="nav"]');
      await page.waitForTimeout(4000);
      check('navigation runs on the Ciclovía route', await page.evaluate(() => N.on && N.progress > 0));
      await shot(page, '09-nav-cv');
      await page.evaluate(() => stopNav());
      // toggling the planner off removes the fourth card
      await page.evaluate(() => cvSetPlan(false));
      await until(page, () => S.view === 'route' && S.routes.infra, 60000);
      check('planner off: 3 cards, no Ciclovía stretches', await page.evaluate(() => document.querySelectorAll('#sheetBody .chips button').length === 3 && ['infra', 'balanced', 'fast'].every((k) => !S.routes[k] || S.routes[k].totals.cv === 0)));
      await ctx.close();
    }
    // 4. a weekday route with the planner on: warning that the Ciclovía isn't running
    {
      const { ctx, page } = await newPage(b);
      await ctx.route('**/*', router);
      await page.clock.install({ time: new Date('2026-12-17T10:00:00-05:00') });
      // Parque Nacional → Parque Simón Bolívar (Calle 26 / Carrera 60 Ciclovía in between)
      await page.goto('https://app.test/?a=4.6245,-74.0640&b=4.6580,-74.0937&cv=1&nostats=1');
      await until(page, () => S.view === 'route' && S.routes.infra && S.routes.cv !== undefined && !document.querySelector('#sheetBody [data-mode="cv"]')?.textContent.includes('buscando'), 90000);
      const r = await page.evaluate(() => S.routes.cv && { km: +(S.routes.cv.length / 1000).toFixed(1), cvKm: +(S.routes.cv.totals.cv / 1000).toFixed(1), infra: +(S.routes.infra.length / 1000).toFixed(1) });
      log.push('parque nacional → simón bolívar ' + JSON.stringify(r));
      check('weekday route with cv=1 finds a Ciclovía route', r && r.cvKm > 1, JSON.stringify(r));
      await page.click('#sheetBody [data-act="mode"][data-mode="cv"]').catch(() => {});
      await page.waitForTimeout(1200);
      check('weekday warning shown', await page.isVisible('#sheetBody .cvnote:not(.ok)'));
      await page.evaluate(() => setSnap('half')); await page.waitForTimeout(600);
      await shot(page, '10-weekday-warning');
      await ctx.close();
    }
  } catch (e) { results.push('FAIL exception — ' + e.message); }
  await b.close();
  fs.writeFileSync(path.join(OUT, 'log.txt'), log.join('\n'));
  console.log(results.join('\n'));
  console.log(log.filter((l) => /PAGEERROR|console|daily|parque/.test(l)).join('\n'));
  console.log(`${results.filter((r) => r.startsWith('PASS')).length} pass, ${results.filter((r) => r.startsWith('FAIL')).length} fail`);
})();
