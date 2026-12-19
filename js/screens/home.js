// Hem och sök. Inga sidoeffekter vid import (UI-33).
import { geocode } from '../api.js';
import { searchMeta, searchErrorText } from '../format.js';
import { showTryCard } from '../home.js';
import { startPosition, locationGranted } from '../sensors.js';
import { VEHICLE_NAMES } from '../profiles.js';
import { emptyState, listRow, longPress, choiceGroup } from '../ui/components.js';
import { ICONS, favTitle, favIcon, isFavorite, addFavorite, removePlace, restoreAt, renameFavorite, distanceText } from '../favorites.js';
import { tripsForHome, tripMeta, tripWhen, showAllTripsRow } from '../summary.js';

let ctx = null;
let lastFocus = null;
let searchCtrl = null, searchTimer = null, searchSeq = 0, noAutocomplete = false;

export function enter() {
  // UI-44: favoriterna ritas först utan avstånd och sedan om när positionen är känd
  locationGranted().then(ok => {
    if (ok) startPosition().then(p => { lastFocus = p; renderFavorites(); }).catch(() => {});
  });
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
  const { $ } = ctx;
  const ul = $('search-results');
  ul.innerHTML = '';
  if (!res.length) { emptyState(ul, 'Inga träffar i Sverige.'); return; }
  for (const r of res) ul.appendChild(searchRow(r));
}

/** Sökträff med stjärna (UI-44): ett tryck på stjärnan sparar eller tar bort favoriten. */
function searchRow(r) {
  const { store, planRoute } = ctx;
  const fav = isFavorite(store.favorites, r);
  const li = listRow({
    title: r.name, meta: searchMeta(r.kind, r.distance), onClick: () => planRoute(r),
    toggle: {
      pressed: fav, label: fav ? 'Ta bort favorit' : 'Spara som favorit',
      onClick: () => {
        // Läs om: Ångra kan ha lagt tillbaka favoriten sedan raden ritades
        if (isFavorite(store.favorites, r)) remove('fav', r); else star(r);
        const row = searchRow(r);
        li.replaceWith(row);
        row.querySelector('.star').focus();
      },
    },
  });
  li.__place = r;
  return li;
}

function renderFavorites() {
  const { $, store, planRoute } = ctx;
  renderRecents();
  const favs = store.favorites;
  $('fav-title').hidden = !favs.length;
  const ul = $('favorites');
  ul.replaceChildren();
  favs.forEach((f, i) => {
    const { title, sub } = favTitle(f);
    const li = listRow({
      title, meta: sub, icon: favIcon(f), aside: distanceText(f, lastFocus),
      onClick: () => planRoute(f),
      more: { label: `Ändra ${title}`, onClick: () => openSheet('fav', f, i) },
    });
    longPress(li.querySelector('.pick'), () => openSheet('fav', f, i));
    ul.appendChild(li);
  });
  $('try-card').hidden = !showTryCard({ favorites: store.favorites, recents: store.recents, drivenOnce: store.drivenOnce });
}

function renderRecents() {
  const { $, store, planRoute } = ctx;
  const favs = store.favorites;
  const list = store.recents.filter(r => !isFavorite(favs, r));
  $('recent-title').hidden = !list.length;
  const ul = $('recents');
  ul.replaceChildren();
  for (const r of list) {
    const li = listRow({
      title: r.name, aside: distanceText(r, lastFocus), onClick: () => planRoute(r),
      toggle: { pressed: false, label: 'Spara som favorit', onClick: () => { star(r); refocus('fav', r, null); } },
    });
    longPress(li.querySelector('.pick'), () => openSheet('recent', r));
    ul.appendChild(li);
  }
}

/** Sparar p som favorit (dubbletter läggs inte till). */
function star(p) {
  const { store, toast } = ctx;
  store.favorites = addFavorite(store.favorites, p);
  toast('Sparad som favorit.');
  renderFavorites();
}

/** Tar bort p ur Favoriter ('fav') eller Senaste ('recent'); toasten Borttagen · Ångra lägger tillbaka den. */
function remove(kind, p) {
  const { store, toast } = ctx;
  const key = kind === 'fav' ? 'favorites' : 'recents';
  const { list, removed, index } = removePlace(store[key], p);
  if (!removed) return;
  store[key] = list;
  renderFavorites();
  toast('Borttagen', false, 6000, {
    label: 'Ångra',
    onClick: () => { store[key] = restoreAt(store[key], removed, index); renderFavorites(); redrawSearchStars(); },
  });
}

/** Sökträffarna ritas om efter Ångra, så att stjärnan visar om målet är favorit igen. */
function redrawSearchStars() {
  for (const li of ctx.$('search-results').children) if (li.__place) li.replaceWith(searchRow(li.__place));
}

/** Ändra-dialogen (UI-44). kind 'fav': namn, ikon, Spara och Ta bort. kind 'recent': Spara som favorit och Ta bort från Senaste. */
function openSheet(kind, p, i = -1) {
  const { $, store } = ctx;
  const dlg = $('place-sheet');
  if (dlg.open) return;
  const isFav = kind === 'fav';
  const opener = document.activeElement;
  $('ps-title').textContent = isFav ? 'Ändra favorit' : 'Senaste';
  $('ps-addr').textContent = p.name;
  $('ps-name-row').hidden = !isFav;
  $('ps-icon').hidden = !isFav;
  $('ps-save').hidden = !isFav;
  $('ps-fav').hidden = isFav;
  $('ps-del').textContent = isFav ? 'Ta bort' : 'Ta bort från Senaste';
  let icon = isFav ? (p.icon || null) : null;
  if (isFav) {
    $('ps-name').value = p.label || '';
    $('ps-name').placeholder = favTitle({ ...p, label: '' }).title;
    choiceGroup($('ps-icon'), [['home', ICONS.home], ['work', ICONS.work], ['', 'Annan']], icon || '', v => {
      icon = v || null;
      if (icon && !$('ps-name').value.trim()) $('ps-name').value = ICONS[icon];
    }, { className: '' });
  }
  dlg.returnValue = '';
  dlg.addEventListener('close', () => {
    const v = dlg.returnValue;
    if (v === 'save' && isFav) {
      const idx = store.favorites[i]?.name === p.name ? i : store.favorites.findIndex(f => f.name === p.name);
      if (idx >= 0) { store.favorites = renameFavorite(store.favorites, idx, { label: $('ps-name').value, icon }); renderFavorites(); }
    } else if (v === 'del') remove(kind, p);
    else if (v === 'fav') star(p);
    refocus(kind, p, opener);
  }, { once: true });
  dlg.showModal();
}

/** Fokus tillbaka på raden (eller rubriken om raden är borta) när dialogen stängs. */
function refocus(kind, p, opener) {
  const { $ } = ctx;
  if (opener?.isConnected) { opener.focus(); return; }
  const ul = $(kind === 'fav' ? 'favorites' : 'recents');
  const title = kind === 'fav' ? favTitle(p).title : p.name;
  const btn = [...ul.querySelectorAll('.pick')].find(b => b.firstChild?.textContent === title)
    || $('favorites').querySelector('.pick') || $('search-input');
  btn?.focus();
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

/** ctx: { $, esc, store, show, toast, planRoute, renderInstall, profile, vehicleArt, logStore, openTrip } från app.js. Binder skärmens lyssnare. */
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
