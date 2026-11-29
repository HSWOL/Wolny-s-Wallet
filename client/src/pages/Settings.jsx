import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { FEATURES, feat } from '../features';
import { useApp, undoToast } from '../store';
import { Field, Seg, EntitySelect, CategorySelect, Empty } from '../components/ui';
import EntityForm from '../components/EntityForm';
import { fdatetime } from '../util';
import { startRegistration } from '@simplewebauthn/browser';
import { bioLabel } from '../components/LockScreen';
import StatementOptions, { stmtOpts } from '../components/StatementOptions';
import { sendWhatsApp } from '../share';

const TABS = ['general', 'features', 'currencies', 'tags', 'payment_methods', 'codes', 'dashboard', 'notifications', 'security', 'backup'];

export default function Settings() {
  const { tab = 'general' } = useParams();
  const nav = useNavigate();
  return (
    <>
      <div className="page-head"><h1>⚙️ {t('settings')}</h1></div>
      <div className="tabs">{TABS.map((x) => <button key={x} className={tab === x ? 'on' : ''} onClick={() => nav('/settings/' + x)}>{t('s_' + x)}</button>)}</div>
      {tab === 'general' && <General />}
      {tab === 'features' && <FeaturesSettings />}
      {tab === 'currencies' && <Currencies />}
      {tab === 'tags' && <Tags />}
      {tab === 'payment_methods' && <PaymentMethods />}
      {tab === 'codes' && <CodesSettings />}
      {tab === 'dashboard' && <DashboardSettings />}
      {tab === 'notifications' && <NotificationSettings />}
      {tab === 'security' && <Security />}
      {tab === 'backup' && <div className="col" style={{ gap: 16 }}><GoogleDrive /><Backup /></div>}
    </>
  );
}

function SaveBar({ onSave }) { return <div className="row end" style={{ marginTop: 16 }}><button className="btn primary" onClick={onSave}>{t('save')}</button></div>; }

function General() {
  const { data, saveSettings, toast } = useApp();
  const s = data.settings;
  const [dupDays, setDupDays] = useState(s.duplicates?.window_days ?? 3);
  const [inv, setInv] = useState(s.invoice_name || '');
  return (
    <div className="card col" style={{ gap: 16, maxWidth: 640 }}>
      <Field label={t('language')}><Seg value={s.language} onChange={(v) => saveSettings({ language: v })} options={[{ value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} /></Field>
      <Field label={t('theme')}><Seg value={s.theme || 'system'} onChange={(v) => saveSettings({ theme: v })} options={['light', 'dark', 'system'].map((x) => ({ value: x, label: t('th_' + x) }))} /></Field>
      <Field label={t('dup_window')}><div className="row"><input type="number" min="0" className="input" style={{ width: 100 }} value={dupDays} onChange={(e) => setDupDays(e.target.value)} /><button className="btn" onClick={async () => { await saveSettings({ duplicates: { window_days: Number(dupDays) } }); toast(t('saved')); }}>{t('save')}</button></div></Field>
      <Field label={t('invoice_name_general')}><div className="row"><input className="input" style={{ flex: 1 }} value={inv} placeholder={t('app_name')} onChange={(e) => setInv(e.target.value)} /><button className="btn" onClick={async () => { await saveSettings({ invoice_name: inv }); toast(t('saved')); }}>{t('save')}</button></div><div className="tiny muted">{t('invoice_name_hint')}</div></Field>
      {feat(s, 'credit_cards') && <Field label={t('cc_mode')}>
        <select className="input" value={s.credit_card_mode || 'debt'} onChange={async (e) => { await saveSettings({ credit_card_mode: e.target.value }); toast(t('saved')); }}>
          {['debt', 'negative', 'available', 'ignore'].map((m) => <option key={m} value={m}>{t('ccm_' + m)}</option>)}
        </select>
        <div className="tiny muted">{t('ccm_hint_' + (s.credit_card_mode || 'debt'))}</div>
      </Field>}
      <Field label={t('stmt_defaults')}><StatementOptions value={stmtOpts(s)} onChange={(v) => saveSettings({ statement_options: v })} /></Field>
      <InstallHint />
    </div>
  );
}

function FeaturesSettings() {
  const { data, saveSettings, toast, toastError } = useApp();
  const cur = data.settings.features || {};
  const toggle = async (k, on) => { try { await saveSettings({ features: { ...cur, [k]: on } }); toast(t('saved')); } catch (e) { toastError(e); } };
  return (
    <div className="card col" style={{ gap: 4, maxWidth: 720 }}>
      <div className="small muted" style={{ marginBottom: 6 }}>{t('features_hint')}</div>
      {FEATURES.map((f) => (
        <label key={f.key} className="row between" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', cursor: 'pointer', gap: 12 }}>
          <span><b>{f.icon} {t('ft_' + f.key)}</b><div className="tiny muted">{t('ft_' + f.key + '_d')}</div></span>
          <span className={`switch ${feat(data.settings, f.key) ? 'on' : ''}`}><input type="checkbox" checked={feat(data.settings, f.key)} onChange={(e) => toggle(f.key, e.target.checked)} /><i /></span>
        </label>
      ))}
    </div>
  );
}

function InstallHint() {
  const [evt, setEvt] = useState(null);
  useEffect(() => { const h = (e) => { e.preventDefault(); setEvt(e); }; window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h); }, []);
  if (!evt) return null;
  return <button className="btn" onClick={() => evt.prompt()}>📲 {t('install_app')}</button>;
}

function Currencies() {
  const { data, saveSettings, toast } = useApp();
  const s = data.settings;
  const [multi, setMulti] = useState(!!s.multi_currency);
  const [base, setBase] = useState(s.base_currency);
  const [list, setList] = useState(s.currencies || []);
  const save = async () => { await saveSettings({ multi_currency: multi, base_currency: base, currencies: list.filter((c) => c.code) }); toast(t('saved')); };
  return (
    <div className="card col" style={{ gap: 14, maxWidth: 640 }}>
      <label className="check"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />{t('multi_currency')}</label>
      <Field label={t('base_currency')}><select className="input" value={base} onChange={(e) => setBase(e.target.value)}>{list.map((c) => <option key={c.code}>{c.code}</option>)}</select></Field>
      {multi && (
        <>
          <table className="tbl"><thead><tr><th>{t('currency')}</th><th>{t('rate')} ({base})</th><th></th></tr></thead>
            <tbody>{list.map((c, i) => (
              <tr key={i}>
                <td><input className="input" style={{ direction: 'ltr' }} value={c.code} onChange={(e) => { const l = [...list]; l[i] = { ...c, code: e.target.value.toUpperCase() }; setList(l); }} /></td>
                <td><input type="number" className="input" disabled={c.code === base} value={c.code === base ? 1 : c.rate} onChange={(e) => { const l = [...list]; l[i] = { ...c, rate: Number(e.target.value) }; setList(l); }} /></td>
                <td>{c.code !== base && <button className="btn sm ghost" onClick={() => setList(list.filter((_, j) => j !== i))}>✕</button>}</td>
              </tr>
            ))}</tbody></table>
          <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => setList([...list, { code: '', rate: 1 }])}>+ {t('add_currency')}</button>
        </>
      )}
      <SaveBar onSave={save} />
    </div>
  );
}

function Tags() {
  const { data, changed, toast } = useApp();
  const nav = useNavigate();
  const [form, setForm] = useState(null);
  const del = async (tg) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/tags/' + tg.id); undoToast('tags', Number(tg.id)); changed(); };
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <div className="row between" style={{ marginBottom: 10 }}><div className="small muted">{t('tags_hint')}</div><button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button></div>
      {!data.tags.length ? <Empty /> : data.tags.map((tg) => (
        <div key={tg.id} className="tx" onClick={() => nav('/tags/' + tg.id)}>
          <span className="dot" style={{ background: tg.color || 'var(--accent)', width: 12, height: 12 }} />
          <div className="grow"><div className="main-line">{tg.name}</div><div className="meta">{tg.tx_count} {t('transactions')}</div></div>
          <button className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setForm(tg); }}>✎</button>
          <button className="btn sm ghost danger" onClick={(e) => { e.stopPropagation(); del(tg); }}>🗑</button>
        </div>
      ))}
      {form && <EntityForm entity="tags" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </div>
  );
}

function CodesSettings() {
  const { data, saveSettings, toast } = useApp();
  const [c, setC] = useState({ commission_pct: 10, default_amount: 0, ...(data.settings.codes || {}) });
  const save = async () => { await saveSettings({ codes: { ...c, commission_pct: Number(c.commission_pct), default_amount: Number(c.default_amount) } }); toast(t('saved')); };
  return (
    <div className="card col" style={{ gap: 14, maxWidth: 640 }}>
      <div className="small muted">{t('codes_hint')}</div>
      <div className="grid g2">
        <Field label={t('commission_pct')}><input type="number" className="input" value={c.commission_pct} onChange={(e) => setC({ ...c, commission_pct: e.target.value })} /></Field>
        <Field label={t('default_code_amount')}><input type="number" className="input" value={c.default_amount} onChange={(e) => setC({ ...c, default_amount: e.target.value })} /></Field>
        <Field label={t('codes_company')}><EntitySelect items={data.people} value={c.company_person_id} onChange={(v) => setC({ ...c, company_person_id: v })} /></Field>
        <Field label={t('codes_investment')}><EntitySelect items={data.investments} value={c.investment_id} onChange={(v) => setC({ ...c, investment_id: v })} emptyLabel={t('none')} /></Field>
        <Field label={t('codes_income_cat')}><CategorySelect kind="income" value={c.income_category_id} onChange={(v) => setC({ ...c, income_category_id: v })} /></Field>
      </div>
      <SaveBar onSave={save} />
      <div className="nav-sep" />
      <Marketers />
    </div>
  );
}

function Marketers() {
  const { data, changed, toast } = useApp();
  const [form, setForm] = useState(null);
  const del = async (m) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/marketers/' + m.id); undoToast('marketers', Number(m.id)); changed(); };
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row between"><h3>{t('marketers')}</h3><button className="btn primary sm" onClick={() => setForm({})}>+ {t('add')}</button></div>
      <div className="small muted">{t('marketers_hint')}</div>
      {!data.marketers.length ? <Empty /> : data.marketers.map((m) => (
        <div key={m.id} className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', opacity: m.active ? 1 : 0.5 }}>
          <span><b>{m.name}</b>{m.phone && <span className="tiny muted num"> · {m.phone}</span>}{!m.active && <span className="tiny muted"> · {t('closed')}</span>}</span>
          <span className="row" style={{ gap: 2 }}><button className="btn sm ghost" onClick={() => setForm(m)}>✎</button><button className="btn sm ghost danger" onClick={() => del(m)}>🗑</button></span>
        </div>
      ))}
      {form && <EntityForm entity="marketers" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </div>
  );
}

function PaymentMethods() {
  const { data, changed, toast, toastError } = useApp();
  const [form, setForm] = useState(null);
  const list = data.payment_methods || [];
  const del = async (m) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/payment_methods/' + m.id); undoToast('payment_methods', Number(m.id)); changed(); };
  const move = async (i, d) => {
    const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    try { await Promise.all(a.map((m, k) => api.put('/payment_methods/' + m.id, { ...m, sort: k }))); changed(); } catch (e) { toastError(e); }
  };
  return (
    <div className="card col" style={{ gap: 8 }}>
      <div className="row between"><h3>{t('payment_methods')}</h3><button className="btn primary sm" onClick={() => setForm({})}>+ {t('add')}</button></div>
      <div className="small muted">{t('payment_methods_hint')}</div>
      {!list.length ? <Empty /> : list.map((m, i) => (
        <div key={m.id} className="row between" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', opacity: m.active ? 1 : 0.5 }}>
          <span>💳 <b>{m.name}</b>{!m.active && <span className="tiny muted"> · {t('closed')}</span>}</span>
          <span className="row" style={{ gap: 2 }}>
            <button className="btn sm ghost" disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
            <button className="btn sm ghost" disabled={i === list.length - 1} onClick={() => move(i, 1)}>▼</button>
            <button className="btn sm ghost" onClick={() => setForm(m)}>✎</button>
            <button className="btn sm ghost danger" onClick={() => del(m)}>🗑</button>
          </span>
        </div>
      ))}
      {form && <EntityForm entity="payment_methods" item={form.id ? form : null} preset={form.id ? undefined : { sort: list.length }} onClose={() => setForm(null)} />}
    </div>
  );
}

function DashboardSettings() {
  const { data, saveSettings, toast } = useApp();
  const d = data.settings.dashboard || {};
  const [cfg, setCfg] = useState({ include_investments: false, include_receivables: false, include_payables: false, ...d, wallets: d.wallets === 'all' || !d.wallets ? [] : d.wallets });
  const save = async () => { await saveSettings({ dashboard: { ...cfg, wallets: cfg.wallets.length ? cfg.wallets : 'all' } }); toast(t('saved')); };
  const toggleW = (id) => setCfg({ ...cfg, wallets: cfg.wallets.includes(id) ? cfg.wallets.filter((x) => x !== id) : [...cfg.wallets, id] });
  return (
    <div className="col" style={{ gap: 16 }}>
    <div className="card col" style={{ gap: 14, maxWidth: 640 }}>
      <div className="small muted">{t('dashboard_hint')}</div>
      <Field label={t('include_wallets')}>
        <div className="chips">{data.wallets.map((w) => <span key={w.id} className={`chip btnlike ${cfg.wallets.includes(w.id) ? 'on' : ''}`} onClick={() => toggleW(w.id)}><span className="dot" style={{ background: w.color || 'var(--accent)' }} />{w.name}</span>)}</div>
        <span className="tiny muted">{t('all_wallets_hint')}</span>
      </Field>
      <label className="check"><input type="checkbox" checked={!!cfg.include_investments} onChange={(e) => setCfg({ ...cfg, include_investments: e.target.checked })} />{t('include_investments')}</label>
      <label className="check"><input type="checkbox" checked={!!cfg.include_savings} onChange={(e) => setCfg({ ...cfg, include_savings: e.target.checked })} />{t('include_savings')}</label>
      <label className="check"><input type="checkbox" checked={!!cfg.include_receivables} onChange={(e) => setCfg({ ...cfg, include_receivables: e.target.checked })} />{t('include_receivables')}</label>
      <label className="check"><input type="checkbox" checked={!!cfg.include_payables} onChange={(e) => setCfg({ ...cfg, include_payables: e.target.checked })} />{t('include_payables')}</label>
      <SaveBar onSave={save} />
    </div>
    <Shortcuts />
    </div>
  );
}

function Shortcuts() {
  const { data, toast } = useApp();
  const origin = window.location.origin;
  const list = [['🧾', t('t_expense'), '/?add=expense'], ['💵', t('t_income'), '/?add=income'], ['🤝', t('r_debts'), '/?add=lend'], ['🏦', t('ts_save_in'), '/?add=save_in'], ...(data.settings.favorites || []).map((f) => ['⭐', f.name, `/?fav=${f.id}`])];
  const copy = async (u) => { try { await navigator.clipboard.writeText(u); toast(t('copied')); } catch { window.prompt('', u); } };
  return (
    <div className="card col" style={{ gap: 12, maxWidth: 640 }}>
      <h3>📲 {t('shortcuts')}</h3>
      <div className="small muted">{t('shortcuts_hint')}</div>
      {list.map(([ico, name, path]) => (
        <div key={path} className="row between small"><span>{ico} {name}</span><button className="btn sm" onClick={() => copy(origin + path)}>⧉ {t('copy_link')}</button></div>
      ))}
    </div>
  );
}

function urlB64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

export function PushControl() {
  const { toast, toastError } = useApp();
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [on, setOn] = useState(false);
  useEffect(() => { if (supported) navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setOn(!!s)).catch(() => {}); }, [supported]);
  if (!supported) return <div className="notice warn small">{t('push_unsupported')}</div>;
  const enable = async () => {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;
      const { key } = await api.get('/push/key');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
      await api.post('/push/subscribe', sub.toJSON());
      setOn(true); toast(t('push_on'));
    } catch (e) { toastError(e); }
  };
  return (
    <div className="row wrap">
      {on ? <span className="pos small">{t('push_on')}</span> : <button className="btn primary" onClick={enable}>🔔 {t('enable_push')}</button>}
      {on && <button className="btn" onClick={() => api.post('/push/test')}>{t('test_push')}</button>}
    </div>
  );
}

function NotificationSettings() {
  const { data, saveSettings, toast } = useApp();
  const [n, setN] = useState({ ...(data.settings.notifications || {}) });
  const tog = (k, label, extra) => (
    <div className="row between wrap" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
      <label className="check"><input type="checkbox" checked={n[k] !== false} onChange={(e) => setN({ ...n, [k]: e.target.checked })} />{t(label)}</label>
      {extra}
    </div>
  );
  const numIn = (k, label, w = 80) => <span className="row small"><span className="muted">{t(label)}</span><input type="number" className="input" style={{ width: w }} value={n[k] ?? ''} onChange={(e) => setN({ ...n, [k]: Number(e.target.value) })} /></span>;
  const save = async () => { await saveSettings({ notifications: n }); toast(t('saved')); };
  return (
    <div className="card col" style={{ gap: 6, maxWidth: 720 }}>
      <PushControl />
      <div className="section-title">{t('s_notifications')}</div>
      {tog('push_enabled', 'push_enabled')}
      <div className="row wrap" style={{ gap: 18, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
        {numIn('repeat_hours', 'repeat_hours')}
        <span className="row small"><span className="muted">{t('quiet_hours')}</span>
          <input type="number" min="0" max="23" className="input" style={{ width: 64 }} value={n.quiet_start ?? 23} onChange={(e) => setN({ ...n, quiet_start: Number(e.target.value) })} /> →
          <input type="number" min="0" max="23" className="input" style={{ width: 64 }} value={n.quiet_end ?? 8} onChange={(e) => setN({ ...n, quiet_end: Number(e.target.value) })} /></span>
      </div>
      {tog('recurring_due', 'n_recurring_due')}
      {tog('recurring_overdue', 'n_recurring_overdue')}
      {tog('debt_due', 'n_debt_due', numIn('debt_due_days_before', 'n_debt_days'))}
      {tog('low_balance', 'n_low_balance')}
      {tog('budget_exceeded', 'n_budget', numIn('budget_warn_pct', 'n_budget_pct'))}
      {feat(data.settings, 'credit_cards') && tog('credit_cards', 'n_credit_cards')}
      {feat(data.settings, 'unusual') && tog('unusual_spend', 'n_unusual', numIn('unusual_pct', 'n_unusual_pct'))}
      {feat(data.settings, 'zakat') && tog('zakat', 'n_zakat')}
      {feat(data.settings, 'warranty') && tog('warranty', 'n_warranty')}
      {tog('duplicates', 'n_duplicates')}
      {tog('pending_codes', 'n_codes', numIn('pending_codes_days', 'n_codes_days'))}
      {tog('code_expiry', 'n_code_expiry', numIn('code_expiry_days', 'n_code_expiry_days'))}
      {tog('weekly_summary', 'n_weekly')}
      {tog('monthly_summary', 'n_monthly')}
      {tog('backup_reminder', 'n_backup', numIn('backup_every_days', 'n_backup_days'))}
      {tog('certificate', 'n_certificate', numIn('certificate_days', 'n_cert_days'))}
      {tog('goal_deadline', 'n_goal')}
      <div className="small muted" style={{ marginTop: 8 }}>{t('per_item_hint')}</div>
      <SaveBar onSave={save} />
    </div>
  );
}

function Security() {
  const { data, toast, toastError, refresh } = useApp();
  const [f, setF] = useState({ username: data.user.username, current: '', password: '' });
  const save = async () => {
    try { await api.post('/auth/password', f); toast(t('saved')); setF({ ...f, current: '', password: '' }); refresh(); } catch (e) { toastError(e); }
  };
  return (
    <div className="col" style={{ gap: 16 }}>
    <AppLock />
    <div className="card col" style={{ gap: 14, maxWidth: 480 }}>
      <h3>{t('change_password')}</h3>
      <Field label={t('username')}><input className="input" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></Field>
      <Field label={t('new_password')}><input type="password" className="input" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <Field label={t('current_password')}><input type="password" className="input" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
      <SaveBar onSave={save} />
    </div>
    </div>
  );
}

function AppLock() {
  const { toast, toastError, refresh } = useApp();
  const [st, setSt] = useState(null);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/lock/status').then(setSt).catch(toastError);
  useEffect(() => { load(); }, []); // eslint-disable-line
  if (!st) return null;
  const supported = !!window.PublicKeyCredential;
  const cfg = async (patch) => { try { await api.put('/lock/config', patch); await load(); refresh(); toast(t('saved')); } catch (e) { toastError(e); } };
  const savePin = async () => { try { await api.put('/lock/pin', { pin }); setPin(''); await load(); toast(t('saved')); } catch (e) { toastError(e); } };
  const addBio = async () => {
    setBusy(true);
    try {
      const opts = await api.post('/lock/register/options');
      const response = await startRegistration({ optionsJSON: opts });
      const name = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Device';
      await api.post('/lock/register/verify', { response, name });
      await load(); toast(t('saved'));
    } catch (e) { if (e?.name !== 'NotAllowedError') toastError(e); } finally { setBusy(false); }
  };
  const delCred = async (id) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/lock/credentials/' + encodeURIComponent(id)); load(); };
  return (
    <div className="card col" style={{ gap: 14, maxWidth: 480 }}>
      <h3>🔒 {t('app_lock')}</h3>
      <div className="small muted">{t('app_lock_hint')}</div>
      <Field label={st.has_pin ? t('change_pin') : t('set_pin')}>
        <div className="row" style={{ gap: 8 }}>
          <input className="input" type="password" inputMode="numeric" pattern="[0-9]*" maxLength={8} autoComplete="off" placeholder="••••" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
          <button className="btn" disabled={pin.length < 4} onClick={savePin}>{t('save')}</button>
        </div>
      </Field>
      <label className="check"><input type="checkbox" checked={!!st.enabled} disabled={!st.has_pin} onChange={(e) => cfg({ enabled: e.target.checked })} />{t('lock_enable')}{!st.has_pin && <span className="tiny muted"> ({t('pin_required')})</span>}</label>
      <Field label={t('lock_after')}>
        <select className="input" value={st.timeout_min} onChange={(e) => cfg({ timeout_min: Number(e.target.value) })}>
          {[1, 5, 15, 30, 60].map((m) => <option key={m} value={m}>{m} {t('minutes')}</option>)}
        </select>
      </Field>
      <label className="check"><input type="checkbox" checked={!!st.privacy_on_open} onChange={(e) => cfg({ privacy_on_open: e.target.checked })} />🙈 {t('privacy_on_open')}</label>
      <div className="col" style={{ gap: 8 }}>
        <b className="small">{bioLabel()}</b>
        {st.credentials.map((c) => <div key={c.id} className="row between small"><span>✅ {c.name} <span className="muted">· {fdatetime(c.created_at)}</span></span><button className="btn sm ghost" onClick={() => delCred(c.id)}>✕</button></div>)}
        {supported ? <button className="btn" disabled={busy || !st.has_pin} onClick={addBio}>+ {t('add_biometric')} ({t('this_device')})</button> : <div className="tiny muted">{t('bio_unsupported')}</div>}
        <div className="tiny muted">{t('bio_hint')}</div>
      </div>
    </div>
  );
}

function Backup() {
  const { toast, toastError, changed } = useApp();
  const [withImages, setWithImages] = useState(false);
  const restore = async (file) => {
    if (!file || !window.confirm(t('restore_warn'))) return;
    try { const data = JSON.parse(await file.text()); await api.post('/restore', data); toast(t('restored')); changed(); } catch (e) { toastError(e); }
  };
  return (
    <div className="card col" style={{ gap: 14, maxWidth: 560 }}>
      <label className="check"><input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} />{t('backup_with_images')}</label>
      <a className="btn primary" style={{ alignSelf: 'flex-start' }} href={`/api/backup${withImages ? '?attachments=1' : ''}`} download>💾 {t('backup_download')}</a>
      <div className="nav-sep" />
      <label className="btn" style={{ alignSelf: 'flex-start' }}>📂 {t('restore')}<input type="file" accept="application/json,.json" hidden onChange={(e) => restore(e.target.files[0])} /></label>
      <div className="notice warn small">{t('restore_warn')}</div>
    </div>
  );
}

function GoogleDrive() {
  const { toast, toastError } = useApp();
  const [st, setSt] = useState(null);
  const [cid, setCid] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const load = () => api.get('/gdrive').then((r) => { setSt(r); setCid(r.client_id || ''); setShowSetup(!r.configured); }).catch(toastError);
  useEffect(() => {
    load();
    const g = new URLSearchParams(window.location.search).get('gdrive');
    if (g) { if (g === 'ok') toast(t('gd_connected_ok')); else toast(t('gd_connect_failed') + ': ' + g, 'err'); window.history.replaceState(null, '', window.location.pathname); }
  }, []); // eslint-disable-line
  const put = async (body) => { try { setSt(await api.put('/gdrive', body)); toast(t('saved')); } catch (e) { toastError(e); } };
  const runReport = async () => { setBusy(true); try { const r = await api.post('/gdrive/report'); toast(t('gd_done') + ' ' + r.file); load(); } catch (e) { toastError(e); load(); } finally { setBusy(false); } };
  const sendReport = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/report/daily.pdf', { credentials: 'same-origin' });
      if (!res.ok) throw new Error(res.status === 423 ? 'locked' : 'HTTP ' + res.status);
      const file = new File([await res.blob()], `${t('rep_title')}-${new Date().toISOString().slice(0, 10)}.pdf`.replace(/[\\/:*?"<>|\s]+/g, '-'), { type: 'application/pdf' });
      if ((await sendWhatsApp(file, { text: file.name })) === 'fallback') toast(t('inv_attach_hint'));
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const run = async () => { setBusy(true); try { const r = await api.post('/gdrive/run'); toast(t('gd_done') + ' ' + r.file); load(); } catch (e) { toastError(e); load(); } finally { setBusy(false); } };
  if (!st) return null;
  return (
    <div className="card col" style={{ gap: 12, maxWidth: 560 }}>
      <div className="row between"><h3>☁️ {t('gd_title')}</h3>{st.connected && <span className="chip pos">✓ {st.email || t('gd_connected')}</span>}</div>
      <div className="small muted">{t('gd_hint')}</div>
      {st.connected ? (
        <>
          <label className="check"><input type="checkbox" checked={st.enabled} onChange={(e) => put({ enabled: e.target.checked })} />{t('gd_daily')}</label>
          <div className="grid g2 keep">
            <Field label={t('gd_hour')}><select className="input" value={st.hour} onChange={(e) => put({ hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></Field>
            <Field label={t('gd_keep')}><select className="input" value={st.keep} onChange={(e) => put({ keep: Number(e.target.value) })}>{[7, 14, 30, 60, 90, 180, 365].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
          </div>
          {st.last_run && <div className={`small ${st.last_status === 'ok' ? 'pos' : 'neg'}`}>{t('gd_last')}: {fdatetime(st.last_run)} · {st.last_status === 'ok' ? `✓ ${st.last_file}` : st.last_status}</div>}
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={run}>☁️ {busy ? t('loading') : t('gd_now')}</button>
            <button className="btn ghost danger" onClick={async () => { if (window.confirm(t('gd_disconnect') + '?')) { await api.post('/gdrive/disconnect'); load(); } }}>{t('gd_disconnect')}</button>
          </div>
          <div className="card flat col" style={{ gap: 10, padding: 12 }}>
            <b>📄 {t('rep_title')}</b>
            <div className="small muted">{t('rep_hint')}</div>
            <label className="check"><input type="checkbox" checked={st.report_enabled} onChange={(e) => put({ report_enabled: e.target.checked })} />{t('rep_daily')}</label>
            <div className="grid g2 keep">
              <Field label={t('gd_hour')}><select className="input" value={st.report_hour} onChange={(e) => put({ report_hour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select></Field>
              <Field label={t('gd_keep')}><select className="input" value={st.report_keep} onChange={(e) => put({ report_keep: Number(e.target.value) })}>{[7, 14, 30, 60, 90, 180, 365].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
            </div>
            {st.report_last_run && <div className={`small ${st.report_last_status === 'ok' ? 'pos' : 'neg'}`}>{t('gd_last')}: {fdatetime(st.report_last_run)} · {st.report_last_status === 'ok' ? `✓ ${st.report_last_file}` : st.report_last_status}</div>}
            <div className="row wrap">
              <button className="btn" disabled={busy} onClick={runReport}>☁️ {t('rep_now')}</button>
              <a className="btn ghost" href="/api/report/daily.pdf" target="_blank" rel="noreferrer">👁 {t('rep_preview')}</a>
              <button className="btn" disabled={busy} onClick={sendReport}>🟢 {t('send_whatsapp')}</button>
            </div>
          </div>
        </>
      ) : st.configured && !showSetup ? (
        <div className="row">
          <a className="btn primary" href="/api/gdrive/connect">🔗 {t('gd_connect')}</a>
          <button className="btn ghost sm" onClick={() => setShowSetup(true)}>{t('gd_edit_keys')}</button>
        </div>
      ) : null}
      {(!st.connected && showSetup) && (
        <div className="col" style={{ gap: 10 }}>
          <ol className="small" style={{ paddingInlineStart: 18, margin: 0, lineHeight: 1.9 }}>
            <li>{t('gd_s1')} <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">console.cloud.google.com</a></li>
            <li>{t('gd_s2')} <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noreferrer">Google Drive API</a></li>
            <li>{t('gd_s3')} <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">OAuth consent screen</a></li>
            <li>{t('gd_s4')} <a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">Clients → Create client</a></li>
            <li>{t('gd_s5')}<div className="row" style={{ gap: 6, marginTop: 4 }}><code style={{ direction: 'ltr', overflowWrap: 'anywhere', background: 'var(--surface-2)', padding: '4px 8px', borderRadius: 8 }}>{st.redirect_uri}</code><button className="btn sm" onClick={() => { navigator.clipboard?.writeText(st.redirect_uri); toast(t('copied')); }}>{t('copy')}</button></div></li>
            <li>{t('gd_s6')}</li>
          </ol>
          <Field label="Client ID"><input className="input" style={{ direction: 'ltr' }} value={cid} onChange={(e) => setCid(e.target.value)} /></Field>
          <Field label="Client secret"><input className="input" style={{ direction: 'ltr' }} type="password" placeholder={st.configured ? '••••••••' : ''} value={secret} onChange={(e) => setSecret(e.target.value)} /></Field>
          <div className="row">
            <button className="btn primary" disabled={!cid || (!secret && !st.configured)} onClick={async () => { await put({ client_id: cid, client_secret: secret }); setSecret(''); setShowSetup(false); load(); }}>{t('save')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
