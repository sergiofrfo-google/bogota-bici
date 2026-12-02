// v0.6.3 checks: the location permission pop-up (explain, then the browser's own question; step-by-step help when blocked).
// Usage: node dev/v063-test.cjs <maplibre-dist-dir> <out-dir>
// Supabase and the city map server are faked; BRouter and Nominatim answers are recorded and replayed.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const APP = path.join(__dirname, '..');
const ML = process.argv[2];
const OUT = process.argv[3] || '/tmp/v063';
fs.mkdirSync(path.join(OUT, 'cache'), { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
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
  page.on('console', (m) => { if (m.type() === 'error') log.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => log.push('PAGEERROR ' + e.message));
  return { ctx, page };
}


const HOME = { latitude: 4.7180065, longitude: -74.0368149 };
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};
// geolocation blocked for this page. Headless Chromium has no permission question (an un-granted request
// fails with "denied") but reports "prompt" to permissions.query, so the "blocked" state is reported by a stub.
async function block(page) {
  await page.evaluate(() => {
    window.__blocked = true;
    if (window.__stubbed) return;
    window.__stubbed = true;
    const q = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (d) => q(d).then((s) => (d.name === 'geolocation' && s.state === 'prompt' && window.__blocked ? { state: 'denied' } : s));
  });
}
const dlg = (page) => page.evaluate(() => { const d = document.getElementById('locDlg'); return d.hidden ? null : { kind: d.dataset.kind, text: d.innerText }; });
async function openRoute(page) {
  await page.goto(`https://app.test/?a=${A}&b=${B}&nostats=1`);
  await page.waitForSelector('[data-act="nav"]', { timeout: 90000 }).catch(async (e) => {
    await page.screenshot({ path: path.join(OUT, 'fail.png') });
    console.log(await page.evaluate(() => JSON.stringify({ err: S.errorMsg, routes: Object.keys(S.routes || {}), ua: navigator.userAgent, sheet: document.getElementById('sheetBody').innerText.slice(0, 200) })));
    throw e;
  });
  await page.waitForTimeout(600);
}

(async () => {
  process.on('unhandledRejection', (e) => { console.log(results.join('\n')); console.log(log.join('\n')); console.log(e); process.exit(1); });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

  {
  // ---------------------------------------------------------------- 1. never asked: Start shows our pop-up, Allow -> browser question -> navigation
  {
    const { ctx, page } = await newPage(b, { userAgent: UA.android });
    await ctx.route('**/*', router);
    await openRoute(page);
    await page.tap('[data-act="nav"]');
    await page.waitForTimeout(500);
    let d = await dlg(page);
    check('Start without permission opens the "why" pop-up', d?.kind === 'ask', JSON.stringify(d));
    check('navigation did not start yet', !(await page.evaluate(() => N.on)));
    await page.screenshot({ path: path.join(OUT, '01-ask-es.png') });
    // the rider says yes in the browser's question
    await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation(HOME);
    await page.tap('[data-loc="allow"]');
    await page.waitForFunction(() => N.on, null, { timeout: 15000 }).catch(() => {});
    check('Allow -> navigation starts and pop-up closes', (await page.evaluate(() => N.on)) && !(await dlg(page)));
    await ctx.close();
  }
  // ---------------------------------------------------------------- 2. never asked, rider says no in the browser -> help steps
  {
    const { ctx, page } = await newPage(b, { userAgent: UA.android, locale: 'en-US' });
    await ctx.route('**/*', router);
    await openRoute(page);
    await page.tap('[data-act="nav"]');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, '02-ask-en.png') });
    check('English pop-up', /Turn on your location/.test((await dlg(page))?.text || ''));
    await block(page);
    await page.tap('[data-loc="allow"]');
    await page.waitForTimeout(800);
    const d = await dlg(page);
    check('saying no in the browser shows the help steps', d?.kind === 'blocked' && /Permissions/.test(d.text), d?.text.slice(0, 120));
    check('…and does not navigate', !(await page.evaluate(() => N.on)));
    await page.screenshot({ path: path.join(OUT, '03-blocked-android-en.png') });
    await ctx.close();
  }
  // ---------------------------------------------------------------- 3. already blocked: help per phone, Try again
  for (const [name, ua] of Object.entries(UA)) {
    const { ctx, page } = await newPage(b, { userAgent: ua });
    await ctx.route('**/*', router);
    await openRoute(page);
    await block(page);
    await page.tap('[data-act="nav"]');
    await page.waitForTimeout(600);
    let d = await dlg(page);
    const want = name === 'iphone' ? /Configuración del sitio web/ : name === 'iphoneChrome' ? /toca Chrome/ : /Permisos → Ubicación/;
    check(`${name}: blocked -> help pop-up with ${name} steps`, d?.kind === 'blocked' && want.test(d.text), d?.text.slice(0, 160));
    await page.screenshot({ path: path.join(OUT, `04-blocked-${name}.png`) });
    if (name === 'iphone') {
      await page.tap('[data-loc="retry"]');
      await page.waitForTimeout(800);
      d = await dlg(page);
      check('Try again while still blocked -> says so', /Sigue bloqueada/.test(d?.text || ''));
      await page.screenshot({ path: path.join(OUT, '05-still-blocked.png') });
      await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation(HOME);
      await page.tap('[data-loc="retry"]');
      await page.waitForFunction(() => N.on, null, { timeout: 15000 }).catch(() => {});
      check('Try again after allowing -> navigation starts', (await page.evaluate(() => N.on)) && !(await dlg(page)));
    } else {
      await page.tap('[data-loc="no"]');
      await page.waitForTimeout(300);
      check(`${name}: Close dismisses it`, !(await dlg(page)) && !(await page.evaluate(() => N.on)));
    }
    await ctx.close();
  }
  // ---------------------------------------------------------------- 4. "My location" and the map's locate button use the same pop-ups
  {
    const { ctx, page } = await newPage(b, { userAgent: UA.android });
    await ctx.route('**/*', router);
    await page.goto('https://app.test/?nostats=1');
    await page.waitForTimeout(2500);
    await page.tap('#gps');
    await page.waitForTimeout(500);
    check('origin GPS button without permission -> "why" pop-up', (await dlg(page))?.kind === 'ask');
    await page.tap('[data-loc="no"]');
    await block(page);
    await page.tap('#locateBtn');
    await page.waitForTimeout(500);
    check('locate button while blocked -> help pop-up', (await dlg(page))?.kind === 'blocked');
    await page.tap('[data-loc="no"]');
    await ctx.grantPermissions(['geolocation']); await ctx.setGeolocation(HOME);
    await page.tap('#gps');
    await page.waitForFunction(() => S.A, null, { timeout: 20000 }).catch(() => {});
    check('allowed -> no pop-up, origin set', !(await dlg(page)) && (await page.evaluate(() => document.getElementById('from').value)) === 'Mi ubicación');
    await ctx.close();
  }
  }
  // ---------------------------------------------------------------- 4b. permission lost mid-ride: the trip pauses and resumes, it is not logged twice
  {
    const { ctx, page } = await newPage(b, { userAgent: UA.android, permissions: ['geolocation'], geolocation: HOME });
    await ctx.route('**/*', router);
    await openRoute(page);
    await page.tap('[data-act="nav"]');
    await page.waitForFunction(() => N.on, null, { timeout: 15000 }).catch(() => {});
    await page.evaluate(() => { N.progress = 1200; N.idx = 20; window.__rides = 0; const lr = logRide; window.logRide = (...a) => { window.__rides++; return lr(...a); }; });
    await page.evaluate(() => onPosErr({ code: 1 }));
    await page.waitForTimeout(300);
    let st = await page.evaluate(() => ({ on: N.on, watch: N.watch, progress: N.progress, t0: N.t0 }));
    check('permission lost mid-ride: help pop-up, trip paused (not ended)', (await dlg(page))?.kind === 'blocked' && st.on && st.watch == null && st.progress === 1200, JSON.stringify(st));
    await page.tap('[data-loc="retry"]');
    await page.waitForTimeout(800);
    const st2 = await page.evaluate(() => ({ on: N.on, watch: N.watch, t0: N.t0 }));
    check('Try again resumes the same trip with GPS', st2.on && st2.watch != null && st2.t0 === st.t0 && !(await dlg(page)), JSON.stringify(st2));
    await page.evaluate(() => onPosErr({ code: 1 }));
    await page.waitForTimeout(300);
    await page.tap('[data-loc="no"]');
    await page.waitForTimeout(300);
    check('Close ends the trip', !(await page.evaluate(() => N.on)));
    await ctx.close();
  }
  // ---------------------------------------------------------------- 5. already explained once: next time straight to the browser question
  {
    const { ctx, page } = await newPage(b, { userAgent: UA.iphone });
    await ctx.route('**/*', router);
    await page.addInitScript(() => localStorage.setItem('bb_locasked', '1'));
    await openRoute(page);
    // the browser's question gets "allow"; our pop-up must not appear in between
    await page.evaluate(() => { const g = navigator.geolocation; g.getCurrentPosition = (ok) => setTimeout(() => ok({ coords: { latitude: 4.718, longitude: -74.0368, accuracy: 10 } }), 50); g.watchPosition = () => 1; });
    await page.tap('[data-act="nav"]');
    await page.waitForTimeout(600);
    const st = await page.evaluate(() => ({ on: N.on, asked: localStorage.getItem('bb_locasked') }));
    check('second time: no extra pop-up, browser asks directly', !(await dlg(page)) && st.on, JSON.stringify({ ...st, dlg: await dlg(page) }));
    await ctx.close();
  }

  await b.close();
  console.log(results.join('\n'));
  if (log.length) console.log('\n' + log.join('\n'));
  process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
})();
