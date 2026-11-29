import React, { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, todayStr, nowTimeStr } from '../util';
import { Modal, Field, NumInput, Empty, Seg } from './ui';

// Credit-card panel on the wallet page: limit, statement, due date, bonus wallet, statement matching, cycle report.
export default function CreditCard({ w }) {
  const { data, maps, openTx, changed, toast, toastError, version } = useApp();
  const c = data.cards?.[w.id] || {};
  const cur = w.currency;
  const [redeem, setRedeem] = useState(null);
  const [rec, setRec] = useState(false);
  const pay = (amount) => openTx({ type: 'transfer', to_wallet_id: w.id, wallet_id: data.wallets.find((x) => !x.archived && x.type !== 'credit_card')?.id || null, amount: amount || '', notes: `${t('cc_payment')} · ${w.name}` });
  const doRedeem = async () => {
    try {
      let cat = data.categories.find((x) => /كاش ?باك|cash ?back/i.test(x.name));
      if (!cat) cat = await api.post('/categories', { name: t('cc_cashback'), kind: 'income' });
      await api.post('/transactions', { type: 'income', is_cashback: 1, income_target: 'wallet', wallet_id: w.id, amount: Number(redeem.amount), date: todayStr(), time: nowTimeStr(), category_id: cat?.id || null, notes: `${t('cc_cashback')} · ${w.name}` });
      setRedeem(null); toast(t('saved')); changed();
    } catch (e) { toastError(e); }
  };
  const pct = c.limit ? Math.min(100, Math.round((c.used / c.limit) * 100)) : null;
  return (
    <>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('cc_used')}</span><span className="value num neg">{money(c.used || 0, cur)}</span>{pct !== null && <div className="cc-bar"><span style={{ width: pct + '%', background: pct > 80 ? 'var(--neg)' : 'var(--accent)' }} /></div>}</div>
        {c.limit ? <div className="card stat"><span className="label">{t('cc_available')}</span><span className="value num pos">{money(c.available || 0, cur)}</span><span className="tiny muted">{t('cc_limit')}: {money(c.limit, cur)}</span></div> : null}
        {c.due_date && <div className={`card stat${c.overdue ? ' cc-overdue' : ''}`}><span className="label">{c.overdue ? '⚠️ ' + t('cc_overdue') : t('cc_due')}</span><span className="value num">{money(c.due || 0, cur)}</span><span className="tiny muted">{t('cc_until')} {fdate(c.due_date)}{c.min_due ? ` · ${t('cc_min')}: ${money(c.min_due, cur)}` : ''}</span></div>}
        {c.statement_date && <div className="card stat"><span className="label">{t('cc_cycle')}</span><span className="value num">{money(c.cycle_spend || 0, cur)}</span><span className="tiny muted">{t('cc_next_stmt')}: {fdate(c.next_statement)}{c.unbilled ? ` · ${t('cc_unbilled')}: ${money(c.unbilled, cur)}` : ''}</span></div>}
        {c.spend_limit ? <div className="card stat"><span className="label">{t('cc_spend_limit')}</span><span className={`value num ${c.spend_pct >= 100 ? 'neg' : c.spend_pct >= 80 ? 'warn' : ''}`}>{c.spend_pct}%</span><span className="tiny muted">{money(c.month_spend, cur)} / {money(c.spend_limit, cur)}</span></div> : null}
        {(Number(w.bonus_per) > 0 || c.bonus_earned > 0) && <div className="card stat"><span className="label">🎁 {t('cc_bonus')}</span><span className="value num pos">{money(c.bonus_balance || 0, cur)}</span><span className="tiny muted">{t('cc_bonus_rule')}: {money(Number(w.bonus_value || 0), cur)} / {money(Number(w.bonus_per || 0), cur)}{c.bonus_expiring > 0 ? <span className="warn"> · {money(c.bonus_expiring, cur)} {t('cc_expires')} {fdate(c.bonus_expiring_date)}</span> : null}</span></div>}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <button className="btn primary" onClick={() => pay(c.due || '')}>💳 {t('cc_pay')}{c.due ? ` ${money(c.due, cur)}` : ''}</button>
        {c.min_due > 0 && <button className="btn" onClick={() => pay(c.min_due)}>{t('cc_pay_min')}</button>}
        {c.bonus_balance > 0 && <button className="btn" onClick={() => setRedeem({ amount: String(c.bonus_balance) })}>🎁 {t('cc_redeem')}</button>}
        <button className={`btn ${rec ? 'primary' : ''}`} onClick={() => setRec(!rec)}>✅ {t('cc_reconcile')}</button>
      </div>
      {rec && <Reconcile w={w} c={c} version={version} />}
      <CycleReport w={w} c={c} />
      {redeem && (
        <Modal title={'🎁 ' + t('cc_redeem')} onClose={() => setRedeem(null)} footer={<><button className="btn" onClick={() => setRedeem(null)}>{t('cancel')}</button><button className="btn primary" disabled={!(Number(redeem.amount) > 0) || Number(redeem.amount) > (c.bonus_balance || 0) + 0.001} onClick={doRedeem}>{t('save')}</button></>}>
          <div className="small muted">{t('cc_redeem_hint')}</div>
          <Field label={`${t('amount')} (${t('cc_max')} ${money(c.bonus_balance, cur)})`}><NumInput value={redeem.amount} onChange={(v) => setRedeem({ amount: v })} /></Field>
        </Modal>
      )}
    </>
  );
}

function Reconcile({ w, c, version }) {
  const { maps, toastError } = useApp();
  const [rows, setRows] = useState(null);
  const [from, setFrom] = useState(c.statement_date ? prevMonth(c.statement_date) : '');
  const [to, setTo] = useState(c.statement_date || todayStr());
  const [only, setOnly] = useState('all');
  useEffect(() => { api.get('/transactions' + qs({ wallet_id: w.id, from: from || undefined, to, limit: 2000, order: 'asc' })).then((r) => setRows(r.items)).catch(toastError); }, [w.id, from, to, version]); // eslint-disable-line
  const toggle = async (x) => {
    const v = !x.reconciled;
    setRows((rs) => rs.map((r) => (r.id === x.id ? { ...r, reconciled: v ? 1 : 0 } : r)));
    try { await api.post('/transactions/reconcile', { ids: [x.id], value: v }); } catch (e) { toastError(e); }
  };
  const all = async (v) => { const ids = (rows || []).map((r) => r.id); setRows((rs) => rs.map((r) => ({ ...r, reconciled: v ? 1 : 0 }))); await api.post('/transactions/reconcile', { ids, value: v }).catch(toastError); };
  const sign = (x) => (['income'].includes(x.type) || x.to_wallet_id === w.id ? 1 : -1);
  const list = (rows || []).filter((x) => only === 'all' || (only === 'open' ? !x.reconciled : x.reconciled));
  const sum = (arr) => arr.reduce((a, x) => a + Number(x.amount) * sign(x), 0);
  const done = (rows || []).filter((x) => x.reconciled), open = (rows || []).filter((x) => !x.reconciled);
  return (
    <div className="card">
      <div className="card-head row between wrap"><h3>✅ {t('cc_reconcile')}</h3>
        <div className="row wrap" style={{ gap: 6 }}><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div></div>
      <div className="tiny muted" style={{ marginBottom: 8 }}>{t('cc_reconcile_hint')}</div>
      <div className="row wrap between" style={{ gap: 8, marginBottom: 8 }}>
        <Seg value={only} onChange={setOnly} options={[{ value: 'all', label: t('all') }, { value: 'open', label: `${t('cc_unmatched')} (${open.length})` }, { value: 'done', label: `${t('cc_matched')} (${done.length})` }]} />
        <div className="small">{t('cc_matched')}: <b className="num">{money(sum(done), w.currency)}</b> · {t('cc_unmatched')}: <b className="num">{money(sum(open), w.currency)}</b></div>
      </div>
      {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty /> : (
        <div className="rec-list">
          {list.map((x) => (
            <label key={x.id} className={`rec-row${x.reconciled ? ' on' : ''}`}>
              <input type="checkbox" checked={!!x.reconciled} onChange={() => toggle(x)} />
              <span className="nowrap small">{fdate(x.date)}</span>
              <span className="grow">{maps.merchants?.[x.merchant_id]?.name || x.notes || maps.categories[x.category_id]?.name || t('t_' + x.type)}</span>
              <span className={`num ${sign(x) < 0 ? 'neg' : 'pos'}`}>{money(Number(x.amount) * sign(x), w.currency)}</span>
            </label>
          ))}
        </div>
      )}
      <div className="row" style={{ gap: 8, marginTop: 8 }}><button className="btn sm" onClick={() => all(true)}>{t('cc_mark_all')}</button><button className="btn sm ghost" onClick={() => all(false)}>{t('cc_clear_all')}</button></div>
    </div>
  );
}
const prevMonth = (d) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(Date.UTC(y, m - 2, dd + 1)); return x.toISOString().slice(0, 10); };

function CycleReport({ w, c }) {
  const { maps, toastError, version } = useApp();
  const [rows, setRows] = useState(null);
  const [by, setBy] = useState('category');
  const from = c.statement_date ? prevMonth(c.statement_date) : todayStr().slice(0, 8) + '01';
  const [range, setRange] = useState('current');
  const f = range === 'current' ? (c.statement_date ? addDay(c.statement_date) : from) : from;
  const tt = range === 'current' ? todayStr() : (c.statement_date || todayStr());
  useEffect(() => { api.get('/transactions' + qs({ wallet_id: w.id, type: 'expense', from: f, to: tt, limit: 5000 })).then((r) => setRows(r.items)).catch(toastError); }, [w.id, f, tt, version]); // eslint-disable-line
  const groups = {};
  for (const x of rows || []) {
    const k = by === 'category' ? (maps.categories[x.category_id]?.name || t('uncategorized')) : (maps.merchants?.[x.merchant_id]?.name || t('cc_no_merchant'));
    groups[k] = (groups[k] || 0) + Number(x.amount);
  }
  const list = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  const total = list.reduce((a, [, v]) => a + v, 0);
  return (
    <div className="card">
      <div className="card-head row between wrap"><h3>📊 {t('cc_report')}</h3>
        <div className="row wrap" style={{ gap: 6 }}>
          {c.statement_date && <Seg value={range} onChange={setRange} options={[{ value: 'current', label: t('cc_this_cycle') }, { value: 'last', label: t('cc_last_stmt') }]} />}
          <Seg value={by} onChange={setBy} options={[{ value: 'category', label: t('category') }, { value: 'merchant', label: t('merchant') }]} />
        </div>
      </div>
      <div className="tiny muted">{fdate(f)} → {fdate(tt)} · {t('total')}: <b className="num">{money(total, w.currency)}</b></div>
      {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty /> : list.map(([k, v]) => (
        <div key={k} className="bar-row"><span className="grow">{k}</span><span className="bar"><span style={{ width: Math.round((v / total) * 100) + '%' }} /></span><span className="num">{money(v, w.currency)}</span></div>
      ))}
    </div>
  );
}
const addDay = (d) => new Date(Date.parse(d) + 86400000).toISOString().slice(0, 10);
