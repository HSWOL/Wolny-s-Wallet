import React, { useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, applyLang } from '../store';

export default function Login() {
  const { refresh, lang } = useApp();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api.post('/auth/login', { username: u, password: p }); await refresh(); }
    catch (ex) { setErr(t(ex.data?.error || 'error')); } finally { setBusy(false); }
  };
  return (
    <div className="login-wrap">
      <form className="card login-card col" style={{ gap: 14, padding: 26 }} onSubmit={submit}>
        <div className="row between">
          <img src="/icon.svg" alt="" width="52" height="52" style={{ borderRadius: 14 }} />
          <button type="button" className="btn ghost sm" onClick={() => { applyLang(lang === 'ar' ? 'en' : 'ar'); location.reload(); }}>{lang === 'ar' ? 'English' : 'عربي'}</button>
        </div>
        <div><h1>{t('app_name')}</h1><div className="muted small">{t('login_sub')}</div></div>
        <label className="field"><span>{t('username')}</span><input className="input" autoComplete="username" value={u} onChange={(e) => setU(e.target.value)} autoFocus /></label>
        <label className="field"><span>{t('password')}</span><input className="input" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} /></label>
        {err && <div className="neg small">{err}</div>}
        <button className="btn primary" disabled={busy}>{t('login')}</button>
      </form>
    </div>
  );
}
