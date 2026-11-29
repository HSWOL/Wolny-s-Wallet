// Market prices for savings: foreign currencies (EGP per unit) and gold/silver (EGP per gram).
// Free sources, refreshed every few hours. Manual prices always win over automatic ones.
const { q } = require('./db');

const KEY = 'prices';
const TROY_OZ_G = 31.1034768;

const n = (v) => (v === null || v === undefined || v === '' || isNaN(v) ? null : Number(v));

// Derived EGP prices from the stored raw data (base currency is assumed to be EGP for metals).
function derived(settings) {
  const p = settings[KEY] || {};
  const base = settings.base_currency || 'EGP';
  const usd = n(p.usd_base) || n((settings.currencies || []).find((c) => c.code === 'USD')?.rate) || null;
  const prem = 1 + (n(p.gold_premium_pct) || 0) / 100;
  const g24auto = p.xau_usd && usd ? (p.xau_usd / TROY_OZ_G) * usd * prem : null;
  const silverAuto = p.xag_usd && usd ? (p.xag_usd / TROY_OZ_G) * usd * prem : null;
  const m = p.manual || {};
  const out = { base, updated_at: p.updated_at || null, status: p.status || null, gold_premium_pct: n(p.gold_premium_pct) || 0, auto_fx: p.auto_fx !== false, manual: m };
  // any manual karat becomes the reference for the others
  const ref24 = n(m.g24) || (n(m.g21) ? (n(m.g21) * 24) / 21 : null) || (n(m.g18) ? (n(m.g18) * 24) / 18 : null) || (n(m.g22) ? (n(m.g22) * 24) / 22 : null);
  const gold = (k) => n(m['g' + k]) || (ref24 ? (ref24 * k) / 24 : null) || (g24auto ? (g24auto * k) / 24 : null);
  out.gold24 = gold(24); out.gold22 = gold(22); out.gold21 = gold(21); out.gold18 = gold(18);
  out.silver = n(m.silver) || silverAuto;
  for (const k of Object.keys(out)) if (typeof out[k] === 'number') out[k] = Math.round(out[k] * 100) / 100;
  return out;
}

async function getRaw() {
  const r = await q('SELECT v FROM settings WHERE k=?', [KEY]);
  try { return r[0] ? JSON.parse(r[0].v) : {}; } catch { return {}; }
}
async function saveRaw(p) {
  await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [KEY, JSON.stringify(p)]);
}

async function getJson(url) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'wallet-app/1.0' } });
    if (!r.ok) throw new Error(url.split('/')[2] + ' ' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

async function refresh() {
  const L = require('./ledger');
  const settings = await L.getSettings();
  const base = settings.base_currency || 'EGP';
  const p = await getRaw();
  const errors = [];
  // currencies: one request gives every rate against USD
  try {
    const fx = await getJson('https://open.er-api.com/v6/latest/USD');
    if (fx.result !== 'success' || !fx.rates?.[base]) throw new Error('fx: bad response');
    p.usd_base = fx.rates[base];
    p.fx = {};
    for (const c of settings.currencies || []) {
      if (c.code === base || !fx.rates[c.code]) continue;
      p.fx[c.code] = fx.rates[base] / fx.rates[c.code];
    }
    if (p.auto_fx !== false && Object.keys(p.fx).length) {
      const cur = (settings.currencies || []).map((c) => (p.fx[c.code] ? { ...c, rate: Math.round(p.fx[c.code] * 10000) / 10000 } : c));
      await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', ['currencies', JSON.stringify(cur)]);
    }
  } catch (e) { errors.push('fx: ' + e.message); }
  // metals (USD per troy ounce)
  try { const g = await getJson('https://api.gold-api.com/price/XAU'); if (!n(g.price)) throw new Error('bad response'); p.xau_usd = Number(g.price); } catch (e) { errors.push('gold: ' + e.message); }
  try { const s = await getJson('https://api.gold-api.com/price/XAG'); if (!n(s.price)) throw new Error('bad response'); p.xag_usd = Number(s.price); } catch (e) { errors.push('silver: ' + e.message); }
  p.checked_at = new Date().toISOString();
  if (errors.length < 3) p.updated_at = p.checked_at;
  p.status = errors.length ? errors.join(' | ') : 'ok';
  await saveRaw(p);
  // keep a GOLD21 currency (if the user has one) in sync with the gram price
  try {
    const s2 = await L.getSettings();
    const d = derived(s2);
    if (p.auto_fx !== false && d.gold21 && (s2.currencies || []).some((c) => c.code === 'GOLD21')) {
      const cur = s2.currencies.map((c) => (c.code === 'GOLD21' ? { ...c, rate: d.gold21 } : c));
      await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', ['currencies', JSON.stringify(cur)]);
    }
  } catch { /* ignore */ }
  return p;
}

async function update(body) {
  const p = await getRaw();
  if (body.gold_premium_pct !== undefined) p.gold_premium_pct = Number(body.gold_premium_pct) || 0;
  if (body.auto_fx !== undefined) p.auto_fx = !!body.auto_fx;
  if (body.manual) {
    p.manual = { ...(p.manual || {}) };
    for (const [k, v] of Object.entries(body.manual)) { if (v === null || v === '') delete p.manual[k]; else p.manual[k] = Number(v); }
  }
  await saveRaw(p);
  return p;
}

function startPriceScheduler() {
  const tick = async () => {
    try {
      const p = await getRaw();
      const last = p.checked_at ? Date.parse(p.checked_at) : 0;
      if (Date.now() - last < 5.5 * 3600 * 1000) return;
      const r = await refresh();
      console.log('prices refreshed:', r.status);
    } catch (e) { console.error('prices', e.message); }
  };
  setTimeout(tick, 20 * 1000);
  setInterval(tick, 30 * 60 * 1000);
}

module.exports = { KEY, derived, refresh, update, getRaw, startPriceScheduler };
