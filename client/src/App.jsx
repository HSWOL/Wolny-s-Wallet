import React, { useEffect, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp, applyTheme, applyLang } from './store';
import { t } from './i18n';
import { api } from './api';
import TxForm from './components/TxForm';
import Login from './pages/Login';
import LockScreen from './components/LockScreen';
import { favPrefill } from './components/Favorites';
import { feat } from './features';
import Warranties from './pages/Warranties';
import Installments from './pages/Installments';
import { clearOfflineData } from './offline';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import { Wallets, WalletDetail } from './pages/Wallets';
import { People, PersonDetail, PersonStatement } from './pages/People';
import { CategoryDetail } from './pages/Categories';
import CategoriesList from './pages/CategoriesList';
import { Investments, InvestmentDetail } from './pages/Investments';
import { Savings, SavingDetail } from './pages/Savings';
import { TagDetail } from './pages/Tags';
import { Merchants, MerchantDetail } from './pages/Merchants';
import { Forecast, Zakat } from './pages/Insights';
import Recurring from './pages/Recurring';
import Codes, { MarketerStatement } from './pages/Codes';
import Duplicates from './pages/Duplicates';
import Reports from './pages/Reports';
import Goals from './pages/Goals';
import Notifications from './pages/Notifications';
import Settings from './pages/Settings';
import Trash from './pages/Trash';
import Audit from './pages/Audit';
import Prayer from './pages/Prayer';
import PrayerAlarm from './components/PrayerAlarm';

const NAV = [
  { to: '/', ico: '🏠', key: 'dashboard', end: true },
  { to: '/transactions', ico: '🧾', key: 'transactions' },
  { to: '/wallets', ico: '👛', key: 'wallets' },
  { to: '/people', ico: '🤝', key: 'people' },
  { to: '/investments', ico: '📈', key: 'investments' },
  { to: '/savings', ico: '🏦', key: 'savings' },
  { to: '/codes', ico: '🔢', key: 'codes', badge: 'codes', soft: true },
  { to: '/categories', ico: '🗂️', key: 'categories' },
  { to: '/merchants', ico: '🏪', key: 'merchants', feat: 'merchants' },
  { to: '/recurring', ico: '🔁', key: 'recurring', badge: 'recurring' },
  { to: '/installments', ico: '🧾', key: 'installments', feat: 'installments' },
  { to: '/duplicates', ico: '👯', key: 'duplicates', badge: 'duplicates' },
  { to: '/reports', ico: '📊', key: 'reports' },
  { to: '/goals', ico: '🎯', key: 'goals' },
  { to: '/forecast', ico: '🔮', key: 'forecast', feat: 'forecast' },
  { to: '/zakat', ico: '🌙', key: 'zakat', feat: 'zakat' },
  { to: '/warranties', ico: '🛡️', key: 'warranties', feat: 'warranty' },
  'sep',
  { to: '/prayer', ico: '🕌', key: 'prayer', feat: 'prayer' },
  'sep',
  { to: '/notifications', ico: '🔔', key: 'notifications', badge: 'notifications' },
  { to: '/settings', ico: '⚙️', key: 'settings' },
  { to: '/trash', ico: '🗑️', key: 'trash' },
  { to: '/audit', ico: '🕘', key: 'audit' },
];

function Sidebar({ open, onNav }) {
  const { data, setAuthed } = useApp();
  const b = data?.badges || {};
  const logout = async () => { await api.post('/auth/logout').catch(() => {}); clearOfflineData(); setAuthed(false); };
  return (
    <aside className={`sidebar ${open ? 'open' : ''}`}>
      <div className="brand"><img src="/icon.svg" alt="" />{t('app_name')}</div>
      {NAV.filter((n) => n === 'sep' || !n.feat || feat(data?.settings, n.feat)).map((n, i) => n === 'sep' ? <div key={i} className="nav-sep" /> : (
        <NavLink key={n.to} to={n.to} end={n.end} className="nav-link" onClick={onNav}>
          <span className="ico">{n.ico}</span>{t(n.key)}
          {n.badge && b[n.badge] > 0 && <span className={`badge ${n.soft ? 'soft' : ''}`}>{b[n.badge]}</span>}
        </NavLink>
      ))}
      <div style={{ flex: 1 }} />
      <button className="nav-link btn ghost" style={{ justifyContent: 'flex-start' }} onClick={logout}><span className="ico">🚪</span>{t('logout')}</button>
    </aside>
  );
}

function Topbar({ onMenu }) {
  const { data, saveSettings, lang } = useApp();
  const nav = useNavigate();
  const loc = useLocation();
  const [q, setQ] = useState('');
  const theme = data.settings.theme || 'system';
  const nextTheme = { system: 'light', light: 'dark', dark: 'system' }[theme];
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('hide_amounts') === '1'; } catch { return false; } });
  useEffect(() => {
    document.documentElement.classList.toggle('privacy', hidden);
    try { localStorage.setItem('hide_amounts', hidden ? '1' : '0'); } catch { /* ignore */ }
  }, [hidden]);
  return (
    <header className="topbar">
      <button className="btn ghost icon show-m" onClick={onMenu} aria-label="menu">☰</button>
      {loc.pathname !== '/' && <button className="btn ghost icon back-btn" title={t('back')} aria-label={t('back')} onClick={() => (window.history.state?.idx > 0 ? nav(-1) : nav('/'))}>{lang === 'ar' ? '→' : '←'}</button>}
      <form className="search" onSubmit={(e) => { e.preventDefault(); nav('/transactions?q=' + encodeURIComponent(q)); }}>
        <input className="input" placeholder={t('search_ph')} value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      <button className={`btn ghost icon${hidden ? ' on' : ''}`} title={hidden ? t('show_amounts') : t('hide_amounts')} aria-pressed={hidden} onClick={() => setHidden(!hidden)}>{hidden ? '🙈' : '👁️'}</button>
      <button className="btn ghost icon" title={t('theme')} onClick={() => saveSettings({ theme: nextTheme })}>{theme === 'dark' ? '🌙' : theme === 'light' ? '☀️' : '🌓'}</button>
      <button className="btn ghost sm" onClick={() => saveSettings({ language: lang === 'ar' ? 'en' : 'ar' })}>{lang === 'ar' ? 'EN' : 'ع'}</button>
      <NavLink to="/notifications" className="btn ghost icon" style={{ position: 'relative' }}>🔔{data.badges.notifications > 0 && <span className="badge" style={{ position: 'absolute', top: -2, insetInlineEnd: -4 }}>{data.badges.notifications}</span>}</NavLink>
    </header>
  );
}

export default function App() {
  const { authed, locked, data, openTx, txModal, refresh, offline, queued } = useApp();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const [sp, setSp] = useSearchParams();
  useEffect(() => { setMenu(false); }, [loc.pathname]);
  useEffect(() => {
    if (!data) return;
    const add = sp.get('add'), fav = sp.get('fav');
    if (!add && !fav) return;
    if (fav) { const f = (data.settings.favorites || []).find((x) => String(x.id) === fav); if (f) openTx(favPrefill(f)); }
    else if (add === 'voice' || add === 'sms') openTx({ _auto: add });
    else if (add === 'card') { const c = data.wallets.find((w) => w.type === 'credit_card' && !w.archived); const c2 = data.cards?.[c?.id]; openTx(c ? { type: 'transfer', to_wallet_id: c.id, wallet_id: data.wallets.find((w) => !w.archived && w.type !== 'credit_card')?.id || null, amount: c2?.due || '', notes: `${t('cc_payment')} · ${c.name}` } : { type: 'transfer' }); }
    else openTx(add === '1' ? {} : { type: add });
    sp.delete('add'); sp.delete('fav'); setSp(sp, { replace: true });
  }, [data]); // eslint-disable-line
  useEffect(() => {
    const h = () => document.visibilityState === 'visible' && authed && !locked && refresh();
    document.addEventListener('visibilitychange', h);
    return () => document.removeEventListener('visibilitychange', h);
  }, [authed, locked, refresh]);

  if (authed === null) return <div className="login-wrap"><div className="muted">{t('loading')}</div></div>;
  if (!authed) return <Login />;
  if (locked) return <LockScreen />;
  if (!data) return <div className="login-wrap"><div className="muted">{t('loading')}</div></div>;
  const printView = loc.pathname.endsWith('/statement');
  if (printView) return <Routes><Route path="/people/:id/statement" element={<PersonStatement />} /><Route path="/marketers/:id/statement" element={<MarketerStatement />} /></Routes>;

  return (
    <div className="app">
      <Sidebar open={menu} onNav={() => setMenu(false)} />
      {menu && <div className="backdrop" onClick={() => setMenu(false)} />}
      <div className="main">
        {(offline || queued > 0) && <div className={`offline-bar ${offline ? '' : 'sync'}`}>{offline ? `📴 ${t('offline_mode')}` : `☁️ ${t('syncing')}`}{queued > 0 && ` · ${queued} ${t('queued_tx')}`}</div>}
        <Topbar onMenu={() => setMenu(true)} />
        <main className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/wallets" element={<Wallets />} />
            <Route path="/wallets/:id" element={<WalletDetail />} />
            <Route path="/people" element={<People />} />
            <Route path="/people/:id" element={<PersonDetail />} />
            <Route path="/categories" element={<CategoriesList />} />
            <Route path="/categories/:id" element={<CategoryDetail />} />
            <Route path="/investments" element={<Investments />} />
            <Route path="/investments/:id" element={<InvestmentDetail />} />
            <Route path="/savings" element={<Savings />} />
            <Route path="/savings/:id" element={<SavingDetail />} />
            <Route path="/tags/:id" element={<TagDetail />} />
            <Route path="/merchants" element={<Merchants />} />
            <Route path="/merchants/:id" element={<MerchantDetail />} />
            <Route path="/forecast" element={<Forecast />} />
            <Route path="/zakat" element={<Zakat />} />
            <Route path="/warranties" element={<Warranties />} />
            <Route path="/installments" element={<Installments />} />
            <Route path="/recurring" element={<Recurring />} />
            <Route path="/codes" element={<Codes />} />
            <Route path="/duplicates" element={<Duplicates />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/goals" element={<Goals />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/:tab" element={<Settings />} />
            <Route path="/trash" element={<Trash />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="/prayer" element={<Prayer />} />
            <Route path="*" element={<Dashboard />} />
          </Routes>
        </main>
      </div>
      <button className="fab" onClick={() => openTx()} aria-label={t('add_tx')}>+</button>
      <nav className="bottom-nav">
        <NavLink to="/" end><span className="ico">🏠</span>{t('dashboard')}</NavLink>
        <NavLink to="/transactions"><span className="ico">🧾</span>{t('transactions')}</NavLink>
        <NavLink to="/codes"><span className="ico">🔢</span>{t('codes')}</NavLink>
        <NavLink to="/people"><span className="ico">🤝</span>{t("people_short")}</NavLink>
        <button onClick={() => setMenu(true)}><span className="ico">☰</span>{t('more')}</button>
      </nav>
      {txModal && <TxForm />}
      {feat(data?.settings, 'prayer') && <PrayerAlarm />}
    </div>
  );
}
