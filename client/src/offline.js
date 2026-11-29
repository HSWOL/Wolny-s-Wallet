// Offline support: cached data to open the app without internet, a queue of transactions
// that uploads itself when the connection is back, and a local check for the app lock.
import { api, ApiError } from './api';

const QK = 'ww_queue', BK = 'ww_boot', PK = 'ww_pinv', CK = 'ww_creds';
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const write = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const isNetErr = (e) => !(e instanceof ApiError) && (e?.name === 'TypeError' || /fetch|network|load failed/i.test(e?.message || ''));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const cacheBoot = (d) => write(BK, d);
export const cachedBoot = () => read(BK, null);
export const clearOfflineData = () => { [BK, PK, CK].forEach((k) => write(k, null)); };

export const queue = () => read(QK, []);
export function enqueue(body) {
  const q = queue();
  let item = { ...body, queued_at: new Date().toISOString() };
  if (!write(QK, [...q, item])) { item = { ...item, uploads: [] }; write(QK, [...q, item]); } // too big: drop images
  window.dispatchEvent(new Event('ww-queue'));
}
let flushing = false;
export async function flushQueue() {
  if (flushing || !navigator.onLine) return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0, failed = 0;
  try {
    for (const item of queue()) {
      try {
        const { queued_at, ...body } = item; // eslint-disable-line no-unused-vars
        await api.post('/transactions', body);
        sent++;
        write(QK, queue().filter((x) => x.client_uid !== item.client_uid));
      } catch (e) {
        if (isNetErr(e) || e.status === 423 || e.status === 401) break; // still offline / locked: try later
        failed++; // rejected by the server: keep it so it is not lost, but stop retrying it this round
      }
    }
  } finally { flushing = false; window.dispatchEvent(new Event('ww-queue')); }
  return { sent, failed };
}

// ---- local unlock (only used when there is no internet) ----
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function derive(pin, salt) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256));
}
export async function savePinVerifier(pin) {
  try { const salt = uid(); write(PK, { salt, h: await derive(pin, salt) }); } catch { /* no webcrypto */ }
}
export async function checkPinLocal(pin) {
  const v = read(PK, null);
  if (!v) return false;
  try { return (await derive(pin, v.salt)) === v.h; } catch { return false; }
}
export const hasLocalPin = () => !!read(PK, null);
export const saveCredIds = (ids) => write(CK, ids);
export const credIds = () => read(CK, []);
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export async function biometricLocal() {
  const ids = credIds();
  if (!ids.length || !window.PublicKeyCredential) throw new Error('no_credentials');
  await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rpId: location.hostname, userVerification: 'required', allowCredentials: ids.map((id) => ({ type: 'public-key', id: fromB64url(id) })), timeout: 60000 } });
}
