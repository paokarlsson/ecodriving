// Det anonyma ID:t som körloggar skickas under (upload.js). Ett slumpat ID,
// t.ex. "K7F3-92QX", utan koppling till person eller telefon. Det kan bytas
// under Inställningar → Integritet, så att ny data inte går att koppla till
// den gamla.

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // utan 0/O och 1/I

/** Slumpat ID, t.ex. "K7F3-92QX". */
export function newAnonId(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 8; i++) s += ID_CHARS[Math.floor(rand() * ID_CHARS.length)];
  return s.slice(0, 4) + '-' + s.slice(4);
}

/** ID:t ur det sparade ({anonId}), eller null. */
export function readAnonId(saved) {
  return saved && typeof saved.anonId === 'string' && saved.anonId ? saved.anonId : null;
}
