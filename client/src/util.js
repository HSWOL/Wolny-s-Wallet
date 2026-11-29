import { getLang } from './i18n';

export function money(v, cur, opts = {}) {
  const n = Number(v || 0);
  const s = Math.abs(n).toLocaleString(getLang() === 'ar' ? 'ar-EG' : 'en-US', { minimumFractionDigits: opts.dec ?? (Number.isInteger(n) ? 0 : 2), maximumFractionDigits: 2 });
  const sign = n < 0 ? '-' : opts.plus && n > 0 ? '+' : '';
  // isolate the signed number so bidi never splits the sign or the currency
  const numPart = `\u2066${sign}${s}\u2069`;
  return `${numPart}${cur === false ? '' : '\u00A0' + curLabel(cur || window.__baseCurrency || 'EGP')}`;
}
export function num(v) {
  return Number(v || 0).toLocaleString(getLang() === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 });
}
export function curLabel(c) {
  if (getLang() === 'ar') return ({ EGP: 'ج.م', USD: '$', EUR: '€', SAR: 'ر.س', AED: 'د.إ', GOLD21: 'جم ذهب ٢١', GOLD24: 'جم ذهب ٢٤', KWD: 'د.ك' })[c] || c;
  return ({ GOLD21: 'g gold 21', GOLD24: 'g gold 24' })[c] || c;
}
export function fdate(d, opts = {}) {
  if (!d) return '';
  const dt = new Date(String(d).slice(0, 10) + 'T00:00:00');
  return dt.toLocaleDateString(getLang() === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: opts.noYear ? undefined : 'numeric' });
}
export function fdatetime(d) {
  if (!d) return '';
  const dt = new Date(String(d).replace(' ', 'T'));
  return dt.toLocaleString(getLang() === 'ar' ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function nowTimeStr() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}
export function ftime(tm) {
  if (!tm) return '';
  const [h, m] = String(tm).split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(getLang() === 'ar' ? 'ar-EG' : 'en-GB', { hour: 'numeric', minute: '2-digit' });
}
export function todayStr() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function shiftDate(dstr, { days = 0, months = 0, years = 0 }) {
  const d = new Date(dstr + 'T00:00:00Z');
  if (years) d.setUTCFullYear(d.getUTCFullYear() + years);
  if (months) { const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + months); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); }
  if (days) d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function periodRange(key) {
  const t = todayStr();
  const y = t.slice(0, 4), m = t.slice(0, 7);
  switch (key) {
    case 'today': return { from: t, to: t };
    case '7': return { from: shiftDate(t, { days: -6 }), to: t };
    case 'this_month': return { from: m + '-01', to: t };
    case 'last_month': { const s = shiftDate(m + '-01', { months: -1 }); return { from: s, to: shiftDate(m + '-01', { days: -1 }) }; }
    case '3m': return { from: shiftDate(m + '-01', { months: -2 }), to: t };
    case '6m': return { from: shiftDate(m + '-01', { months: -5 }), to: t };
    case '12m': return { from: shiftDate(m + '-01', { months: -11 }), to: t };
    case 'this_year': return { from: y + '-01-01', to: t };
    case 'last_year': return { from: (Number(y) - 1) + '-01-01', to: (Number(y) - 1) + '-12-31' };
    default: return { from: '', to: '' };
  }
}
export const PERIODS = ['this_month', 'last_month', '7', '3m', '6m', 'this_year', 'last_year', '12m', 'all', 'custom'];
export const PALETTE = ['#0f766e', '#2563eb', '#d97706', '#db2777', '#7c3aed', '#059669', '#dc2626', '#0891b2', '#65a30d', '#9333ea', '#ea580c', '#475569'];
export function colorFor(i, c) { return c || PALETTE[i % PALETTE.length]; }
export function periodLabel(key, group) {
  if (!key) return '';
  const lang = getLang() === 'ar' ? 'ar-EG' : 'en-GB';
  if (group === 'year') return key;
  if (group === 'month') { const [yy, mm] = key.split('-'); return new Date(Date.UTC(+yy, +mm - 1, 1)).toLocaleDateString(lang, { month: 'short', year: '2-digit', timeZone: 'UTC' }); }
  return new Date(key + 'T00:00:00Z').toLocaleDateString(lang, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
export function fileToDataUrl(file, maxDim = 1800) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      if (!file.type.startsWith('image/') || file.type === 'image/gif') return resolve({ name: file.name, mime: file.type, data: reader.result });
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve({ name: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85) });
      };
      img.onerror = () => resolve({ name: file.name, mime: file.type, data: reader.result });
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Link to the transactions page with filters and a date range pre-applied.
export function txLink(filter = {}, range = null, title = '') {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  if (range && (range.from || range.to)) { p.set('from', range.from || ''); p.set('to', range.to || ''); }
  if (title) p.set('title', title);
  return '/transactions?' + p.toString();
}
// Date range covered by one report period key (day / week / month / year).
export function periodToRange(key, group) {
  if (!key) return null;
  if (group === 'year') return { from: key + '-01-01', to: key + '-12-31' };
  if (group === 'month') { const [y, m] = key.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return { from: key + '-01', to: `${key}-${String(last).padStart(2, '0')}` }; }
  if (group === 'week') { const d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 6); return { from: key, to: d.toISOString().slice(0, 10) }; }
  return { from: key, to: key };
}
