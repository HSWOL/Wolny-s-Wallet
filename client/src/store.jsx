import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';
import { setLang, t } from './i18n';
import { cacheBoot, cachedBoot, flushQueue, isNetErr, queue } from './offline';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
let undoRef = null;
// 'deleted' toast with an Undo button (everything goes to the trash first, so it can be restored)
export const undoToast = (entity, id) => undoRef && undoRef(entity, id);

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
  const [locked, setLocked] = useState(false);
  const [offline, setOffline] = useState(false);
  const [queued, setQueued] = useState(() => queue().length);
  const firstLoad = useRef(true);
  const [toasts, setToasts] = useState([]);
  const [txModal, setTxModal] = useState(null);
  const [version, setVersion] = useState(0); // bump to make lists refetch
  const [lang, setLangState] = useState(() => { try { return localStorage.getItem('ww_lang') || 'ar'; } catch { return 'ar'; } });
  const loadingRef = useRef(false);
  setLang(lang);

  const toast = useCallback((msg, kind = 'ok', action = null) => {
    const id = Math.random();
    setToasts((x) => [...x, { id, msg, kind, action }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), action ? 7000 : 3200);
  }, []);
  const dropToast = (id) => setToasts((x) => x.filter((y) => y.id !== id));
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
      if (firstLoad.current && d.settings.lock?.privacy_on_open) { try { localStorage.setItem('hide_amounts', '1'); } catch { /* ignore */ } }
      firstLoad.current = false;
      try { localStorage.setItem('ww_lock', d.settings.lock?.enabled ? JSON.stringify({ t: d.settings.lock.timeout_min || 5 }) : ''); } catch { /* ignore */ }
      setData(d);
      setLocked(false);
      setOffline(false);
      cacheBoot(d);
      if (queue().length) flushQueue().then((r) => { if (r.sent) { toast(`☁️ ${t('queue_uploaded')}: ${r.sent}`); setVersion((v) => v + 1); refreshRef.current && refreshRef.current(); } });
      setAuthed(true);
      if (d.settings.language && d.settings.language !== lang) { applyLang(d.settings.language); setLangState(d.settings.language); }
      applyTheme(d.settings.theme || 'system');
    } catch (e) {
      if (isNetErr(e)) {
        const c = cachedBoot();
        setOffline(true);
        if (c) { setData((d) => d || c); setAuthed(true); if (c.settings?.lock?.enabled && firstLoad.current) setLocked(true); firstLoad.current = false; }
        else if (authed === null) setAuthed(false);
      } else if (e.status === 423) { setLocked(true); setAuthed(true); }
      else if (e.status === 401) setAuthed(false);
      else if (authed === null) setAuthed(false);
    } finally {
      loadingRef.current = false;
    }
  }, [lang, authed]);

  const refreshRef = useRef(null);
  refreshRef.current = refresh;
  const changed = useCallback(async () => { setVersion((v) => v + 1); await refresh(); }, [refresh]);

  useEffect(() => { refresh(); }, []); // eslint-disable-line
  useEffect(() => {
    const flush = () => queue().length && flushQueue().then((r) => { if (r.sent) { toast(`☁️ ${t('queue_uploaded')}: ${r.sent}`); setVersion((v) => v + 1); loadingRef.current = false; refreshRef.current && refreshRef.current(); } });
    const on = () => { setOffline(false); flush(); refreshRef.current && refreshRef.current(); };
    const timer = setInterval(() => navigator.onLine && flush(), 60000);
    const off = () => setOffline(true);
    const qh = () => setQueued(queue().length);
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('ww-queue', qh);
    return () => { clearInterval(timer); window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('ww-queue', qh); };
  }, []);
  useEffect(() => {
    const h = () => setAuthed(false);
    const hl = () => setLocked(true);
    window.addEventListener('ww-unauthorized', h);
    window.addEventListener('ww-locked', hl);
    return () => { window.removeEventListener('ww-unauthorized', h); window.removeEventListener('ww-locked', hl); };
  }, []);
  // lock again after N minutes in the background; cover the screen in the app switcher
  useEffect(() => {
    let hiddenAt = 0;
    const h = () => {
      let cfg = null; try { cfg = JSON.parse(localStorage.getItem('ww_lock') || 'null'); } catch { /* ignore */ }
      if (!cfg) { document.documentElement.classList.remove('ww-cover'); return; }
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); document.documentElement.classList.add('ww-cover'); return; }
      document.documentElement.classList.remove('ww-cover');
      if (hiddenAt && Date.now() - hiddenAt > cfg.t * 60000) {
        api.post('/lock/now').catch(() => {});
        try { if (data?.settings?.lock?.privacy_on_open) localStorage.setItem('hide_amounts', '1'); } catch { /* ignore */ }
        setLocked(true);
      }
    };
    document.addEventListener('visibilitychange', h);
    window.addEventListener('pagehide', () => { if (localStorage.getItem('ww_lock')) document.documentElement.classList.add('ww-cover'); });
    return () => document.removeEventListener('visibilitychange', h);
  }, [data]);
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
    return { wallets: m(data.wallets), people: m(data.people), categories: m(data.categories), investments: m(data.investments), tags: m(data.tags), payment_methods: m(data.payment_methods || []), savings: m(data.savings || []), merchants: m(data.merchants || []) };
  }, [data]);

  undoRef = (entity, id) => toast(Array.isArray(id) ? `${t('deleted')} · ${id.length}` : t('deleted'), 'ok', { label: '↶ ' + t('undo'), fn: async () => {
    try { await api.post('/trash/restore', Array.isArray(id) ? { entity, ids: id } : { entity, id }); toast(t('restored')); await changed(); } catch (e) { toastError(e); }
  } });
  const value = {
    data, maps, authed, setAuthed, locked, setLocked, offline, queued, refresh, changed, version, lang, toast, toastError, saveSettings,
    openTx: (prefill = {}) => setTxModal({ prefill }),
    editTx: (id) => setTxModal({ id }),
    txModal, closeTx: () => setTxModal(null),
    base: data?.settings?.base_currency || 'EGP',
  };
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toast-wrap">{toasts.map((x) => <div key={x.id} className={`toast ${x.kind === 'err' ? 'err' : ''}`}><span>{x.msg}</span>{x.action && <button className="toast-act" onClick={() => { dropToast(x.id); x.action.fn(); }}>{x.action.label}</button>}</div>)}</div>
    </Ctx.Provider>
  );
}
