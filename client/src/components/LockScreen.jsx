import React, { useEffect, useRef, useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { biometricLocal, checkPinLocal, credIds, hasLocalPin, isNetErr, saveCredIds, savePinVerifier, clearOfflineData } from '../offline';

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const bioLabel = () => (isIOS() ? 'Face ID / Touch ID' : t('biometric'));

export async function unlockWithBiometric() {
  const opts = await api.post('/lock/auth/options');
  const response = await startAuthentication({ optionsJSON: opts });
  await api.post('/lock/auth/verify', { response });
}

export default function LockScreen() {
  const { refresh, setAuthed, setLocked } = useApp();
  const [local, setLocal] = useState(false); // no internet: unlock against what this device remembers
  const [st, setSt] = useState(null);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [shake, setShake] = useState(false);
  const [busy, setBusy] = useState(false); // PIN check running
  const [bioBusy, setBioBusy] = useState(false);
  const tried = useRef(false);

  const done = async () => { if (local) setLocked(false); else await refresh(); };
  const bio = async () => {
    setErr(''); setBioBusy(true);
    try { if (local) { await biometricLocal(); setLocked(false); } else { await unlockWithBiometric(); await done(); } }
    catch (e) { if (e?.name !== 'NotAllowedError' && e?.name !== 'AbortError') setErr(t(e?.data?.error || 'webauthn_failed')); }
    finally { setBioBusy(false); }
  };
  useEffect(() => {
    api.get('/lock/status').then((s) => {
      setSt(s);
      saveCredIds(s.credentials.map((c) => c.id));
      if (s.credentials.length && !tried.current) { tried.current = true; bio(); }
    }).catch((e) => {
      if (isNetErr(e)) { setLocal(true); setSt({ credentials: credIds().map((id) => ({ id })), has_pin: hasLocalPin(), pin_len: null }); }
      else setSt({ credentials: [], has_pin: true });
    });
  }, []); // eslint-disable-line

  const submitPin = async (p) => {
    setBusy(true);
    try {
      if (local) { if (await checkPinLocal(p)) { setLocked(false); return; } throw Object.assign(new Error('pin_wrong'), { data: { error: 'pin_wrong' } }); }
      await api.post('/lock/pin', { pin: p }); savePinVerifier(p); await done();
    } catch (e) {
      setShake(true); setTimeout(() => setShake(false), 400); setPin('');
      if (e.status === 401) { clearOfflineData(); setAuthed(false); return; }
      setErr(e.data?.left ? `${t('pin_wrong')} (${e.data.left})` : t(e.data?.error || 'error'));
    } finally { setBusy(false); }
  };
  const press = (d) => {
    if (busy) return;
    setErr('');
    const p = (pin + d).slice(0, 8);
    setPin(p);
    if (p.length >= 4 && st?.pin_len === p.length) submitPin(p);
  };
  // keyboard support on desktop
  useEffect(() => {
    const h = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') setPin((x) => x.slice(0, -1)); else if (e.key === 'Enter' && pin.length >= 4) submitPin(pin); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); clearOfflineData(); setAuthed(false); };

  return (
    <div className="lock-wrap">
      <div className="lock-card">
        <img src="/icon.svg" alt="" width="64" height="64" style={{ borderRadius: 16 }} />
        <div><h2 style={{ margin: 0 }}>🔒 {t('app_locked')}</h2><div className="muted small">{t('unlock_hint')}</div>{local && <div className="tiny muted">📴 {t('offline_mode')}</div>}</div>
        {st?.credentials?.length > 0 && <button className="btn primary bio-btn" disabled={bioBusy} onClick={bio}>🙂 {t('unlock_with')} {bioLabel()}</button>}
        {st?.has_pin && <>
          <div className={`pin-dots ${shake ? 'shake' : ''}`}>{Array.from({ length: Math.max(4, pin.length) }).map((_, i) => <span key={i} className={i < pin.length ? 'on' : ''} />)}</div>
          <div className="pin-pad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => press(d)}>{d}</button>)}
            <button className="ghost" onClick={() => setPin(pin.slice(0, -1))}>⌫</button>
            <button onClick={() => press('0')}>0</button>
            <button className="ghost" disabled={pin.length < 4 || busy} onClick={() => submitPin(pin)}>✓</button>
          </div>
        </>}
        {err && <div className="neg small">{err}</div>}
        <button className="btn ghost sm" onClick={logout}>{t('forgot_pin')}</button>
      </div>
    </div>
  );
}
