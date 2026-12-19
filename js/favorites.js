// Favoriter och senaste (UI-44): kort namn, ikon, dubbletter, ta bort/ångra och avstånd.
// Ren logik utan DOM och utan sidoeffekter; listorna muteras aldrig.
import { haversine } from './geo.js';
import { fmtDist } from './format.js';

/** Ikonval i Ändra-dialogen: icon-värde → text. */
export const ICONS = { home: 'Hem', work: 'Jobb' };
const NEAR_M = 50;
const MAX_LABEL = 24;

/** Kort namn: label, annars första delen av adressen före komma. sub = adressen (resten) eller null. */
export function favTitle(f) {
  const label = (f.label || '').trim();
  if (label) return { title: label, sub: f.name };
  const [head, ...rest] = String(f.name ?? '').split(',').map(s => s.trim()).filter(Boolean);
  return { title: head || f.name, sub: rest.length ? rest.join(', ') : null };
}

/** Ikon: f.icon ('home'|'work'), eller härledd av label Hem/Jobb/Jobbet (versaler spelar ingen roll), annars 'star'. */
export function favIcon(f) {
  if (f.icon === 'home' || f.icon === 'work') return f.icon;
  const l = (f.label || '').trim().toLowerCase();
  if (l === 'hem' || l === 'hemma') return 'home';
  if (l === 'jobb' || l === 'jobbet') return 'work';
  return 'star';
}

/** Samma plats: samma namn, eller närmare än 50 m. */
export function samePlace(a, b) {
  if (a.name === b.name) return true;
  if (![a.lat, a.lon, b.lat, b.lon].every(Number.isFinite)) return false;
  return haversine(a.lat, a.lon, b.lat, b.lon) < NEAR_M;
}

export function isFavorite(list, p) { return list.some(f => samePlace(f, p)); }

/** Lägger till en favorit om den inte redan finns. Returnerar en ny lista (muterar inte). */
export function addFavorite(list, p, extra = {}) {
  return isFavorite(list, p) ? list : [...list, { name: p.name, lat: p.lat, lon: p.lon, ...extra }];
}

/** Tar bort plats p. Returnerar { list, removed, index } (removed null om den inte fanns). */
export function removePlace(list, p) {
  const index = list.findIndex(f => samePlace(f, p));
  if (index < 0) return { list, removed: null, index: -1 };
  return { list: [...list.slice(0, index), ...list.slice(index + 1)], removed: list[index], index };
}

/** Ångra: lägger tillbaka item på index (klämt till listans längd) om den inte redan finns. */
export function restoreAt(list, item, index) {
  if (list.some(f => samePlace(f, item))) return list;
  const i = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, i), item, ...list.slice(i)];
}

/** Nytt namn: trimmas och kortas till 24 tecken. Tomt namn tar bort label. icon 'home'|'work'|null. */
export function renameFavorite(list, i, { label, icon }) {
  if (!list[i]) return list;
  const f = { ...list[i] };
  const l = String(label ?? '').trim().slice(0, MAX_LABEL);
  if (l) f.label = l; else delete f.label;
  if (icon === 'home' || icon === 'work') f.icon = icon; else delete f.icon;
  return list.map((x, j) => (j === i ? f : x));
}

/** Avståndet till höger, t.ex. '2,4 km'. null utan position eller under 50 m. */
export function distanceText(p, pos) {
  if (!pos || ![pos.lat, pos.lon, p?.lat, p?.lon].every(Number.isFinite)) return null;
  const d = haversine(pos.lat, pos.lon, p.lat, p.lon);
  return d < NEAR_M ? null : fmtDist(d);
}
