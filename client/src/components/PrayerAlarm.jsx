// While the app is open: plays the adhan / spoken alerts on time and asks "did you pray?".
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { prayerCfg, upcomingEvents, alertSound, onPlaying, stopSound, pname, addDays, ymdIn, unlockAudio } from '../prayer';

const played = new Set();
try { for (const k of JSON.parse(sessionStorage.getItem('pr_played') || '[]')) played.add(k); } catch { /* ignore */ }
const remember = (k) => { played.add(k); try { sessionStorage.setItem('pr_played', JSON.stringify([...played].slice(-60))); } catch { /* ignore */ } };

export default function PrayerAlarm() {
  const { data, version, changed } = useApp();
  const nav = useNavigate();
  const cfg = useMemo(() => prayerCfg(data.settings), [data.settings]);
  const [logged, setLogged] = useState(new Set());
  const [fastDays, setFastDays] = useState(new Set());
  const [playing, setPlaying] = useState(null);
  const [ask, setAsk] = useState(null);
  const [tick, setTick] = useState(0);
  const timer = useRef(null);

  useEffect(() => { unlockAudio(); return onPlaying(setPlaying); }, []);
  const loadLogged = () => {
    const today = ymdIn(new Date(), cfg.tz);
    api.get(`/prayer/log?from=${addDays(today, -1)}&to=${addDays(today, 1)}`).then((r) => {
      setLogged(new Set(r.prayers.map((x) => `${String(x.date).slice(0, 10)}|${x.prayer}`)));
      setFastDays(new Set(r.fasts.filter((f) => f.status === 'fasted').map((f) => String(f.date).slice(0, 10))));
    }).catch(() => {});
  };
  useEffect(() => { loadLogged(); }, [version, cfg.tz]); // eslint-disable-line
  useEffect(() => {
    const h = (e) => { if (e.data?.type === 'prayer-logged') { setAsk(null); changed(); } };
    navigator.serviceWorker?.addEventListener('message', h);
    const v = () => document.visibilityState === 'visible' && setTick((x) => x + 1);
    document.addEventListener('visibilitychange', v);
    return () => { navigator.serviceWorker?.removeEventListener('message', h); document.removeEventListener('visibilitychange', v); };
  }, [changed]);

  useEffect(() => {
    clearTimeout(timer.current);
    const now = Date.now();
    const evs = upcomingEvents(cfg, logged, now, fastDays);
    // an alert that came due in the last 3 minutes (e.g. the tab was asleep) still plays
    for (const e of evs) {
      const key = `${e.kind}-${e.d}-${e.p}-${e.k || 0}`;
      if (e.at <= now && now - e.at < 3 * 60000 && !played.has(key)) {
        remember(key);
        alertSound(cfg, e.kind, e.p, e.d, t, e.mins);
        if (e.kind === 'checkin' || e.kind === 'ask') setAsk(e);
      }
    }
    const next = evs.find((e) => e.at > now);
    if (next) timer.current = setTimeout(() => setTick((x) => x + 1), Math.min(next.at - now + 200, 30 * 60000));
    return () => clearTimeout(timer.current);
  }, [cfg, logged, fastDays, tick]);

  const mark = async (jamaah) => {
    const e = ask; setAsk(null);
    try { await api.put('/prayer/log', { date: e.d, prayer: e.p, status: 'ontime', jamaah }); loadLogged(); changed(); } catch { nav(`/prayer?ask=${e.p}&date=${e.d}`); }
  };
  if (!playing && !ask) return null;
  return (
    <div className="pr-float">
      {playing && <div className="pr-float-card"><span>🔊 {playing.label}</span><button className="btn sm" onClick={stopSound}>⏹ {t('pr_stop')}</button></div>}
      {ask && !logged.has(`${ask.d}|${ask.p}`) && (
        <div className="pr-float-card col" style={{ alignItems: 'stretch' }}>
          <b>🕌 {t('pr_q_prayed').replace('{p}', pname(ask.p, ask.d, t))}</b>
          <div className="row wrap">
            <button className="btn sm primary" onClick={() => mark(0)}>✅ {t('pr_prayed')}</button>
            <button className="btn sm" onClick={() => mark(1)}>🕌 {t('pr_jamaah')}</button>
            <button className="btn sm ghost" onClick={() => setAsk(null)}>{t('pr_not_yet')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
