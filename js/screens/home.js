// Hem och sök. Inga sidoeffekter vid import (UI-33).
import { geocode } from '../api.js';
import { searchMeta, searchErrorText } from '../format.js';
import { showTryCard } from '../home.js';
import { startPosition, locationGranted } from '../sensors.js';
import { VEHICLE_NAMES } from '../profiles.js';
import { emptyState, listRow } from '../ui/components.js';
import { tripsForHome, tripMeta, tripWhen, showAllTripsRow } from '../summary.js';

let ctx = null;
let lastFocus = null;
let searchCtrl = null, searchTimer = null, searchSeq = 0, noAutocomplete = false;

export function enter() {
  locationGranted().then(ok => { if (ok) startPosition().catch(() => {}); });
  renderHomeVehicle();
  renderFavorites();
  renderTrips();
  ctx.renderInstall();
  renderOnline();
}

/** Raden under sökfältet när telefonen saknar nät. */
function renderOnline() {
  ctx.$('search-offline').hidden = navigator.onLine;
}

/**
 * Sök: medan man skriver (efter 3 tecken och en kort paus) används
 * autocomplete, som klarar början av ord; Sök-knappen gör en vanlig sökning.
 */
async function runSearch(q, partial) {
  const { $, esc } = ctx;
  const seq = ++searchSeq;
  searchCtrl?.abort();
  searchCtrl = new AbortController();
  const ul = $('search-results');
  if (!partial || !ul.children.length) ul.innerHTML = '<li class="list-row"><span class="pick"><span class="spinner"></span>Söker…</span></li>';
  try {
    if (!lastFocus) { try { lastFocus = await startPosition(); } catch { /* sök utan fokus */ } }
    const signal = searchCtrl.signal;
    let res;
    try {
      res = await geocode(q, lastFocus, { partial: partial && !noAutocomplete, signal });
    } catch (e) {
      // Finns inte autocomplete hos tjänsten: sök vanligt även medan man skriver
      if (!(partial && !noAutocomplete && e.code === 'route')) throw e;
      noAutocomplete = true;
      res = await geocode(q, lastFocus, { signal });
    }
    if (seq !== searchSeq) return;   // en nyare sökning har startat
    renderSearchResults(res);
  } catch (err) {
    if (err.name === 'AbortError' || seq !== searchSeq) return;
    ul.innerHTML = `<li class="list-row search-err"><span class="pick">${esc(searchErrorText(err))}</span><button class="btn small" type="button">Försök igen</button></li>`;
    ul.querySelector('button').addEventListener('click', () => runSearch(q, partial));
  }
}

function renderSearchResults(res) {
  const { $, planRoute } = ctx;
  const ul = $('search-results');
  ul.innerHTML = '';
  if (!res.length) { emptyState(ul, 'Inga träffar i Sverige.'); return; }
  for (const r of res) ul.appendChild(listRow({ title: r.name, meta: searchMeta(r.kind, r.distance), onClick: () => planRoute(r) }));
}

function renderFavorites() {
  const { $, store, planRoute } = ctx;
  renderRecents();
  const favs = store.favorites;
  $('fav-title').hidden = !favs.length;
  const ul = $('favorites');
  ul.replaceChildren();
  favs.forEach((f, i) => ul.appendChild(listRow({
    title: f.name,
    onClick: () => planRoute(f),
    onDelete: () => { const l = store.favorites; l.splice(i, 1); store.favorites = l; renderFavorites(); },
    deleteLabel: 'Ta bort favorit',
  })));
  $('try-card').hidden = !showTryCard({ favorites: store.favorites, recents: store.recents, drivenOnce: store.drivenOnce });
}

function renderRecents() {
  const { $, store, planRoute } = ctx;
  const favNames = new Set(store.favorites.map(f => f.name));
  const list = store.recents.filter(r => !favNames.has(r.name));
  $('recent-title').hidden = !list.length;
  const ul = $('recents');
  ul.replaceChildren();
  for (const r of list) ul.appendChild(listRow({ title: r.name, onClick: () => planRoute(r) }));
}

/** UI-36: Mina körningar, de tre senaste körningarna; ett tryck öppnar sammanfattningen. */
function renderTrips() {
  const { $, logStore, openTrip, show } = ctx;
  const all = logStore.list();
  const list = tripsForHome(all);
  $('trips-title').hidden = !list.length;
  const ul = $('trips');
  ul.replaceChildren();
  for (const e of list) ul.appendChild(listRow({ title: e.title, meta: tripMeta(e, tripWhen(e.startedAt)), onClick: () => openTrip(e.id) }));
  if (showAllTripsRow(all, list)) ul.appendChild(listRow({ title: 'Alla körningar', onClick: () => show('logs') }));
}

/** Hem: valt fordon som en liten bild; ett tryck öppnar Inställningar → Fordon. */
function renderHomeVehicle() {
  const { $, esc, profile, vehicleArt } = ctx;
  const p = profile();
  const name = VEHICLE_NAMES[p.vehicle.kind];
  $('home-veh').innerHTML = `${vehicleArt(p.vehicle.kind)}<span>${esc(name)}</span>`;
  $('home-veh').setAttribute('aria-label', `Fordon: ${name}. Tryck för att byta.`);
}

/** ctx: { $, esc, store, show, planRoute, renderInstall, profile, vehicleArt, logStore, openTrip } från app.js. Binder skärmens lyssnare. */
export function init(c) {
  ctx = c;
  const { $, show } = c;
  window.addEventListener('offline', renderOnline);
  window.addEventListener('online', () => {
    renderOnline();
    // Misslyckades senaste sökningen: sök igen nu när nätet är tillbaka
    const q = $('search-input').value.trim();
    if (q.length >= 3 && $('search-results').querySelector('.search-err')) runSearch(q, true);
  });

  $('open-settings').addEventListener('click', () => show('settings'));

  $('search-form').addEventListener('submit', e => {
    e.preventDefault();
    clearTimeout(searchTimer);
    const q = $('search-input').value.trim();
    if (q) runSearch(q, false);
  });

  $('search-input').addEventListener('input', () => {
    clearTimeout(searchTimer);
    $('search-clear').hidden = !$('search-input').value;
    const q = $('search-input').value.trim();
    if (q.length < 3) {
      searchSeq++; searchCtrl?.abort();
      if (!q) $('search-results').innerHTML = '';
      return;
    }
    searchTimer = setTimeout(() => runSearch(q, true), 350);
  });

  $('search-clear').addEventListener('click', () => {
    const input = $('search-input');
    input.value = '';
    searchSeq++; searchCtrl?.abort();
    clearTimeout(searchTimer);
    $('search-results').innerHTML = '';
    $('search-clear').hidden = true;
    input.focus();
  });

  $('home-veh').addEventListener('click', () => show('settings-vehicle'));
}
