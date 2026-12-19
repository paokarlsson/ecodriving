// Service worker: appens egna filer cachas så att den startar utan täckning.
// API-anrop (rutt och sökning via utvecklarens server, höjd, Overpass) går alltid mot nätet.
const VERSION = 'bromsfri-v91';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
  'js/app.js', 'js/api.js', 'js/audio.js', 'js/speechq.js', 'js/calibration.js', 'js/drive.js',
  'js/geo.js', 'js/mapbg.js', 'js/mapmarks.js', 'js/mapview.js', 'js/osm.js', 'js/physics.js', 'js/route.js', 'js/sensors.js',
  'js/store.js', 'js/lateral.js', 'js/logbook.js', 'js/coastlearn.js', 'js/rawstore.js', 'js/speedgraph.js', 'js/fuelcurve.js', 'js/fuelcurvegraph.js', 'js/slappvy.js', 'js/drive/parts.js', 'js/drive/edit.js', 'js/screens/customize.js', 'js/drive/preview.js', 'js/drive/render.js', 'js/drive/state.js', 'js/screens/logs.js', 'js/screens/privacy.js', 'js/screens/settings.js', 'js/screens/home.js', 'js/screens/summary.js', 'js/screens/overview.js', 'js/screens/prefs.js', 'js/screens/obd.js', 'js/ui/nav.js', 'js/ui/toastq.js', 'js/ui/components.js', 'js/ui/textscale.js', 'js/drivestate.js', 'js/obd.js', 'js/horizon.js', 'js/fuelmodel.js', 'js/fuelsave.js', 'js/speedcost.js', 'js/elevation.js',
  'js/profiles.js', 'js/anonid.js', 'js/upload.js', 'js/backend.js', 'js/demo.js', 'js/sim.js',
  'js/format.js', 'js/favorites.js', 'js/home.js', 'js/router.js', 'js/summary.js', 'js/settingsummary.js', 'js/wipe.js', 'js/releasecue.js', 'js/demohook.js', 'js/drive/instruction.js', 'js/theme.js', 'js/speechlog.js',
  'fonts/jost-latin.woff2', 'fonts/newsreader-latin.woff2',
];

self.addEventListener('install', e => {
  // Förbi webbläsarens HTTP-cache, annars kan en blandning av gamla och nya filer hamna i cachen
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Nätet först för egna filer (så uppdateringar syns direkt), cache som reserv.
// GitHub Pages låter webbläsaren spara filer i 10 minuter. Utan 'no-cache'
// kan sidan då få ny index.html men gammal app.css eller app.js. Med
// 'no-cache' frågas servern varje gång (oförändrade filer ger bara 304).
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(res => {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))),
  );
});
