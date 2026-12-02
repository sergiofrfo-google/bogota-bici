// Bogotá Bici Android app bridge. Does nothing in a normal browser.
// The Android app (android-app/, built with Capacitor) opens this same website. Inside the app this file
// swaps a few browser features for native ones, so app.js keeps using the standard web APIs:
// - navigation GPS (watchPosition) keeps running with the screen locked (foreground service + notification)
// - location permission uses the Android system pop-up, and a denied permission offers "Open settings"
// - spoken directions use Android text-to-speech (the in-app browser has no speechSynthesis)
// - share uses the Android share sheet; the screen stays on while navigating
// - the phone's back button never closes the app in the middle of a ride
(() => {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return;
  const plugin = (n) => (C.registerPlugin ? C.registerPlugin(n) : C.Plugins[n]);
  const BG = plugin('BackgroundGeolocation'), Geo = plugin('Geolocation'), TTS = plugin('TextToSpeech');
  const Share = plugin('Share'), Awake = plugin('KeepAwake'), App = plugin('App'), Notif = plugin('LocalNotifications');
  const en = () => (typeof LANG !== 'undefined' ? LANG : (navigator.language || '')).startsWith('en');
  window.BB_NATIVE = true;
  document.documentElement.classList.add('native-app');
  // the app is already "installed": hide the add-to-home-screen hints
  try { Object.defineProperty(navigator, 'standalone', { get: () => true, configurable: true }); } catch { /* ignore */ }

  // ---- location ----
  const err = (code, message) => ({ code, message, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
  const toPos = (c, t) => ({
    coords: { latitude: c.latitude, longitude: c.longitude, accuracy: c.accuracy, altitude: c.altitude ?? null, altitudeAccuracy: c.altitudeAccuracy ?? null, heading: c.heading ?? c.bearing ?? null, speed: c.speed ?? null },
    timestamp: t || Date.now(),
  });
  const permState = async () => {
    try { const s = (await Geo.checkPermissions()).location; return s === 'granted' || s === 'denied' ? s : 'prompt'; } catch { return 'prompt'; }
  };
  async function ensurePermission() {
    let s = await permState();
    if (s === 'prompt') { try { s = (await Geo.requestPermissions({ permissions: ['location'] })).location; } catch { s = 'denied'; } }
    if (s !== 'granted') { deniedBanner(); return false; }
    return true;
  }
  window.BB_openSettings = () => BG.openSettings().catch(() => {});
  function deniedBanner() {
    // app.js has its own location pop-up (with an "Abrir ajustes" button in the app): no banner on top of it
    if (document.getElementById('bbPerm') || document.getElementById('locDlg')) return;
    const d = document.createElement('div');
    d.id = 'bbPerm';
    d.setAttribute('role', 'alert');
    d.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:9999;background:#14211f;color:#fff;border-radius:14px;padding:14px 16px;font:15px/1.35 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3);display:flex;gap:12px;align-items:center';
    d.innerHTML = `<span style="flex:1">${en() ? 'Bogotá Bici needs your location to start from where you are and to navigate.' : 'Bogotá Bici necesita tu ubicación para salir desde donde estás y para navegar.'}</span>`
      + `<button type="button" data-a="open" style="background:#0F766E;color:#fff;border:0;border-radius:10px;padding:10px 12px;font:600 14px system-ui,sans-serif">${en() ? 'Open settings' : 'Abrir ajustes'}</button>`
      + `<button type="button" data-a="close" aria-label="${en() ? 'Close' : 'Cerrar'}" style="background:none;color:#fff;border:0;font-size:22px;padding:4px 6px">×</button>`;
    d.addEventListener('click', (e) => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'open') BG.openSettings().catch(() => {});
      if (a) d.remove();
    });
    document.body.appendChild(d);
  }
  document.addEventListener('visibilitychange', async () => {
    // back from the settings screen with the permission granted: drop the banner
    if (document.visibilityState === 'visible' && document.getElementById('bbPerm') && (await permState()) === 'granted') document.getElementById('bbPerm')?.remove();
  });

  const watches = new Map();
  let nextId = 1;
  const geo = {
    getCurrentPosition(ok, fail, o = {}) {
      (async () => {
        if (!(await ensurePermission())) { fail?.(err(1, 'denied')); return; }
        try {
          const p = await Geo.getCurrentPosition({ enableHighAccuracy: !!o.enableHighAccuracy, timeout: o.timeout ?? 15000, maximumAge: o.maximumAge ?? 0 });
          ok(toPos(p.coords, p.timestamp));
        } catch (e) {
          fail?.(/time/i.test(String(e?.message || e)) ? err(3, 'timeout') : err(2, String(e?.message || 'unavailable')));
        }
      })();
    },
    // Navigation: a background watcher keeps sending positions with the screen locked or the app in the
    // background. Android shows a "using your location" notification while it runs.
    watchPosition(ok, fail) {
      const id = nextId++;
      const w = { bg: null, removed: false };
      watches.set(id, w);
      (async () => {
        if (!(await ensurePermission())) { fail?.(err(1, 'denied')); return; }
        // Android 13+: the "Navegando" notification only shows if notifications are allowed. Ask once; a "no"
        // doesn't stop navigation (the GPS still runs, the notice is just hidden).
        try { if ((await Notif.checkPermissions()).display.startsWith('prompt')) await Notif.requestPermissions(); } catch { /* older Android or no plugin */ }
        try {
          const bg = await BG.addWatcher({
            backgroundTitle: 'Bogotá Bici',
            backgroundMessage: en() ? 'Navigating. Stop the ride in the app to turn this off.' : 'Navegando. Termina el recorrido en la app para apagarlo.',
            requestPermissions: true, stale: false, distanceFilter: 0,
          }, (loc, e) => {
            if (w.removed) return;
            if (e) { if (e.code === 'NOT_AUTHORIZED') { deniedBanner(); fail?.(err(1, 'denied')); } else fail?.(err(2, String(e.message || 'unavailable'))); return; }
            if (loc) ok(toPos(loc, loc.time));
          });
          if (w.removed) BG.removeWatcher({ id: bg }).catch(() => {}); else w.bg = bg;
        } catch (e) { fail?.(err(2, String(e?.message || 'unavailable'))); }
      })();
      return id;
    },
    clearWatch(id) {
      const w = watches.get(id);
      if (!w) return;
      w.removed = true; watches.delete(id);
      if (w.bg != null) BG.removeWatcher({ id: w.bg }).catch(() => {});
    },
  };
  try { Object.defineProperty(navigator, 'geolocation', { get: () => geo, configurable: true }); } catch { /* keep the browser's */ }
  if (navigator.permissions?.query) {
    const q = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = async (d) => (d?.name === 'geolocation' ? { name: 'geolocation', state: await permState(), onchange: null, addEventListener() {}, removeEventListener() {} } : q(d));
  }

  // ---- spoken directions ----
  class Utterance { constructor(text = '') { Object.assign(this, { text, lang: '', voice: null, rate: 1, pitch: 1, volume: 1 }); } }
  const synth = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => [],
    speak(u) {
      const lang = u.lang || (en() ? 'en-US' : 'es-CO');
      const go = (l) => TTS.speak({ text: u.text, lang: l, rate: u.rate || 1, pitch: u.pitch || 1, volume: u.volume ?? 1, category: 'playback', queueStrategy: 0 });
      go(lang).catch(() => go(lang.slice(0, 2)).catch(() => {}));
    },
    cancel() { TTS.stop().catch(() => {}); },
    pause() {}, resume() {},
  };
  try {
    window.SpeechSynthesisUtterance = Utterance;
    Object.defineProperty(window, 'speechSynthesis', { get: () => synth, configurable: true });
  } catch { /* keep the browser's */ }

  // ---- share, screen on ----
  navigator.share = (d) => Share.share({ title: d?.title, text: d?.text, url: d?.url, dialogTitle: d?.title });
  navigator.canShare = () => true;
  const wakeLock = { request: async () => { await Awake.keepAwake(); return { released: false, type: 'screen', release: async () => { await Awake.allowSleep().catch(() => {}); }, addEventListener() {} }; } };
  try { Object.defineProperty(navigator, 'wakeLock', { get: () => wakeLock, configurable: true }); } catch { /* ignore */ }

  // ---- back button ----
  // While navigating it sends the app to the background (the ride keeps going); otherwise it closes an open
  // panel first and only then leaves the app.
  App.addListener('backButton', () => {
    if (document.body.classList.contains('navigating')) { App.minimizeApp(); return; }
    const closer = document.querySelector('#bbPerm [data-a="close"]') || document.querySelector('#sheet:not([hidden]) .head .back, #sheet:not([hidden]) [data-act="backRoute"]');
    if (closer && closer.offsetParent !== null) { closer.click(); return; }
    App.minimizeApp();
  });
})();
