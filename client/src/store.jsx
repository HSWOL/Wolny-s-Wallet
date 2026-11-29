import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { setLang, t } from './i18n';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  try { localStorage.setItem('ww_theme', theme); } catch {}
}
export function applyLang(lang) {
  setLang(lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  try { localStorage.setItem('ww_lang', lang); } catch {}
}

export function AppProvider({ children }) {
  const [data, setData] = useState(null);
  const [authed, setAuthed] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [txModal, setTxModal] = useState(null);
  const [version, setVersion] = useState(0); // bump to make lists refetch
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('ww_lang') || 'ar'; } catch { return 'ar'; } });
  const loadingRef = useRef(false);
  setLang(lang);

  const toast = useCallback((msg, kind = 'ok') => {
    const id = Math.random();
    setToasts((x) => [...x, { id, msg, kind }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 3200);
  }, []);
  const toastError = useCallback((e) => {
    const key = e?.data?.error || e?.message;
    toast(t(key, t('error') + (key ? ` (${key})` : '')), 'err');
  }, [toast]);

  const refresh = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const d = await api.get('/bootstrap');
      window.__baseCurrency = d.settings.base_currency;
      setData(d);
      setAuthed(true);
      if (d.settings.language && d.settings.language !== lang) { applyLang(d.settings.language); setLangState(d.settings.language); }
      applyTheme(d.settings.theme || 'system');
    } catch (e) {
      if (e.status === 401) setAuthed(false);
      else if (authed === null) setAuthed(false);
    } finally {
      loadingRef.current = false;
    }
  }, [lang, authed]);

  const changed = useCallback(async () => { setVersion((v) => v + 1); await refresh(); }, [refresh]);

  useEffect(() => { refresh(); }, []); // eslint-disable-line
  useEffect(() => {
    const h = () => setAuthed(false);
    window.addEventListener('ww-unauthorized', h);
    return () => window.removeEventListener('ww-unauthorized', h);
  }, []);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const h = () => data && data.settings.theme === 'system' && applyTheme('system');
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [data]);

  const saveSettings = useCallback(async (patch) => {
    const s = await api.put('/settings', patch);
    if (patch.language) { applyLang(patch.language); setLangState(patch.language); }
    if (patch.theme) applyTheme(patch.theme);
    setData((d) => ({ ...d, settings: s }));
    window.__baseCurrency = s.base_currency;
    setVersion((v) => v + 1);
    return s;
  }, []);

  const maps = useMemo(() => {
    if (!data) return {};
    const m = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
    return { wallets: m(data.wallets), people: m(data.people), categories: m(data.categories), investments: m(data.investments), tags: m(data.tags), payment_methods: m(data.payment_methods || []), savings: m(data.savings || []) };
  }, [data]);

  const value = {
    data, maps, authed, setAuthed, refresh, changed, version, lang, toast, toastError, saveSettings,
    openTx: (prefill = {}) => setTxModal({ prefill }),
    editTx: (id) => setTxModal({ id }),
    txModal, closeTx: () => setTxModal(null),
    base: data?.settings?.base_currency || 'EGP',
  };
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toast-wrap">{toasts.map((x) => <div key={x.id} className={`toast ${x.kind === 'err' ? 'err' : ''}`}>{x.msg}</div>)}</div>
    </Ctx.Provider>
  );
}
