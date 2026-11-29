import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { Field, Seg, Empty, Modal } from '../components/ui';
import { fdate } from '../util';
import { PushControl } from './Settings';
import {
  PRAYERS, TIMES, METHODS, PLACES, MUEZZINS, prayerCfg, isRamadan, ramadanDays, imsak, ymdIn, addDays, dow, hm, hijri, hijriParts, dayTimes, qibla, status, pname,
  countdown, playAdhan, stopSound, onPlaying, speak, beep, distanceKm,
} from '../prayer';

const TABS = ['today', 'log', 'missed', 'fasting', 'qibla', 'settings'];
const ICO = { today: '🕌', log: '📅', missed: '⏳', fasting: '🌙', qibla: '🧭', settings: '⚙️' };
const ST_ICO = { ontime: '✅', late: '🕒', missed: '❌' };
const FAST_KINDS = ['ramadan', 'sunnah', 'qada', 'nadhr', 'kaffara', 'other'];

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setNow(new Date()), ms); return () => clearInterval(i); }, [ms]);
  return now;
}

export default function Prayer() {
  const [sp, setSp] = useSearchParams();
  const tab = TABS.includes(sp.get('tab')) ? sp.get('tab') : 'today';
  const go = (x) => { const n = new URLSearchParams(sp); n.set('tab', x); n.delete('ask'); setSp(n, { replace: true }); };
  return (
    <div className="pr-page">
      <div className="page-head"><h1>🕌 {t('prayer')}</h1></div>
      <div className="tabs">{TABS.map((x) => <button key={x} className={tab === x ? 'on' : ''} onClick={() => go(x)}>{ICO[x]} {t('pr_tab_' + x)}</button>)}</div>
      {tab === 'today' && <Today />}
      {tab === 'log' && <Log />}
      {tab === 'missed' && <Missed />}
      {tab === 'fasting' && <Fasting />}
      {tab === 'qibla' && <QiblaView />}
      {tab === 'settings' && <PrayerSettings />}
    </div>
  );
}

// Ask the browser for the location; save it when it moved (or always when forced).
export async function locate(cfg, saveSettings, { force = false } = {}) {
  if (!navigator.geolocation) throw new Error('no_geo');
  const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: false, timeout: 15000, maximumAge: 10 * 60000 }));
  const lat = Math.round(pos.coords.latitude * 10000) / 10000, lng = Math.round(pos.coords.longitude * 10000) / 10000;
  if (!force && distanceKm({ lat, lng }, { lat: Number(cfg.lat), lng: Number(cfg.lng) }) < 3) return false;
  const near = PLACES.map((p) => ({ p, d: distanceKm({ lat, lng }, { lat: p[2], lng: p[3] }) })).sort((a, b) => a.d - b.d)[0];
  const place = near && near.d < 25 ? near.p[0] : `${lat.toFixed(3)}, ${lng.toFixed(3)}`;
  await saveSettings({ prayer: { ...(cfg._raw || {}), lat, lng, place } });
  return true;
}

function useCfg() {
  const { data } = useApp();
  return useMemo(() => ({ ...prayerCfg(data.settings), _raw: data.settings.prayer || {} }), [data.settings]);
}

// ---------------- today ----------------
function Today() {
  const { saveSettings, toast, toastError, version, changed } = useApp();
  const cfg = useCfg();
  const now = useNow();
  const [sp, setSp] = useSearchParams();
  const realToday = ymdIn(now, cfg.tz);
  const [day, setDay] = useState(sp.get('date') || realToday);
  const [log, setLog] = useState(null);
  const [fast, setFast] = useState(null);
  const ask = sp.get('ask');
  const load = () => api.get(`/prayer/log?from=${day}&to=${day}`).then((r) => { setLog(Object.fromEntries(r.prayers.map((x) => [x.prayer, x]))); setFast(r.fasts[0] || null); });
  useEffect(() => { load(); }, [day, version]); // eslint-disable-line
  // answers given from a notification show up here straight away
  useEffect(() => {
    const v = () => document.visibilityState === 'visible' && load();
    const m = (e) => e.data?.type === 'prayer-logged' && load();
    document.addEventListener('visibilitychange', v);
    navigator.serviceWorker?.addEventListener('message', m);
    const i = setInterval(load, 60000);
    return () => { document.removeEventListener('visibilitychange', v); navigator.serviceWorker?.removeEventListener('message', m); clearInterval(i); };
  }, [day]); // eslint-disable-line
  useEffect(() => {
    if (!ask) return;
    const id = setTimeout(() => document.getElementById('pr-row-' + ask)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    return () => clearTimeout(id);
  }, [ask, log]);
  useEffect(() => {
    if (!cfg.auto_location) return;
    let k = 0; try { k = Number(sessionStorage.getItem('pr_loc') || 0); } catch { /* ignore */ }
    if (Date.now() - k < 30 * 60000) return;
    try { sessionStorage.setItem('pr_loc', String(Date.now())); } catch { /* ignore */ }
    locate(cfg, saveSettings).then((moved) => moved && toast('📍 ' + t('pr_loc_updated'))).catch(() => {});
  }, []); // eslint-disable-line

  const st = status(cfg, now);
  const T = day === st.today ? st.times : dayTimes(cfg, day);
  const set = async (p, s, jamaah) => {
    try {
      const cur = log?.[p];
      const body = { date: day, prayer: p, status: s, jamaah: jamaah ?? (cur?.jamaah || 0) };
      const row = await api.put('/prayer/log', body);
      setLog({ ...log, [p]: row.status ? row : undefined });
      if (ask === p) { sp.delete('ask'); setSp(sp, { replace: true }); }
      changed();
    } catch (e) { toastError(e); }
  };
  const setFastDay = async (status_, kind) => {
    try { setFast(await api.put('/fasting', { date: day, status: status_, kind: kind || fast?.kind || defaultKind(day), reason: fast?.reason || null })); } catch (e) { toastError(e); }
  };
  const done = PRAYERS.filter((p) => log?.[p] && log[p].status !== 'missed').length;
  const next = st.next;
  const hp = hijriParts(day);
  const isFuture = (p) => day > realToday || (day === realToday && T[p] > now);
  const fastToday = day === realToday && (isRamadan(realToday) || fast?.status === 'fasted');

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card hero pr-hero">
        <div className="row between wrap">
          <span className="label">{t('pr_next')}</span>
          <button className="chip" onClick={() => locate(cfg, saveSettings, { force: true }).then(() => toast('📍 ' + t('pr_loc_updated'))).catch(() => toast(t('pr_loc_failed'), 'err'))}>📍 {cfg.place || `${cfg.lat}, ${cfg.lng}`}</button>
        </div>
        {next && <>
          <div className="big">{pname(next.p, next.date, t)} <span className="num" style={{ opacity: 0.85, fontSize: '1.4rem' }}>{hm(next.t, cfg.tz)}</span></div>
          <div className="num" style={{ fontSize: '1.15rem' }}>⏳ {countdown(next.t - now)}</div>
        </>}
        {fastToday && (() => {
          const TT = st.times; const before = now < TT.maghrib;
          return (
            <div className="pr-fastbar">
              <span>🌙 {t('pr_imsak')} <b className="num">{hm(imsak(cfg, TT), cfg.tz)}</b></span>
              <span>🍽️ {t('pr_iftar')} <b className="num">{hm(TT.maghrib, cfg.tz)}</b>{before && now > TT.fajr && <> · ⏳ <span className="num">{countdown(TT.maghrib - now)}</span></>}</span>
            </div>
          );
        })()}
        <div className="small" style={{ opacity: 0.85, marginTop: 6 }}>{fdate(realToday, { weekday: 'long' })} · {hijri(realToday)}</div>
      </div>

      <div className="card">
        <div className="card-head">
          <button className="btn ghost icon" onClick={() => setDay(addDays(day, -1))} aria-label="prev">{document.dir === 'rtl' ? '→' : '←'}</button>
          <div style={{ textAlign: 'center' }}>
            <h3>{day === realToday ? t('today') : fdate(day, { weekday: 'long' })}</h3>
            <div className="tiny muted">{fdate(day)} · {hijri(day)}</div>
          </div>
          <button className="btn ghost icon" disabled={day >= realToday} onClick={() => setDay(addDays(day, 1))} aria-label="next">{document.dir === 'rtl' ? '←' : '→'}</button>
        </div>
        <div className="row between small muted" style={{ marginBottom: 8 }}>
          <span>{t('pr_done_today')}: <b className="num">{done}/5</b></span>
          {day !== realToday && <button className="btn sm ghost" onClick={() => setDay(realToday)}>{t('today')}</button>}
        </div>
        <div className="progress" style={{ marginBottom: 12 }}><div style={{ width: (done / 5) * 100 + '%' }} /></div>
        {TIMES.map((p) => {
          const row = log?.[p];
          const cur = day === realToday && st.current?.p === p && st.current?.date === day;
          if (p === 'sunrise') return (
            <div key={p} className="pr-row muted"><span className="pr-name">🌅 {t('pr_sunrise')}</span><span className="num">{hm(T[p], cfg.tz)}</span><span /></div>
          );
          const fut = isFuture(p);
          return (
            <div key={p} id={'pr-row-' + p} className={`pr-row${cur ? ' cur' : ''}${!fut && !row ? ' pending' : ''}${ask === p && !row ? ' asking' : ''}`}>
              <span className="pr-name">{pname(p, day, t)}{cur && <span className="chip on tiny" style={{ marginInlineStart: 6 }}>{t('pr_now')}</span>}{!fut && !row && <span className="pr-q tiny">{t('pr_q_short')}</span>}</span>
              <span className="num">{hm(T[p], cfg.tz)}</span>
              <div className="pr-acts">
                {fut ? <span className="tiny muted">{t('pr_not_in')}</span> : <>
                  {['ontime', 'late', 'missed'].map((s) => (
                    <button key={s} title={t('pr_st_' + s)} className={`pr-btn ${s}${row?.status === s ? ' on' : ''}`} onClick={() => set(p, row?.status === s ? null : s)}>{ST_ICO[s]}<span>{t('pr_st_' + s)}</span></button>
                  ))}
                  <button title={t('pr_jamaah')} disabled={!row || row.status === 'missed'} className={`pr-btn jm${row?.jamaah ? ' on' : ''}`} onClick={() => set(p, row.status, row.jamaah ? 0 : 1)}>🕌<span>{t('pr_jamaah_short')}</span></button>
                </>}
              </div>
              {row?.status === 'missed' && <div className="tiny" style={{ gridColumn: '1 / -1' }}>{row.made_up_at ? <span className="pos">✓ {t('pr_made_up')}</span> : <span className="neg">{t('pr_owed_hint')}</span>}</div>}
            </div>
          );
        })}
      </div>

      <div className="card">
        <div className="card-head"><h3>🌙 {t('pr_fast_q')}</h3>{fastHint(day, hp) && <span className="chip">{fastHint(day, hp)}</span>}</div>
        <div className="row wrap">
          <button className={`btn${fast?.status === 'fasted' ? ' primary' : ''}`} onClick={() => setFastDay(fast?.status === 'fasted' ? null : 'fasted')}>✅ {t('pr_fasted')}</button>
          <button className={`btn${fast?.status === 'missed' ? ' danger' : ''}`} onClick={() => setFastDay(fast?.status === 'missed' ? null : 'missed')}>❌ {t('pr_not_fasted')}</button>
          {fast && <select className="input" style={{ width: 'auto' }} value={fast.kind} onChange={(e) => setFastDay(fast.status, e.target.value)}>{FAST_KINDS.map((k) => <option key={k} value={k}>{t('fk_' + k)}</option>)}</select>}
        </div>
        {fast?.status === 'missed' && fast.kind === 'ramadan' && <input className="input" style={{ marginTop: 8 }} defaultValue={fast.reason || ''} placeholder={t('pr_reason_ph')} onBlur={(e) => e.target.value !== (fast.reason || '') && api.put('/fasting', { ...fast, date: day, reason: e.target.value }).then(setFast)} />}
        {fast?.status === 'missed' && ['ramadan', 'nadhr', 'qada'].includes(fast.kind) && <div className="tiny neg" style={{ marginTop: 8 }}>{fast.made_up_at ? `✓ ${t('pr_made_up')} ${fdate(fast.made_up_at)}` : t('pr_fast_owed_hint')}</div>}
      </div>
    </div>
  );
}
function defaultKind(day) { return hijriParts(day).month === 9 ? 'ramadan' : 'sunnah'; }
function fastHint(day, hp = hijriParts(day)) {
  if (hp.month === 9) return t('fk_ramadan');
  if (hp.month === 12 && hp.day === 9) return t('pr_arafah');
  if (hp.month === 1 && (hp.day === 9 || hp.day === 10)) return t('pr_ashura');
  if ([13, 14, 15].includes(hp.day)) return t('pr_white_days');
  if (dow(day) === 1 || dow(day) === 4) return t('pr_mon_thu');
  return '';
}

// ---------------- history ----------------
function Log() {
  const { version } = useApp();
  const cfg = useCfg();
  const nav = useNavigate();
  const today = ymdIn(new Date(), cfg.tz);
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [pf, setPf] = useState('all');
  const [sf, setSf] = useState('all');
  const [data, setData] = useState(null);
  useEffect(() => { api.get(`/prayer/log?from=${from}&to=${to}`).then(setData); }, [from, to, version]);
  const days = [];
  for (let d = to; d >= from && days.length < 1000; d = addDays(d, -1)) days.push(d);
  const by = {};
  for (const r of data?.prayers || []) by[`${String(r.date).slice(0, 10)}|${r.prayer}`] = r;
  const fasts = Object.fromEntries((data?.fasts || []).map((f) => [String(f.date).slice(0, 10), f]));
  const ps = pf === 'all' ? PRAYERS : [pf];
  const now = new Date();
  // days before the first record don't count as "not recorded"
  const start = data?.first ? String(data.first).slice(0, 10) : today;
  const passed = (d, p) => d >= start && (d < today || (d === today && dayTimes(cfg, d)[p] <= now));
  const match = (r, d, p) => {
    if (!passed(d, p)) return false;
    if (sf === 'all') return true;
    if (sf === 'none') return !r;
    if (sf === 'jamaah') return !!r?.jamaah;
    if (sf === 'owed') return r?.status === 'missed' && !r.made_up_at;
    return r?.status === sf;
  };
  const stats = { total: 0, ontime: 0, late: 0, missed: 0, none: 0, jamaah: 0 };
  for (const d of days) for (const p of ps) {
    if (!passed(d, p)) continue;
    const r = by[`${d}|${p}`];
    stats.total++; if (!r) stats.none++; else { stats[r.status]++; if (r.jamaah) stats.jamaah++; }
  }
  const pct = (n) => (stats.total ? Math.round((n / stats.total) * 100) : 0);
  const shown = days.filter((d) => sf === 'all' || ps.some((p) => match(by[`${d}|${p}`], d, p)));
  const quick = (n) => { setFrom(addDays(today, -(n - 1))); setTo(today); };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card col" style={{ gap: 12 }}>
        <div className="row wrap">
          <button className="btn sm" onClick={() => quick(7)}>{t('pr_last7')}</button>
          <button className="btn sm" onClick={() => quick(30)}>{t('pr_last30')}</button>
          <button className="btn sm" onClick={() => { setFrom(today.slice(0, 8) + '01'); setTo(today); }}>{t('this_month')}</button>
          <button className="btn sm" onClick={() => quick(365)}>{t('pr_last_year')}</button>
        </div>
        <div className="grid g4">
          <Field label={t('from')}><input type="date" className="input" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
          <Field label={t('to')}><input type="date" className="input" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
          <Field label={t('pr_prayer')}><select className="input" value={pf} onChange={(e) => setPf(e.target.value)}><option value="all">{t('all')}</option>{PRAYERS.map((p) => <option key={p} value={p}>{t('pr_' + p)}</option>)}</select></Field>
          <Field label={t('status')}><select className="input" value={sf} onChange={(e) => setSf(e.target.value)}>{['all', 'ontime', 'late', 'missed', 'owed', 'none', 'jamaah'].map((s) => <option key={s} value={s}>{t('pr_f_' + s)}</option>)}</select></Field>
        </div>
      </div>
      <div className="grid g4">
        {[['ontime', '✅'], ['jamaah', '🕌'], ['late', '🕒'], ['missed', '❌'], ['none', '⬜']].map(([k, ic]) => (
          <div key={k} className={`card stat clickable${sf === k ? ' on' : ''}`} onClick={() => setSf(sf === k ? 'all' : k)}>
            <span className="label">{ic} {t('pr_f_' + k)}</span><span className="value num">{stats[k]}</span><span className="tiny muted num">{pct(stats[k])}%</span>
          </div>
        ))}
      </div>
      <div className="card">
        {!data ? <Empty text={t('loading')} /> : !shown.length ? <Empty /> : (
          <div className="pr-log">
            <div className="pr-log-row head"><span>{t('date')}</span>{ps.map((p) => <span key={p}>{t('pr_' + p)}</span>)}<span>🌙</span></div>
            {shown.map((d) => (
              <div key={d} className="pr-log-row clickable" onClick={() => nav(`/prayer?tab=today&date=${d}`)}>
                <span className="small"><b>{fdate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</b><br /><span className="tiny muted">{hijri(d, { day: 'numeric', month: 'short' })}</span></span>
                {ps.map((p) => {
                  const r = by[`${d}|${p}`];
                  const hit = sf === 'all' || match(r, d, p);
                  return <span key={p} className={`pr-cell ${r?.status || (passed(d, p) ? 'none' : 'future')}${hit ? '' : ' dim'}`} title={r ? t('pr_st_' + r.status) : ''}>{r ? (r.status === 'missed' && r.made_up_at ? '☑️' : ST_ICO[r.status]) : passed(d, p) ? '·' : ''}{r?.jamaah ? <sup>🕌</sup> : null}</span>;
                })}
                <span className="pr-cell">{fasts[d] ? (fasts[d].status === 'fasted' ? '🌙' : '✖') : ''}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------- missed / qada ----------------
function Missed() {
  const { toast, toastError, version, changed } = useApp();
  const cfg = useCfg();
  const today = ymdIn(new Date(), cfg.tz);
  const [d, setD] = useState(null);
  const [pf, setPf] = useState('all');
  const [bulk, setBulk] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const [n, setN] = useState(1);
  const load = () => api.get('/prayer/missed').then(setD);
  useEffect(() => { load(); }, [version]); // eslint-disable-line
  const owed = (d?.owed || []).filter((r) => pf === 'all' || r.prayer === pf);
  const counts = Object.fromEntries(PRAYERS.map((p) => [p, (d?.owed || []).filter((r) => r.prayer === p).length]));
  const makeup = async (ids, undo = false) => { try { await api.post('/prayer/makeup', { ids, undo }); toast(undo ? t('restored') : `✓ ${ids.length}`); load(); changed(); } catch (e) { toastError(e); } };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="grid g3">
        <div className={`card stat clickable${pf === 'all' ? ' on' : ''}`} onClick={() => setPf('all')}><span className="label">⏳ {t('pr_owed_total')}</span><span className="value num">{d?.owed.length ?? '…'}</span></div>
        <div className="card col" style={{ gap: 6, gridColumn: 'span 2' }}>
          <div className="chips">{PRAYERS.map((p) => <span key={p} className={`chip btnlike${pf === p ? ' on' : ''}`} onClick={() => setPf(pf === p ? 'all' : p)}>{t('pr_' + p)} <b className="num">{counts[p]}</b></span>)}</div>
          <div className="tiny muted">{t('pr_order_hint')}</div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3>{t('pr_owed_list')}</h3>
          <div className="row wrap">
            <button className="btn sm" onClick={() => setBulk({ from: addDays(today, -6), to: addDays(today, -1), prayers: [...PRAYERS] })}>+ {t('pr_bulk_add')}</button>
          </div>
        </div>
        {owed.length > 0 && (
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <span className="small">{t('pr_made_up_first')}</span>
            <input type="number" min="1" max={owed.length} className="input" style={{ width: 80 }} value={n} onChange={(e) => setN(e.target.value)} />
            <button className="btn sm primary" onClick={() => makeup(owed.slice(0, Math.max(1, Number(n) || 1)).map((r) => r.id))}>✓ {t('pr_mark_made_up')}</button>
          </div>
        )}
        {!d ? <Empty text={t('loading')} /> : !owed.length ? <Empty text={t('pr_no_owed')} /> : owed.slice(0, 300).map((r, i) => (
          <div key={r.id} className="tx">
            <div className="ic debt">{i + 1}</div>
            <div className="grow"><div className="main-line">{pname(r.prayer, String(r.date).slice(0, 10), t)}</div><div className="meta">{fdate(String(r.date).slice(0, 10), { weekday: 'long' })} · {hijri(String(r.date).slice(0, 10))}</div></div>
            <button className="btn sm" onClick={() => makeup([r.id])}>✓ {t('pr_prayed_qada')}</button>
          </div>
        ))}
        {owed.length > 300 && <div className="tiny muted" style={{ marginTop: 8 }}>+{owed.length - 300}</div>}
        {(d?.done || []).length > 0 && <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={() => setShowDone(!showDone)}>{showDone ? '▲' : '▼'} {t('pr_done_list')} ({d.done.length})</button>}
        {showDone && d.done.map((r) => (
          <div key={r.id} className="tx" style={{ opacity: 0.7 }}>
            <div className="ic income">✓</div>
            <div className="grow"><div className="main-line">{pname(r.prayer, String(r.date).slice(0, 10), t)} · {fdate(String(r.date).slice(0, 10))}</div><div className="meta">{t('pr_made_up')} {fdate(String(r.made_up_at).slice(0, 10))}</div></div>
            <button className="btn sm ghost" onClick={() => makeup([r.id], true)}>↶</button>
          </div>
        ))}
      </div>
      <div className="card">
        <div className="card-head"><h3>🌙 {t('pr_fasts_owed')}</h3><span className="chip num">{d?.fastsOwed.length ?? 0}</span></div>
        {!d?.fastsOwed.length ? <Empty text={t('pr_no_owed')} /> : d.fastsOwed.map((f) => (
          <div key={f.id} className="tx">
            <div className="ic debt">🌙</div>
            <div className="grow"><div className="main-line">{fdate(String(f.date).slice(0, 10), { weekday: 'long' })} · {t('fk_' + f.kind)}</div><div className="meta">{hijri(String(f.date).slice(0, 10))}{f.reason ? ` · ${f.reason}` : ''}</div></div>
            <button className="btn sm" onClick={async () => { await api.post('/fasting/makeup', { id: f.id }); load(); }}>✓ {t('pr_fast_made_up')}</button>
          </div>
        ))}
        <div className="tiny muted" style={{ marginTop: 8 }}>{t('pr_fast_qada_hint')}</div>
      </div>
      {bulk && (
        <Modal title={t('pr_bulk_add')} onClose={() => setBulk(null)} footer={<button className="btn primary" onClick={async () => {
          try { const r = await api.post('/prayer/missed/bulk', bulk); toast(`+${r.added}`); setBulk(null); load(); changed(); } catch (e) { toastError(e); }
        }}>{t('save')}</button>}>
          <div className="col" style={{ gap: 12 }}>
            <div className="notice small">{t('pr_bulk_hint')}</div>
            <div className="grid g2">
              <Field label={t('from')}><input type="date" className="input" value={bulk.from} max={today} onChange={(e) => setBulk({ ...bulk, from: e.target.value })} /></Field>
              <Field label={t('to')}><input type="date" className="input" value={bulk.to} max={today} onChange={(e) => setBulk({ ...bulk, to: e.target.value })} /></Field>
            </div>
            <div className="chips">{PRAYERS.map((p) => <span key={p} className={`chip btnlike${bulk.prayers.includes(p) ? ' on' : ''}`} onClick={() => setBulk({ ...bulk, prayers: bulk.prayers.includes(p) ? bulk.prayers.filter((x) => x !== p) : [...bulk.prayers, p] })}>{t('pr_' + p)}</span>)}</div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------------- fasting ----------------
function Fasting() {
  const { toastError, version } = useApp();
  const cfg = useCfg();
  const today = ymdIn(new Date(), cfg.tz);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [rows, setRows] = useState({});
  const [edit, setEdit] = useState(null);
  const [rv, setRv] = useState(0);
  const first = month + '-01';
  const last = addDays(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1, 12)).toISOString().slice(0, 10), -1);
  const load = () => api.get(`/prayer/log?from=${first}&to=${last}`).then((r) => setRows(Object.fromEntries(r.fasts.map((f) => [String(f.date).slice(0, 10), f]))));
  useEffect(() => { load(); }, [month, version]); // eslint-disable-line
  const shift = (n) => { const d = new Date(first + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); setMonth(d.toISOString().slice(0, 7)); };
  const firstDay = 6;
  const lead = (dow(first) - firstDay + 7) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = first; d <= last; d = addDays(d, 1)) cells.push(d);
  const wk = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'ar-EG', { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 6 + ((firstDay + i) % 7), 12))));
  const list = Object.values(rows);
  const save = async (body) => { try { await api.put('/fasting', body); setEdit(null); load(); setRv((x) => x + 1); } catch (e) { toastError(e); } };
  return (
    <div className="col" style={{ gap: 16 }}>
      <RamadanCard key={rv} today={today} onEdit={setEdit} />
      <div className="card row wrap" style={{ gap: 8 }}>
        <span className="chip">🌙 {t('pr_fasted')} <b className="num">{list.filter((f) => f.status === 'fasted').length}</b></span>
        <span className="chip">❌ {t('pr_not_fasted')} <b className="num">{list.filter((f) => f.status === 'missed').length}</b></span>
        <span className="chip">↩️ {t('fk_qada')} <b className="num">{list.filter((f) => f.status === 'fasted' && f.kind === 'qada').length}</b></span>
        <span className="chip">{t('fk_sunnah')} <b className="num">{list.filter((f) => f.status === 'fasted' && f.kind === 'sunnah').length}</b></span>
      </div>
      <div className="card">
        <div className="card-head">
          <button className="btn ghost icon" onClick={() => shift(-1)}>{document.dir === 'rtl' ? '→' : '←'}</button>
          <div style={{ textAlign: 'center' }}><h3>{new Intl.DateTimeFormat(document.documentElement.lang === 'en' ? 'en' : 'ar-EG', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(first + 'T12:00:00Z'))}</h3><div className="tiny muted">{hijri(first, { month: 'long', year: 'numeric' })} – {hijri(last, { month: 'long' })}</div></div>
          <button className="btn ghost icon" onClick={() => shift(1)}>{document.dir === 'rtl' ? '←' : '→'}</button>
        </div>
        <div className="pr-cal">
          {wk.map((w) => <div key={w} className="pr-cal-h">{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={'e' + i} />;
            const f = rows[d]; const hp = hijriParts(d);
            return (
              <button key={d} className={`pr-cal-d ${f?.status || ''}${d === today ? ' today' : ''}${hp.month === 9 ? ' ramadan' : ''}`} disabled={d > addDays(today, 60)} onClick={() => setEdit({ date: d, status: f?.status || 'fasted', kind: f?.kind || defaultKind(d), reason: f?.reason || '' , exists: !!f })}>
                <span className="num">{Number(d.slice(8))}</span>
                <span className="tiny muted num">{hp.day}</span>
                {f && <span className="pr-cal-mark">{f.status === 'fasted' ? '🌙' : '✖'}</span>}
              </button>
            );
          })}
        </div>
        <div className="tiny muted" style={{ marginTop: 8 }}>{t('pr_cal_hint')}</div>
      </div>
      {edit && (
        <Modal title={`${fdate(edit.date, { weekday: 'long' })} · ${hijri(edit.date)}`} onClose={() => setEdit(null)} footer={<>
          {edit.exists && <button className="btn danger" onClick={() => save({ date: edit.date, status: null })}>🗑 {t('delete')}</button>}
          <button className="btn primary" onClick={() => save(edit)}>{t('save')}</button>
        </>}>
          <div className="col" style={{ gap: 12 }}>
            {fastHint(edit.date) && <div className="notice small">{fastHint(edit.date)}</div>}
            <Seg big value={edit.status} onChange={(v) => setEdit({ ...edit, status: v })} options={[{ value: 'fasted', label: '✅ ' + t('pr_fasted') }, { value: 'missed', label: '❌ ' + t('pr_not_fasted') }]} />
            <Field label={t('pr_fast_kind')}><select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}>{FAST_KINDS.map((k) => <option key={k} value={k}>{t('fk_' + k)}</option>)}</select></Field>
            {edit.status === 'missed' && <Field label={t('pr_reason')}><input className="input" value={edit.reason} placeholder={t('pr_reason_ph')} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>}
          </div>
        </Modal>
      )}
    </div>
  );
}

// Ramadan at a glance: every day with imsak / iftar and its fast.
function RamadanCard({ today, onEdit }) {
  const { toast, toastError, version } = useApp();
  const cfg = useCfg();
  const [off, setOff] = useState(0);
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(() => isRamadan(today) || (hijriParts(today).month === 8));
  const rd = useMemo(() => ramadanDays(today, off), [today, off]);
  const from = rd.days[0], to = rd.days[rd.days.length - 1];
  const load = () => from && api.get(`/prayer/log?from=${from}&to=${to}`).then((r) => setRows(Object.fromEntries(r.fasts.map((f) => [String(f.date).slice(0, 10), f]))));
  useEffect(() => { load(); }, [from, version]); // eslint-disable-line
  if (!from) return null;
  const list = rows ? Object.values(rows) : [];
  const fasted = list.filter((f) => f.status === 'fasted').length;
  const missed = list.filter((f) => f.status === 'missed');
  const owed = missed.filter((f) => !f.made_up_at).length;
  const past = rd.days.filter((d) => d <= today);
  const unlogged = past.filter((d) => !rows?.[d]);
  const inIt = today >= from && today <= to;
  const dayNo = inIt ? rd.days.indexOf(today) + 1 : 0;
  const fillAll = async () => {
    try { for (const d of unlogged) await api.put('/fasting', { date: d, status: 'fasted', kind: 'ramadan' }); toast(`✓ ${unlogged.length}`); load(); } catch (e) { toastError(e); }
  };
  const quick = async (d, status_) => {
    try { const cur = rows?.[d]; await api.put('/fasting', { date: d, status: cur?.status === status_ ? null : status_, kind: 'ramadan', reason: cur?.reason || null }); load(); } catch (e) { toastError(e); }
  };
  return (
    <div className="card pr-ramadan">
      <div className="card-head">
        <button className="btn ghost icon" onClick={() => setOff(off - 1)}>{document.dir === 'rtl' ? '→' : '←'}</button>
        <div style={{ textAlign: 'center' }} className="clickable" onClick={() => setOpen(!open)}>
          <h3>🌙 {t('pr_ramadan')} {rd.year} {open ? '▴' : '▾'}</h3>
          <div className="tiny muted">{fdate(from)} – {fdate(to)}{inIt ? ` · ${t('pr_day_n').replace('{n}', dayNo)}` : today < from ? ` · ${t('pr_starts_in').replace('{n}', Math.round((new Date(from) - new Date(today)) / 86400000))}` : ''}</div>
        </div>
        <button className="btn ghost icon" disabled={off >= 1} onClick={() => setOff(off + 1)}>{document.dir === 'rtl' ? '←' : '→'}</button>
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <span className="chip">✅ {t('pr_fasted')} <b className="num">{fasted}/{rd.days.length}</b></span>
        <span className="chip">❌ {t('pr_not_fasted')} <b className="num">{missed.length}</b></span>
        {owed > 0 && <span className="chip" style={{ color: 'var(--neg)' }}>⏳ {t('pr_fasts_owed')} <b className="num">{owed}</b></span>}
        {unlogged.length > 0 && <button className="btn sm" onClick={fillAll}>✓ {t('pr_fill_fasted').replace('{n}', unlogged.length)}</button>}
      </div>
      {open && (
        <div className="pr-rm-list">
          <div className="pr-rm-row head"><span>{t('pr_day')}</span><span>{t('pr_imsak')}</span><span>{t('pr_iftar')}</span><span /></div>
          {rd.days.map((d, i) => {
            const T = dayTimes(cfg, d); const f = rows?.[d]; const fut = d > today;
            return (
              <div key={d} className={`pr-rm-row${d === today ? ' today' : ''}`}>
                <span className="small"><b className="num">{i + 1}</b> · {fdate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                <span className="num small">{hm(imsak(cfg, T), cfg.tz)}</span>
                <span className="num small">{hm(T.maghrib, cfg.tz)}</span>
                <span className="pr-acts">
                  {fut ? <span className="tiny muted">—</span> : <>
                    <button className={`pr-btn ontime${f?.status === 'fasted' ? ' on' : ''}`} onClick={() => quick(d, 'fasted')}>✅</button>
                    <button className={`pr-btn missed${f?.status === 'missed' ? ' on' : ''}`} onClick={() => quick(d, 'missed')}>❌</button>
                    {f?.status === 'missed' && <button className="pr-btn" title={t('pr_reason')} onClick={() => onEdit({ date: d, status: 'missed', kind: 'ramadan', reason: f.reason || '', exists: true })}>✎</button>}
                  </>}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---------------- qibla ----------------
function QiblaView() {
  const cfg = useCfg();
  const { saveSettings, toast } = useApp();
  const q = qibla(cfg);
  const [heading, setHeading] = useState(null);
  const [need, setNeed] = useState(typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function');
  const [err, setErr] = useState('');
  const aligned = useRef(false);
  const start = async () => {
    try {
      if (need) { const r = await DeviceOrientationEvent.requestPermission(); if (r !== 'granted') { setErr(t('pr_compass_denied')); return; } setNeed(false); }
    } catch { setErr(t('pr_compass_denied')); return; }
  };
  useEffect(() => {
    if (need) return undefined;
    const h = (e) => {
      let hd = null;
      if (typeof e.webkitCompassHeading === 'number') hd = e.webkitCompassHeading;
      else if (e.absolute && typeof e.alpha === 'number') hd = (360 - e.alpha) % 360;
      if (hd === null) return;
      const so = (window.screen?.orientation?.angle || 0);
      setHeading((hd + so + 360) % 360);
    };
    const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(evt, h, true);
    return () => window.removeEventListener(evt, h, true);
  }, [need]);
  const rel = heading === null ? q : (q - heading + 360) % 360;
  const diff = Math.min(rel, 360 - rel);
  const ok = heading !== null && diff <= 5;
  useEffect(() => { if (ok && !aligned.current) { aligned.current = true; try { navigator.vibrate?.(120); } catch { /* ignore */ } } if (!ok) aligned.current = false; }, [ok]);
  return (
    <div className="col" style={{ gap: 16, alignItems: 'center' }}>
      <div className="card col" style={{ alignItems: 'center', gap: 14, width: '100%', maxWidth: 460 }}>
        <div className="row between" style={{ width: '100%' }}>
          <span className="small">📍 {cfg.place}</span>
          <button className="btn sm" onClick={() => locate(cfg, saveSettings, { force: true }).then(() => toast('📍 ' + t('pr_loc_updated'))).catch(() => toast(t('pr_loc_failed'), 'err'))}>{t('pr_locate')}</button>
        </div>
        <div className={`compass${ok ? ' ok' : ''}`}>
          <div className="dial" style={{ transform: `rotate(${heading === null ? 0 : -heading}deg)` }}>
            {['N', 'E', 'S', 'W'].map((c, i) => <span key={c} className={`cd cd${i}`}>{t('pr_dir_' + c)}</span>)}
            <div className="qarrow" style={{ transform: `rotate(${q}deg)` }}><span>🕋</span></div>
          </div>
          <div className="needle" />
        </div>
        <div className="big num" style={{ fontSize: '1.6rem', fontWeight: 700 }}>{Math.round(q)}°</div>
        <div className="small muted" style={{ textAlign: 'center' }}>{t('pr_qibla_from_north')}</div>
        {heading === null ? (
          need ? <button className="btn primary" onClick={start}>🧭 {t('pr_compass_start')}</button> : <div className="notice small">{t('pr_compass_none')}</div>
        ) : <div className={`small ${ok ? 'pos' : ''}`} style={{ fontWeight: 600 }}>{ok ? '✅ ' + t('pr_facing') : t('pr_turn').replace('{d}', Math.round(diff))}</div>}
        {err && <div className="notice warn small">{err}</div>}
        <div className="tiny muted" style={{ textAlign: 'center' }}>{t('pr_compass_tip')}</div>
      </div>
    </div>
  );
}

// ---------------- settings ----------------
const TZS = ['Africa/Cairo', 'Asia/Riyadh', 'Asia/Dubai', 'Asia/Kuwait', 'Asia/Qatar', 'Asia/Amman', 'Europe/Istanbul', 'Europe/London', 'Europe/Berlin', 'America/New_York'];
function PrayerSettings() {
  const { saveSettings, toast, toastError } = useApp();
  const cfg = useCfg();
  const [c, setC] = useState(() => { const { _raw, ...x } = cfg; return JSON.parse(JSON.stringify(x)); });
  const [playing, setPlaying] = useState(null);
  useEffect(() => onPlaying((p) => setPlaying(p)), []);
  const n = c.notify;
  const setN = (patch) => setC({ ...c, notify: { ...n, ...patch } });
  const save = async () => { try { await saveSettings({ prayer: c }); toast(t('saved')); } catch (e) { toastError(e); } };
  const tzs = [...new Set([c.tz, Intl.DateTimeFormat().resolvedOptions().timeZone, ...TZS].filter(Boolean))];
  const preview = (m) => (playing ? stopSound() : playAdhan(m, { volume: n.volume, label: t('pr_voice') + ' ' + m }).catch(() => toast(t('pr_audio_failed'), 'err')));
  const T = dayTimes(c, ymdIn(new Date(), c.tz));
  return (
    <div className="col" style={{ gap: 16, maxWidth: 760 }}>
      <div className="card col" style={{ gap: 14 }}>
        <h3>📍 {t('pr_location')}</h3>
        <div className="row wrap">
          <button className="btn primary" onClick={async () => {
            try {
              const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { timeout: 15000 }));
              const lat = Math.round(pos.coords.latitude * 10000) / 10000, lng = Math.round(pos.coords.longitude * 10000) / 10000;
              const near = PLACES.map((p) => ({ p, d: distanceKm({ lat, lng }, { lat: p[2], lng: p[3] }) })).sort((a, b) => a.d - b.d)[0];
              setC({ ...c, lat, lng, place: near.d < 25 ? near.p[0] : `${lat.toFixed(3)}, ${lng.toFixed(3)}` });
            } catch { toast(t('pr_loc_failed'), 'err'); }
          }}>📍 {t('pr_locate')}</button>
          <select className="input" style={{ width: 'auto' }} value="" onChange={(e) => { const p = PLACES[Number(e.target.value)]; if (p) setC({ ...c, lat: p[2], lng: p[3], place: p[0] }); }}>
            <option value="">{t('pr_pick_city')}</option>{PLACES.map((p, i) => <option key={i} value={i}>{document.documentElement.lang === 'en' ? p[1] : p[0]}</option>)}
          </select>
        </div>
        <div className="grid g3">
          <Field label={t('pr_place_name')}><input className="input" value={c.place || ''} onChange={(e) => setC({ ...c, place: e.target.value })} /></Field>
          <Field label={t('pr_lat')}><input type="number" step="0.0001" className="input" value={c.lat} onChange={(e) => setC({ ...c, lat: Number(e.target.value) })} /></Field>
          <Field label={t('pr_lng')}><input type="number" step="0.0001" className="input" value={c.lng} onChange={(e) => setC({ ...c, lng: Number(e.target.value) })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={!!c.auto_location} onChange={(e) => setC({ ...c, auto_location: e.target.checked })} />{t('pr_auto_loc')}</label>
      </div>

      <div className="card col" style={{ gap: 14 }}>
        <h3>🧮 {t('pr_calc')}</h3>
        <div className="grid g2">
          <Field label={t('pr_method')}><select className="input" value={c.method} onChange={(e) => setC({ ...c, method: e.target.value })}>{METHODS.map((m) => <option key={m} value={m}>{t('pm_' + m, m)}</option>)}</select></Field>
          <Field label={t('pr_tz')}><select className="input" value={c.tz} onChange={(e) => setC({ ...c, tz: e.target.value })}>{tzs.map((z) => <option key={z}>{z}</option>)}</select></Field>
        </div>
        <Field label={t('pr_asr_method')}><Seg value={c.madhab} onChange={(v) => setC({ ...c, madhab: v })} options={[{ value: 'shafi', label: t('pr_shafi') }, { value: 'hanafi', label: t('pr_hanafi') }]} /></Field>
        <div className="small muted">{t('pr_adjust_hint')}</div>
        <div className="grid g3">
          {TIMES.map((p) => (
            <Field key={p} label={`${t('pr_' + p)} · ${hm(T[p], c.tz)}`}><input type="number" className="input" value={c.adjust[p] || 0} onChange={(e) => setC({ ...c, adjust: { ...c.adjust, [p]: Number(e.target.value) } })} /></Field>
          ))}
        </div>
      </div>

      <div className="card col" style={{ gap: 14 }}>
        <h3>🔔 {t('pr_alerts')}</h3>
        <PushControl />
        <label className="check"><input type="checkbox" checked={!!n.enabled} onChange={(e) => setN({ enabled: e.target.checked })} />{t('pr_alerts_on')}</label>
        <table className="tbl">
          <thead><tr><th>{t('pr_prayer')}</th><th>{t('pr_alert_before')}</th></tr></thead>
          <tbody>{PRAYERS.map((p) => (
            <tr key={p}>
              <td><label className="check"><input type="checkbox" checked={n.prayers[p] !== false} onChange={(e) => setN({ prayers: { ...n.prayers, [p]: e.target.checked } })} />{t('pr_' + p)}</label></td>
              <td><div className="row"><input type="number" min="0" max="180" className="input" style={{ width: 90 }} value={n.before[p] ?? 0} onChange={(e) => setN({ before: { ...n.before, [p]: Number(e.target.value) } })} /><span className="tiny muted">{t('pr_min_0_off')}</span></div></td>
            </tr>
          ))}</tbody>
        </table>
        <label className="check"><input type="checkbox" checked={!!n.at_time} onChange={(e) => setN({ at_time: e.target.checked })} />{t('pr_alert_at')}</label>
        <div className="grid g2">
          <Field label={t('pr_at_sound')}><select className="input" value={n.at_sound} onChange={(e) => setN({ at_sound: e.target.value })}>{['adhan', 'short', 'tts', 'beep', 'none'].map((s) => <option key={s} value={s}>{t('ps_' + s)}</option>)}</select></Field>
          <Field label={t('pr_before_sound')}><select className="input" value={n.before_sound} onChange={(e) => setN({ before_sound: e.target.value })}>{['tts', 'beep', 'none'].map((s) => <option key={s} value={s}>{t('ps_' + s)}</option>)}</select></Field>
        </div>
        {(n.at_sound === 'adhan' || n.at_sound === 'short') && <>
          <Field label={t('pr_muezzin')}>
            <div className="pr-voices">{Array.from({ length: MUEZZINS }, (_, i) => i + 1).map((m) => (
              <button key={m} type="button" className={`chip btnlike${n.muezzin === m ? ' on' : ''}`} onClick={() => { setN({ muezzin: m }); preview(m); }}>{playing && playing.label.endsWith(' ' + m) ? '⏹' : '▶'} {m}</button>
            ))}</div>
          </Field>
          <Field label={t('pr_fajr_muezzin')}>
            <select className="input" value={n.fajr_muezzin} onChange={(e) => setN({ fajr_muezzin: Number(e.target.value) })}>{Array.from({ length: MUEZZINS }, (_, i) => <option key={i} value={i + 1}>{t('pr_voice')} {i + 1}</option>)}</select>
          </Field>
        </>}
        <Field label={`${t('pr_volume')} · ${Math.round(n.volume * 100)}%`}><input type="range" min="0.1" max="1" step="0.05" value={n.volume} onChange={(e) => setN({ volume: Number(e.target.value) })} /></Field>
        <div className="row wrap">
          <button className="btn sm" onClick={() => speak(t('pr_say_before').replace('{m}', n.before.asr || 10).replace('{p}', t('pr_asr')), { volume: n.volume })}>🗣 {t('ps_tts')}</button>
          <button className="btn sm" onClick={() => beep({ volume: n.volume })}>🔔 {t('ps_beep')}</button>
          {playing && <button className="btn sm danger" onClick={stopSound}>⏹ {t('pr_stop')}</button>}
        </div>
        <div className="notice small">{t('pr_sound_note')}</div>
      </div>

      <div className="card col" style={{ gap: 14 }}>
        <h3>❓ {t('pr_checkin')}</h3>
        <div className="row wrap">
          <label className="check"><input type="checkbox" checked={!!n.checkin} onChange={(e) => setN({ checkin: e.target.checked })} />{t('pr_checkin_every')}</label>
          <input type="number" min="5" max="240" className="input" style={{ width: 80 }} value={n.checkin_every} onChange={(e) => setN({ checkin_every: Number(e.target.value) })} /><span className="small">{t('pr_minutes')}</span>
          <span className="small">· {t('pr_checkin_max')}</span>
          <input type="number" min="1" max="10" className="input" style={{ width: 70 }} value={n.checkin_max} onChange={(e) => setN({ checkin_max: Number(e.target.value) })} />
        </div>
        <div className="row wrap">
          <label className="check"><input type="checkbox" checked={!!n.ask_before_next} onChange={(e) => setN({ ask_before_next: e.target.checked })} />{t('pr_ask_before_next')}</label>
          <input type="number" min="5" max="120" className="input" style={{ width: 80 }} value={n.ask_before_next_min} onChange={(e) => setN({ ask_before_next_min: Number(e.target.value) })} /><span className="small">{t('pr_minutes')}</span>
        </div>
        <Field label={t('pr_checkin_sound')}><select className="input" value={n.checkin_sound || 'none'} onChange={(e) => setN({ checkin_sound: e.target.value })}>{['none', 'beep', 'tts'].map((x) => <option key={x} value={x}>{t('ps_' + x)}</option>)}</select></Field>
        <div className="tiny muted">{t('pr_checkin_hint')}</div>
        <div className="row wrap"><button className="btn sm" onClick={() => api.post('/prayer/test').then(() => toast(t('pr_test_sent'))).catch(toastError)}>🧪 {t('pr_test')}</button></div>
      </div>
      <div className="card col" style={{ gap: 14 }}>
        <h3>🌙 {t('pr_ramadan_alerts')}</h3>
        <div className="row wrap">
          <label className="check"><input type="checkbox" checked={!!c.ramadan.suhoor_alert} onChange={(e) => setC({ ...c, ramadan: { ...c.ramadan, suhoor_alert: e.target.checked } })} />{t('pr_suhoor_alert')}</label>
          <input type="number" min="5" max="180" className="input" style={{ width: 80 }} value={c.ramadan.suhoor_before} onChange={(e) => setC({ ...c, ramadan: { ...c.ramadan, suhoor_before: Number(e.target.value) } })} /><span className="small">{t('pr_min_before_fajr')}</span>
        </div>
        <label className="check"><input type="checkbox" checked={!!c.ramadan.iftar_alert} onChange={(e) => setC({ ...c, ramadan: { ...c.ramadan, iftar_alert: e.target.checked } })} />{t('pr_iftar_alert')}</label>
        <div className="row wrap"><span className="small">{t('pr_imsak_min')}</span><input type="number" min="0" max="30" className="input" style={{ width: 80 }} value={c.ramadan.imsak_min} onChange={(e) => setC({ ...c, ramadan: { ...c.ramadan, imsak_min: Number(e.target.value) } })} /><span className="small">{t('pr_minutes')}</span></div>
        <label className="check"><input type="checkbox" checked={!!c.ramadan.on_fast_days} onChange={(e) => setC({ ...c, ramadan: { ...c.ramadan, on_fast_days: e.target.checked } })} />{t('pr_on_fast_days')}</label>
      </div>
      <div className="pr-savebar"><button className="btn primary" onClick={save}>💾 {t('save')}</button></div>
    </div>
  );
}

// Compact "next prayer" card for the dashboard.
export function NextPrayerCard() {
  const { data } = useApp();
  const nav = useNavigate();
  const cfg = useMemo(() => prayerCfg(data.settings), [data.settings]);
  const now = useNow(30000);
  const st = status(cfg, now);
  if (!st.next) return null;
  return (
    <div className="card clickable row between pr-page" onClick={() => nav('/prayer')}>
      <div className="row"><span style={{ fontSize: '1.6rem' }}>🕌</span><div><div className="small muted">{t('pr_next')}</div><b>{pname(st.next.p, st.next.date, t)} · <span className="num">{hm(st.next.t, cfg.tz)}</span></b></div></div>
      <span className="chip num">⏳ {countdown(st.next.t - now).replace(/:\d\d$/, '')}</span>
    </div>
  );
}
