// Prayer times (same library and settings as the server), sounds and in-app alarms.
import { Coordinates, CalculationMethod, Madhab, PrayerTimes, Qibla } from 'adhan';
import { getLang } from './i18n';

export const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const TIMES = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
export const MUEZZINS = 21;
export const METHODS = ['Egyptian', 'UmmAlQura', 'MuslimWorldLeague', 'Karachi', 'Dubai', 'Kuwait', 'Qatar', 'Turkey', 'NorthAmerica', 'Singapore', 'MoonsightingCommittee', 'Tehran'];
export const PLACES = [
  ['القاهرة', 'Cairo', 30.0444, 31.2357], ['الجيزة', 'Giza', 30.0131, 31.2089], ['الإسكندرية', 'Alexandria', 31.2001, 29.9187],
  ['المنصورة', 'Mansoura', 31.0409, 31.3785], ['طنطا', 'Tanta', 30.7865, 31.0004], ['الزقازيق', 'Zagazig', 30.5877, 31.502],
  ['بورسعيد', 'Port Said', 31.2653, 32.3019], ['السويس', 'Suez', 29.9668, 32.5498], ['الإسماعيلية', 'Ismailia', 30.5965, 32.2715],
  ['أسيوط', 'Assiut', 27.1783, 31.1859], ['المنيا', 'Minya', 28.1099, 30.7503], ['سوهاج', 'Sohag', 26.5591, 31.6957],
  ['الأقصر', 'Luxor', 25.6872, 32.6396], ['أسوان', 'Aswan', 24.0889, 32.8998], ['الغردقة', 'Hurghada', 27.2579, 33.8116],
  ['شرم الشيخ', 'Sharm El Sheikh', 27.9158, 34.33], ['مكة المكرمة', 'Makkah', 21.4225, 39.8262], ['المدينة المنورة', 'Madinah', 24.4672, 39.6111],
  ['الرياض', 'Riyadh', 24.7136, 46.6753], ['جدة', 'Jeddah', 21.4858, 39.1925], ['دبي', 'Dubai', 25.2048, 55.2708], ['الكويت', 'Kuwait', 29.3759, 47.9774],
];

export const DEFAULT = {
  lat: 30.0444, lng: 31.2357, place: 'القاهرة', auto_location: true, tz: 'Africa/Cairo', method: 'Egyptian', madhab: 'shafi',
  adjust: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
  notify: {
    enabled: true, prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
    before: { fajr: 15, dhuhr: 10, asr: 10, maghrib: 10, isha: 10 }, at_time: true, at_sound: 'adhan', before_sound: 'tts',
    muezzin: 1, fajr_muezzin: 1, volume: 0.9, checkin: true, checkin_every: 30, checkin_max: 3, ask_before_next: true, ask_before_next_min: 20, checkin_sound: 'none',
  },
  ramadan: { suhoor_alert: true, suhoor_before: 45, iftar_alert: true, imsak_min: 10, on_fast_days: true },
};
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(def, cur) {
  if (!isObj(cur)) return cur === undefined ? def : cur;
  const out = { ...def };
  for (const [k, v] of Object.entries(cur)) out[k] = isObj(def?.[k]) ? merge(def[k], v) : v;
  return out;
}
export const prayerCfg = (settings) => merge(DEFAULT, settings?.prayer || {});

// ---------- dates in the chosen time zone ----------
export function ymdIn(date, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dow = (ymd) => new Date(ymd + 'T12:00:00Z').getUTCDay();
export function hm(date, tz) {
  return new Intl.DateTimeFormat(getLang() === 'en' ? 'en-US' : 'ar-EG-u-nu-latn', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(date);
}
export function hijri(ymd, opts = { day: 'numeric', month: 'long', year: 'numeric' }) {
  try { return new Intl.DateTimeFormat((getLang() === 'en' ? 'en' : 'ar') + '-u-ca-islamic-umalqura', { ...opts, timeZone: 'UTC' }).format(new Date(ymd + 'T12:00:00Z')); } catch { return ''; }
}
const hcache = new Map();
let hfmt = null;
export function hijriParts(ymd) {
  if (hcache.has(ymd)) return hcache.get(ymd);
  let r = { year: 0, month: 0, day: 0 };
  try {
    hfmt ||= new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const parts = hfmt.formatToParts(new Date(ymd + 'T12:00:00Z'));
    const g = (k) => Number(parts.find((p) => p.type === k)?.value);
    r = { year: g('year') || parseInt(parts.find((p) => p.type === 'relatedYear' || p.type === 'era')?.value, 10) || 0, month: g('month'), day: g('day') };
  } catch { /* ignore */ }
  hcache.set(ymd, r);
  return r;
}
export const isRamadan = (ymd) => hijriParts(ymd).month === 9;
// Gregorian days of Ramadan for the Hijri year that is current (or the next one when it has passed).
export function ramadanDays(today, offsetYears = 0) {
  const h = hijriParts(today);
  const year = (h.month > 9 ? h.year + 1 : h.year) + offsetYears;
  const out = [];
  const approx = (year - h.year) * 354 + (9 - h.month) * 29.5 - h.day;
  for (let i = Math.round(approx) - 20; i < Math.round(approx) + 50; i++) {
    const d = addDays(today, i); const x = hijriParts(d);
    if (x.year === year && x.month === 9) out.push(d);
  }
  return { year, days: out };
}
export const imsak = (cfg, T) => new Date(T.fajr.getTime() - Number(cfg.ramadan?.imsak_min ?? 10) * 60000);

// ---------- calculation ----------
function params(cfg) {
  const p = (CalculationMethod[cfg.method] || CalculationMethod.Egyptian)();
  p.madhab = cfg.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  p.adjustments = { ...p.adjustments };
  for (const k of Object.keys(cfg.adjust || {})) p.adjustments[k] = (p.adjustments[k] || 0) + Number(cfg.adjust[k] || 0);
  return p;
}
export function dayTimes(cfg, ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const pt = new PrayerTimes(new Coordinates(Number(cfg.lat), Number(cfg.lng)), new Date(y, m - 1, d), params(cfg));
  return { fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr, asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha };
}
export const qibla = (cfg) => Qibla(new Coordinates(Number(cfg.lat), Number(cfg.lng)));
export function distanceKm(a, b) {
  const R = 6371, r = (x) => (x * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
// Current prayer (whose time has come and not ended) and the next one.
export function status(cfg, now = new Date()) {
  const today = ymdIn(now, cfg.tz);
  const T = dayTimes(cfg, today);
  const Y = dayTimes(cfg, addDays(today, -1));
  const N = dayTimes(cfg, addDays(today, 1));
  const seq = [
    { p: 'isha', date: addDays(today, -1), t: Y.isha },
    ...TIMES.map((p) => ({ p, date: today, t: T[p] })),
    { p: 'fajr', date: addDays(today, 1), t: N.fajr },
  ];
  let i = seq.findIndex((x) => x.t > now);
  const next = seq[i];
  const cur = seq[i - 1];
  return { today, times: T, next, current: cur && cur.p !== 'sunrise' ? cur : null };
}
export function pname(p, ymd, t) {
  if (p === 'dhuhr' && ymd && dow(ymd) === 5) return t('pr_jumuah');
  return t('pr_' + p);
}
export function countdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(sec).padStart(2, '0')}`;
}

// ---------- sounds ----------
let current = null; // { audio, label }
const listeners = new Set();
export const onPlaying = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn(current ? { label: current.label } : null));

export function stopSound() {
  if (current?.audio) { try { current.audio.pause(); } catch { /* ignore */ } }
  try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  if (current?.timer) clearTimeout(current.timer);
  current = null; emit();
}
export function playAdhan(n, { volume = 0.9, short = false, label = '' } = {}) {
  stopSound();
  const audio = new Audio(`/adhan/${n}.mp3`);
  audio.volume = Math.max(0, Math.min(1, Number(volume)));
  current = { audio, label };
  if (short) current.timer = setTimeout(() => { const a = current?.audio; if (a !== audio) return; let v = audio.volume; const f = setInterval(() => { v -= 0.08; if (v <= 0) { clearInterval(f); stopSound(); } else audio.volume = v; }, 120); }, 22000);
  audio.onended = () => { if (current?.audio === audio) { current = null; emit(); } };
  emit();
  return audio.play().catch((e) => { if (current?.audio === audio) { current = null; emit(); } throw e; });
}
export function speak(text, { volume = 0.9 } = {}) {
  try {
    const synth = window.speechSynthesis; if (!synth) return beep();
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const en = getLang() === 'en';
    u.lang = en ? 'en-US' : 'ar-EG';
    const voices = synth.getVoices();
    const v = voices.find((x) => x.lang === u.lang) || voices.find((x) => x.lang?.startsWith(en ? 'en' : 'ar'));
    if (v) u.voice = v;
    u.volume = Number(volume); u.rate = 0.95;
    synth.speak(u);
  } catch { beep(); }
}
let ctx = null;
export function beep({ volume = 0.9 } = {}) {
  try {
    ctx ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = [[880, 0], [1175, 0.22], [1568, 0.44]];
    for (const [f, at] of notes) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.35 * Number(volume), ctx.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.6);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.65);
    }
  } catch { /* ignore */ }
}
// Browsers only allow sound after a tap: unlock audio on the first one.
export function unlockAudio() {
  const h = () => {
    try { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); ctx.resume(); } catch { /* ignore */ }
    try { window.speechSynthesis?.getVoices(); } catch { /* ignore */ }
    document.removeEventListener('pointerdown', h, true);
  };
  document.addEventListener('pointerdown', h, true);
}

// Play what the settings ask for, for one alert.
export function alertSound(cfg, kind, p, ymd, t, mins) {
  const n = cfg.notify; const vol = n.volume;
  const name = pname(p, ymd, t);
  if (kind === 'at') {
    const s = n.at_sound;
    if (s === 'adhan' || s === 'short') return playAdhan(p === 'fajr' ? n.fajr_muezzin || n.muezzin : n.muezzin, { volume: vol, short: s === 'short', label: `${t('pr_adhan')} ${name}` }).catch(() => beep({ volume: vol }));
    if (s === 'tts') return speak(t('pr_say_at').replace('{p}', name), { volume: vol });
    if (s === 'beep') return beep({ volume: vol });
    return;
  }
  if (kind === 'iftar') return; // the maghrib adhan covers it
  const s = kind === 'checkin' || kind === 'ask' ? (n.checkin_sound || 'none') : n.before_sound;
  if (s === 'none') return;
  if (s === 'beep') return beep({ volume: vol });
  if (kind === 'before') return speak(t('pr_say_before').replace('{m}', mins).replace('{p}', name), { volume: vol });
  if (kind === 'suhoor') return speak(t('pr_say_suhoor').replace('{m}', mins), { volume: vol });
  return speak(t('pr_say_ask').replace('{p}', name), { volume: vol });
}

// Alerts due in the next hours, computed like the server does.
export function upcomingEvents(cfg, logged, now = Date.now(), fastDays = new Set()) {
  const n = cfg.notify;
  if (!n.enabled) return [];
  const today = ymdIn(new Date(now), cfg.tz);
  const out = [];
  for (const d of [addDays(today, -1), today, addDays(today, 1)]) {
    const T = dayTimes(cfg, d);
    const nextFajr = dayTimes(cfg, addDays(d, 1)).fajr;
    const end = { fajr: T.sunrise, dhuhr: T.asr, asr: T.maghrib, maghrib: T.isha, isha: nextFajr };
    const r = cfg.ramadan || {};
    if (isRamadan(d) || (r.on_fast_days && fastDays.has(d))) {
      if (r.suhoor_alert && Number(r.suhoor_before) > 0) out.push({ kind: 'suhoor', p: 'fajr', d, at: T.fajr.getTime() - Number(r.suhoor_before) * 60000, mins: Number(r.suhoor_before) });
      if (r.iftar_alert) out.push({ kind: 'iftar', p: 'maghrib', d, at: T.maghrib.getTime() });
    }
    for (const p of PRAYERS) {
      if (n.prayers?.[p] === false) continue;
      const t = T[p].getTime();
      const before = Number(n.before?.[p] || 0);
      if (before > 0) out.push({ kind: 'before', p, d, at: t - before * 60000, mins: before });
      if (n.at_time) out.push({ kind: 'at', p, d, at: t });
      if (logged.has(`${d}|${p}`)) continue;
      const askMin = n.ask_before_next ? Number(n.ask_before_next_min || 0) : 0;
      const stop = end[p].getTime() - askMin * 60000;
      if (n.checkin && Number(n.checkin_every) > 0) for (let k = 1; k <= Number(n.checkin_max || 1); k++) { const at = t + k * Number(n.checkin_every) * 60000; if (at >= stop) break; out.push({ kind: 'checkin', p, d, at, k }); }
      if (askMin > 0 && stop > t) out.push({ kind: 'ask', p, d, at: stop, mins: askMin });
    }
  }
  return out.filter((e) => e.at > now - 60000 && e.at < now + 36 * 3600000).sort((a, b) => a.at - b.at);
}
