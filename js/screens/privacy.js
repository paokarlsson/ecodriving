// Skärmen Integritet och körningar. Inga sidoeffekter vid import (UI-33).
import { newAnonId } from '../anonid.js';
import { readShared, listShared, deleteShared } from '../upload.js';

let ctx = null;

export function enter() {
  const { $, store } = ctx;
  $('pv-ask').checked = store.askShare;
  // UI-36: inget skickat -> en rad i stället för ett ensamt ID och delningsknappar
  const none = !readShared(store.shared).ids.length;
  $('pv-none').hidden = !none;
  $('pv-id-card').hidden = none;
  $('pv-shared-btns').hidden = none;
  $('pv-id').textContent = store.anonId || '–';
}

/** ctx: { $, store, toast, downloadLog } från app.js. Binder skärmens lyssnare. */
export function init(c) {
  ctx = c;
  const { $, store, toast, downloadLog } = c;
  $('pv-ask').addEventListener('change', e => { store.askShare = e.target.checked; });
  $('pv-newid').addEventListener('click', () => {
    store.anonId = newAnonId();
    enter();
    toast('Nytt ID. Ny data kan inte kopplas till den gamla.');
  });
  $('pv-export').addEventListener('click', async () => {
    const s = readShared(store.shared);
    const data = {
      anonId: store.anonId,
      askAfterDrive: store.askShare,
      note: 'Körloggar skickas bara när du trycker på Skicka, efter en körning eller under Mina körningar.',
      sentFromThisPhone: s.sent.map(x => ({ ...x, at: new Date(x.at).toISOString() })),
      onServer: null,
    };
    if (s.ids.length) {
      try { data.onServer = await listShared(store.shared); } catch (e) { data.onServer = { error: e.message }; }
    } else data.onServer = [];
    const f = new File([JSON.stringify(data, null, 2)], 'bromsfri-delat.json', { type: 'application/json' });
    downloadLog(null, f);
  });
  $('pv-delete').addEventListener('click', async () => {
    const s = readShared(store.shared);
    if (!s.ids.length) { toast('Inget har skickats, så det finns inget att ta bort.'); return; }
    if (!confirm('Ta bort alla körloggar du har skickat till utvecklaren?')) return;
    try {
      const n = await deleteShared(store.shared);
      store.shared = null;
      toast(n ? `Borttaget: ${n} ${n === 1 ? 'logg' : 'loggar'}.` : 'Det fanns inget kvar på servern.');
    } catch (e) { toast(e.message || 'Det gick inte att ta bort.', true, 6000); }
  });
}
