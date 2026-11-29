// Prayer times, prayer and fasting tracking, and prayer push alerts.
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const adhan = require('adhan');
const { q, one } = require('./db');

const PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const DEFAULT = {
  lat: 30.0444, lng: 31.2357, place: 'القاهرة', auto_location: true,
  tz: 'Africa/Cairo', method: 'Egyptian', madhab: 'shafi',
  adjust: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
  notify: {
    enabled: true,
    prayers: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true },
    before: { fajr: 15, dhuhr: 10, asr: 10, maghrib: 10, isha: 10 },
    at_time: true,
    at_sound: 'adhan', // adhan | short | tts | beep | none
    before_sound: 'tts', // tts | beep | none
    muezzin: 1, fajr_muezzin: 1, volume: 0.9,
    checkin: true, checkin_every: 30, checkin_max: 3,
    ask_before_next: true, ask_before_next_min: 20,
    checkin_sound: 'none', // none (notification only) | beep | tts — only while the app is open
  },
  ramadan: { suhoor_alert: true, suhoor_before: 45, iftar_alert: true, imsak_min: 10, on_fast_days: true },
};

function merge(def, cur) {
  if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return cur === undefined ? def : cur;
  const out = { ...def };
  for (const [k, v] of Object.entries(cur)) out[k] = def && typeof def[k] === 'object' && !Array.isArray(def[k]) && def[k] ? merge(def[k], v) : v;
  return out;
}
async function getCfg() {
  const row = await one("SELECT v FROM settings WHERE k='prayer'");
  return merge(DEFAULT, row ? JSON.parse(row.v) : {});
}

// ---------- calculation ----------
function localYmd(date, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function params(cfg) {
  const fn = adhan.CalculationMethod[cfg.method] || adhan.CalculationMethod.Egyptian;
  const p = fn();
  p.madhab = cfg.madhab === 'hanafi' ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  p.adjustments = { ...p.adjustments };
  for (const k of Object.keys(cfg.adjust || {})) p.adjustments[k] = (p.adjustments[k] || 0) + Number(cfg.adjust[k] || 0);
  return p;
}
// Times of one local day (YYYY-MM-DD) as Date objects.
function dayTimes(cfg, ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const pt = new adhan.PrayerTimes(new adhan.Coordinates(Number(cfg.lat), Number(cfg.lng)), new Date(y, m - 1, d), params(cfg));
  return { fajr: pt.fajr, sunrise: pt.sunrise, dhuhr: pt.dhuhr, asr: pt.asr, maghrib: pt.maghrib, isha: pt.isha };
}

// ---------- tokens for notification buttons (work without the app session) ----------
async function token(date, prayer) {
  const secret = await require('./auth').getSecret();
  return crypto.createHmac('sha256', secret).update(`prayer|${date}|${prayer}`).digest('hex').slice(0, 32);
}

// ---------- push scheduler ----------
const NAMES = {
  ar: { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', jumuah: 'الجمعة', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' },
  en: { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', jumuah: "Jumu'ah", asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' },
};
function pname(lang, p, ymd) {
  if (p === 'dhuhr' && new Date(ymd + 'T12:00:00Z').getUTCDay() === 5) return NAMES[lang].jumuah;
  return NAMES[lang][p];
}
function hm(date, tz, lang) {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'ar-EG', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(date);
}

// All alert events of one local day.
function hijriMonth(ymd) {
  try { return Number(new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { month: 'numeric', timeZone: 'UTC' }).format(new Date(ymd + 'T12:00:00Z'))); } catch { return 0; }
}
function dayEvents(cfg, ymd, logged, fastDays = new Set()) {
  const n = cfg.notify;
  const T = dayTimes(cfg, ymd);
  const nextFajr = dayTimes(cfg, addDays(ymd, 1)).fajr;
  const end = { fajr: T.sunrise, dhuhr: T.asr, asr: T.maghrib, maghrib: T.isha, isha: nextFajr };
  const nextOf = { fajr: 'sunrise', dhuhr: 'asr', asr: 'maghrib', maghrib: 'isha', isha: 'fajr' };
  const ev = [];
  const r = cfg.ramadan || {};
  if (hijriMonth(ymd) === 9 || (r.on_fast_days && fastDays.has(ymd))) {
    if (r.suhoor_alert && Number(r.suhoor_before) > 0) ev.push({ kind: 'suhoor', p: 'fajr', at: T.fajr.getTime() - Number(r.suhoor_before) * 60000, mins: Number(r.suhoor_before), time: T.fajr });
    if (r.iftar_alert) ev.push({ kind: 'iftar', p: 'maghrib', at: T.maghrib.getTime(), time: T.maghrib });
  }
  for (const p of PRAYERS) {
    if (n.prayers?.[p] === false) continue;
    const t = T[p].getTime();
    const before = Number(n.before?.[p] || 0);
    if (before > 0) ev.push({ kind: 'before', p, at: t - before * 60000, mins: before, time: T[p] });
    if (n.at_time) ev.push({ kind: 'at', p, at: t, time: T[p] });
    if (logged.has(`${ymd}|${p}`)) continue;
    const askMin = n.ask_before_next ? Number(n.ask_before_next_min || 0) : 0;
    const stop = end[p].getTime() - askMin * 60000;
    if (n.checkin && Number(n.checkin_every) > 0) {
      for (let k = 1; k <= Number(n.checkin_max || 1); k++) {
        const at = t + k * Number(n.checkin_every) * 60000;
        if (at >= stop) break;
        ev.push({ kind: 'checkin', p, at, k, time: T[p] });
      }
    }
    if (n.ask_before_next && askMin > 0 && stop > t) ev.push({ kind: 'ask', p, at: stop, mins: askMin, next: nextOf[p], time: T[p] });
  }
  return ev;
}

function text(lang, e, ymd, cfg) {
  const name = pname(lang, e.p, ymd);
  const tm = hm(e.time, cfg.tz, lang);
  const ar = lang !== 'en';
  if (e.kind === 'suhoor') {
    const im = hm(new Date(e.time.getTime() - Number(cfg.ramadan?.imsak_min ?? 10) * 60000), cfg.tz, lang);
    return ar ? [`🌙 السحور: فاضل ${e.mins} دقيقة على الفجر`, `الإمساك ${im} • الفجر ${tm}`] : [`🌙 Suhoor: ${e.mins} min to Fajr`, `Imsak ${im} • Fajr ${tm}`];
  }
  if (e.kind === 'iftar') return ar ? ['🌙 حان موعد الإفطار', `المغرب ${tm} • تقبّل الله صيامك`] : ['🌙 Time to break your fast', `Maghrib ${tm}`];
  if (e.kind === 'before') return ar ? [`فاضل ${e.mins} دقيقة على ${name}`, `${name} الساعة ${tm}`] : [`${name} in ${e.mins} min`, `${name} at ${tm}`];
  if (e.kind === 'at') return ar ? [`حان الآن موعد أذان ${name}`, `${tm} • ${cfg.place || ''}`.trim()] : [`It's time for ${name}`, `${tm} • ${cfg.place || ''}`.trim()];
  if (e.kind === 'checkin') return ar ? [`صليت ${name}؟`, `الأذان كان الساعة ${tm}. علّمها لو صليتها.`] : [`Did you pray ${name}?`, `Adhan was at ${tm}. Mark it when you pray.`];
  const nn = pname(lang, e.next, ymd);
  return ar ? [`فاضل ${e.mins} دقيقة على ${nn}`, `صليت ${name}؟ لسه فيه وقت تلحقها.`] : [`${e.mins} min left before ${nn}`, `Did you pray ${name}? There's still time.`];
}

let busy = false;
let lastClean = 0;
async function tick() {
  if (busy) return; busy = true;
  try {
    const cfg = await getCfg();
    if (!cfg.notify?.enabled || cfg.lat == null || cfg.lng == null) return;
    try { const fr = await one("SELECT v FROM settings WHERE k='features'"); if (fr && JSON.parse(fr.v)?.prayer === false) return; } catch { /* ignore */ }
    const lang = (await one("SELECT v FROM settings WHERE k='language'"))?.v === '"en"' ? 'en' : 'ar';
    const now = Date.now();
    const today = localYmd(new Date(), cfg.tz);
    const days = [addDays(today, -1), today];
    const rows = await q('SELECT date, prayer FROM prayer_log WHERE date IN (?,?)', days);
    const logged = new Set(rows.map((r) => `${String(r.date).slice(0, 10)}|${r.prayer}`));
    const fr = await q("SELECT date FROM fasting_log WHERE status='fasted' AND date IN (?,?)", days);
    const fastDays = new Set(fr.map((r) => String(r.date).slice(0, 10)));
    const { sendPush } = require('./notify');
    for (const d of days) {
      for (const e of dayEvents(cfg, d, logged, fastDays)) {
        if (now < e.at || now - e.at > 5 * 60000) continue;
        const key = `pr-${e.kind}-${d}-${e.p}-${e.k || 0}`;
        const r = await q('INSERT IGNORE INTO prayer_sent (k) VALUES (?)', [key]);
        if (!r.affectedRows) continue;
        const [title, body] = text(lang, e, d, cfg);
        const ask = e.kind === 'checkin' || e.kind === 'ask';
        await sendPush({
          title, body, tag: `prayer-${d}-${e.p}`, url: ask ? `/prayer?ask=${e.p}&date=${d}` : '/prayer',
          prayer: { kind: e.kind, p: e.p, date: d, token: ask ? await token(d, e.p) : undefined, lang },
        }, { TTL: 20 * 60, urgency: 'high' });
      }
    }
    if (now - lastClean > 6 * 3600 * 1000) { lastClean = now; await q('DELETE FROM prayer_sent WHERE created_at < DATE_SUB(NOW(), INTERVAL 3 DAY)'); }
  } catch (e) { console.error('prayer tick', e.message); } finally { busy = false; }
}
function startPrayerScheduler() {
  setInterval(tick, 30 * 1000);
  setTimeout(tick, 10 * 1000);
}

// ---------- routes ----------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const okPrayer = (p) => PRAYERS.includes(p);

// Before login: the "✅ prayed" button on a notification.
function publicRoutes(r) {
  r.post('/prayer/quick', wrap(async (req, res) => {
    const { date, prayer, token: tk, jamaah } = req.body || {};
    if (!isDate(date) || !okPrayer(prayer) || !tk) return res.status(400).json({ error: 'bad_request' });
    const good = await token(date, prayer);
    if (tk.length !== good.length || !crypto.timingSafeEqual(Buffer.from(tk), Buffer.from(good))) return res.status(403).json({ error: 'forbidden' });
    await q("INSERT INTO prayer_log (date, prayer, status, jamaah) VALUES (?,?,'ontime',?) ON DUPLICATE KEY UPDATE status='ontime', made_up_at=NULL", [date, prayer, jamaah ? 1 : 0]);
    res.json({ ok: true });
  }));
}

function routes(r) {
  r.get('/prayer/log', wrap(async (req, res) => {
    const from = isDate(req.query.from) ? req.query.from : '2000-01-01';
    const to = isDate(req.query.to) ? req.query.to : '2999-12-31';
    const prayers = await q('SELECT * FROM prayer_log WHERE date BETWEEN ? AND ? ORDER BY date, FIELD(prayer,\'fajr\',\'dhuhr\',\'asr\',\'maghrib\',\'isha\')', [from, to]);
    const fasts = await q('SELECT * FROM fasting_log WHERE date BETWEEN ? AND ? ORDER BY date', [from, to]);
    const first = await one('SELECT MIN(date) d FROM prayer_log');
    res.json({ prayers, fasts, first: first?.d || null });
  }));
  r.put('/prayer/log', wrap(async (req, res) => {
    const { date, prayer, status, jamaah = 0, notes = null } = req.body || {};
    if (!isDate(date) || !okPrayer(prayer)) return res.status(400).json({ error: 'bad_request' });
    if (!status) await q('DELETE FROM prayer_log WHERE date=? AND prayer=?', [date, prayer]);
    else {
      if (!['ontime', 'late', 'missed'].includes(status)) return res.status(400).json({ error: 'bad_request' });
      await q('INSERT INTO prayer_log (date, prayer, status, jamaah, notes) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status), jamaah=VALUES(jamaah), notes=VALUES(notes), made_up_at=IF(VALUES(status)=\'missed\', made_up_at, NULL)', [date, prayer, status, jamaah ? 1 : 0, notes]);
    }
    res.json(await one('SELECT * FROM prayer_log WHERE date=? AND prayer=?', [date, prayer]) || { date, prayer, status: null });
  }));
  // Missed prayers (still owed, oldest first) and made-up ones.
  r.get('/prayer/missed', wrap(async (req, res) => {
    const owed = await q('SELECT * FROM prayer_log WHERE status=\'missed\' AND made_up_at IS NULL ORDER BY date, FIELD(prayer,\'fajr\',\'dhuhr\',\'asr\',\'maghrib\',\'isha\')');
    const done = await q('SELECT * FROM prayer_log WHERE status=\'missed\' AND made_up_at IS NOT NULL ORDER BY made_up_at DESC LIMIT 200');
    const fastsOwed = await q('SELECT * FROM fasting_log WHERE status=\'missed\' AND kind IN (\'ramadan\',\'nadhr\',\'qada\') AND made_up_at IS NULL ORDER BY date');
    const fastsDone = await q('SELECT * FROM fasting_log WHERE status=\'missed\' AND made_up_at IS NOT NULL ORDER BY made_up_at DESC LIMIT 200');
    res.json({ owed, done, fastsOwed, fastsDone });
  }));
  // Mark a stretch of days as missed (only prayers not already recorded).
  r.post('/prayer/missed/bulk', wrap(async (req, res) => {
    const { from, to, prayers = PRAYERS } = req.body || {};
    if (!isDate(from) || !isDate(to) || from > to) return res.status(400).json({ error: 'bad_request' });
    const list = prayers.filter(okPrayer);
    let n = 0;
    for (let d = from, i = 0; d <= to && i < 20000; d = addDays(d, 1), i++) {
      for (const p of list) n += (await q('INSERT IGNORE INTO prayer_log (date, prayer, status) VALUES (?,?,\'missed\')', [d, p])).affectedRows;
    }
    res.json({ added: n });
  }));
  r.post('/prayer/makeup', wrap(async (req, res) => {
    const ids = (req.body?.ids || []).map(Number).filter(Boolean);
    const undo = !!req.body?.undo;
    if (ids.length) await q(`UPDATE prayer_log SET made_up_at=${undo ? 'NULL' : 'NOW()'} WHERE status=\'missed\' AND id IN (?)`, [ids]);
    res.json({ ok: true, n: ids.length });
  }));
  // A sample "did you pray?" alert so the buttons can be tried.
  r.post('/prayer/test', wrap(async (req, res) => {
    const cfg = await getCfg();
    const lang = (await one("SELECT v FROM settings WHERE k='language'"))?.v === '"en"' ? 'en' : 'ar';
    const now = new Date();
    let d = localYmd(now, cfg.tz);
    let T = dayTimes(cfg, d);
    let p = [...PRAYERS].reverse().find((x) => T[x] <= now);
    if (!p) { d = addDays(d, -1); T = dayTimes(cfg, d); p = 'isha'; }
    const [title, body] = text(lang, { kind: 'checkin', p, time: T[p] }, d, cfg);
    await require('./notify').sendPush({ title, body, tag: `prayer-${d}-${p}`, url: `/prayer?ask=${p}&date=${d}`, prayer: { kind: 'checkin', p, date: d, token: await token(d, p), lang } }, { TTL: 600, urgency: 'high' });
    res.json({ ok: true });
  }));
  r.put('/fasting', wrap(async (req, res) => {
    const { date, status, kind = 'sunnah', reason = null } = req.body || {};
    if (!isDate(date)) return res.status(400).json({ error: 'bad_request' });
    if (!status) await q('DELETE FROM fasting_log WHERE date=?', [date]);
    else {
      if (!['fasted', 'missed'].includes(status) || !['ramadan', 'sunnah', 'qada', 'nadhr', 'kaffara', 'other'].includes(kind)) return res.status(400).json({ error: 'bad_request' });
      await q('INSERT INTO fasting_log (date, status, kind, reason) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status), kind=VALUES(kind), reason=VALUES(reason)', [date, status, kind, reason]);
      // a qada fast pays off the oldest owed day
      if (status === 'fasted' && kind === 'qada') {
        const owed = await one('SELECT id FROM fasting_log WHERE status=\'missed\' AND kind IN (\'ramadan\',\'nadhr\',\'qada\') AND made_up_at IS NULL AND date < ? ORDER BY date LIMIT 1', [date]);
        const already = await one('SELECT id FROM fasting_log WHERE made_up_at=?', [date]);
        if (owed && !already) await q('UPDATE fasting_log SET made_up_at=? WHERE id=?', [date, owed.id]);
      }
    }
    res.json(await one('SELECT * FROM fasting_log WHERE date=?', [date]) || { date, status: null });
  }));
  r.post('/fasting/makeup', wrap(async (req, res) => {
    const id = Number(req.body?.id);
    await q('UPDATE fasting_log SET made_up_at=? WHERE id=?', [req.body?.undo ? null : (isDate(req.body?.date) ? req.body.date : localYmd(new Date(), (await getCfg()).tz)), id]);
    res.json({ ok: true });
  }));
}

// ---------- adhan audio, fetched once from the source and kept on the server ----------
const AUDIO_DIR = path.join(__dirname, '..', 'data', 'adhan');
const inflight = new Map();
async function audio(req, res) {
  const n = Number(req.params.n);
  if (!(n >= 1 && n <= 21)) return res.status(404).end();
  const file = path.join(AUDIO_DIR, `${n}.mp3`);
  if (!fs.existsSync(file)) {
    if (!inflight.has(n)) {
      inflight.set(n, (async () => {
        const r = await fetch(`https://www.islamcan.com/audio/adhan/azan${n}.mp3`, { signal: AbortSignal.timeout(60000) });
        if (!r.ok) throw new Error('audio ' + r.status);
        const buf = Buffer.from(await r.arrayBuffer());
        fs.mkdirSync(AUDIO_DIR, { recursive: true });
        fs.writeFileSync(file + '.tmp', buf); fs.renameSync(file + '.tmp', file);
      })().finally(() => inflight.delete(n)));
    }
    try { await inflight.get(n); } catch (e) { console.error('adhan audio', e.message); return res.status(502).end(); }
  }
  res.setHeader('Cache-Control', 'public, max-age=2592000');
  res.sendFile(file);
}

module.exports = { DEFAULT, PRAYERS, getCfg, dayTimes, dayEvents, routes, publicRoutes, startPrayerScheduler, audio, token, tick };
