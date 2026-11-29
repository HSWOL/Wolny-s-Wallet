import React, { useEffect, useMemo, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { fdate, ftime, money, periodRange } from '../util';
import InvoiceModal from './InvoiceModal';
import AssetInvoiceModal from './AssetInvoiceModal';
import { Modal, WalletSelect, CategorySelect, EntitySelect } from './ui';

function dayLabel(d) {
  const today = new Date(); const iso = (x) => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const y = new Date(today); y.setDate(y.getDate() - 1);
  const wd = new Date(d + 'T00:00:00').toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'ar-EG', { weekday: 'long' });
  const name = d === iso(today) ? t('today') : d === iso(y) ? t('yesterday') : wd;
  return { name, date: fdate(d) };
}
function dayTotals(items, walletId) {
  let inn = 0, out = 0;
  for (const x of items) { const sg = txSign(x, walletId); const v = Number(x.amount) * Number(x.rate || 1); if (sg > 0) inn += v; else if (sg < 0) out += v; }
  return { inn, out };
}
function groupByDay(items) {
  const g = []; let cur = null;
  for (const x of items) { if (!cur || cur.date !== x.date) { cur = { date: x.date, items: [] }; g.push(cur); } cur.items.push(x); }
  return g;
}
const CARD_ROWS = 4;
import { MultiSelect, PeriodPicker, categoryOptions, typeClass, typeIcon, Empty, Field } from './ui';

const TYPES = ['expense', 'income', 'transfer', 'lend', 'borrow', 'repay_in', 'repay_out', 'invest_in', 'invest_out', 'save_in', 'save_out'];
const OUT = ['expense', 'lend', 'repay_out', 'invest_in', 'save_in'];

export function txTitle(tx, maps) {
  const c = maps.categories[tx.category_id];
  const p = maps.people[tx.person_id];
  const i = maps.investments[tx.investment_id];
  switch (tx.type) {
    case 'transfer': return `${maps.wallets[tx.wallet_id]?.name || '?'} ← ${maps.wallets[tx.to_wallet_id]?.name || '?'}`.replace('←', document.dir === 'rtl' ? '←' : '→');
    case 'lend': case 'borrow': case 'repay_in': case 'repay_out': return `${t('ts_' + tx.type)} · ${p?.name || ''}`;
    case 'invest_in': case 'invest_out': return `${t('ts_' + tx.type)} · ${i?.name || ''}`;
    case 'save_in': case 'save_out': { const sv = maps.savings?.[tx.savings_id]; const q = Number(tx.quantity) && sv && ['gold', 'silver', 'fx'].includes(sv.kind) ? ` (${Number(tx.quantity)} ${sv.kind === 'fx' ? sv.currency : t('gram')})` : ''; return `${t('ts_' + tx.type)} · ${sv?.name || ''}${q}`; }
    case 'income': return [c?.name || t('income'), i ? `(${i.name})` : '', p && tx.income_target === 'receivable' ? `· ${p.name}` : ''].filter(Boolean).join(' ');
    default: return c ? (maps.categories[c.parent_id] ? `${maps.categories[c.parent_id].name} › ${c.name}` : c.name) : (tx.is_split ? t('split') : t('uncategorized'));
  }
}

export function txSign(tx, walletId) {
  if (tx.type === 'transfer') {
    if (walletId) return tx.to_wallet_id === walletId ? 1 : -1;
    return 0;
  }
  return OUT.includes(tx.type) ? -1 : 1;
}

export function TxRow({ tx, walletId, onClick, hideDate }) {
  const { maps } = useApp();
  const sign = txSign(tx, walletId);
  const amount = walletId && tx.type === 'transfer' && tx.to_wallet_id === walletId && tx.to_amount ? tx.to_amount : tx.amount;
  const w = maps.wallets[tx.wallet_id];
  return (
    <div className="tx" onClick={onClick}>
      <div className={`ic ${typeClass(tx.type)}`}>{typeIcon(tx.type)}</div>
      <div className="grow">
        <div className="main-line">{txTitle(tx, maps)}</div>
        <div className="meta">
          {hideDate ? (tx.time && <span>{ftime(tx.time)}</span>) : <span>{fdate(tx.date)}{tx.time && <span> · {ftime(tx.time)}</span>}</span>}
          {w && tx.type !== 'transfer' && <span>· {w.name}</span>}
          {tx.merchant_id && maps.merchants?.[tx.merchant_id] && <span className="chip">🏪 {maps.merchants[tx.merchant_id].name}</span>}
          {tx.card_months > 1 && <span className="chip">💳 ×{tx.card_months}</span>}
          {tx.is_cashback ? <span className="chip">🎁</span> : null}
          {tx.reconciled ? <span title={t('cc_matched')}>✔</span> : null}
          {tx.funding_wallet_id && <span>· ⇄ {maps.wallets[tx.funding_wallet_id]?.name}</span>}
          {tx.payment_method_id && maps.payment_methods?.[tx.payment_method_id] && <span className="chip">💳 {maps.payment_methods[tx.payment_method_id].name}</span>}
          {tx.notes && <span style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>· {tx.notes}</span>}
          {tx.person_id && tx.person_balance_after !== undefined && (
            <span className={`bal-after ${tx.person_balance_after > 0.004 ? 'pos' : tx.person_balance_after < -0.004 ? 'neg' : 'muted'}`}>
              · {t('balance_after')}: <span className="num">{money(Math.abs(tx.person_balance_after))}</span> {tx.person_balance_after > 0.004 ? t('owes_you_short') : tx.person_balance_after < -0.004 ? t('you_owe_short') : ''}
            </span>
          )}
          {tx.reference_no && <span className="chip"># {tx.reference_no}</span>}
          {tx.tag_ids?.map((id) => maps.tags[id] && <span key={id} className="chip"><span className="dot" style={{ background: maps.tags[id].color || 'var(--accent)' }} />{maps.tags[id].name}</span>)}
          {tx.attachments > 0 && <span>📎{tx.attachments}</span>}
          {tx.is_split ? <span>✂</span> : null}
          {tx.recurring_id && <span>🔁</span>}
          {tx.due_date && <span className={tx.due_date < new Date().toISOString().slice(0, 10) ? 'neg' : ''}>⏰ {fdate(tx.due_date)}</span>}
        </div>
      </div>
      <div className="amt">
        <div className={`num ${sign < 0 ? 'neg' : sign > 0 ? 'pos' : ''}`}>{sign < 0 ? '-' : sign > 0 ? '+' : ''}{money(amount, walletId && tx.type === 'transfer' && tx.to_wallet_id === walletId ? maps.wallets[tx.to_wallet_id]?.currency : tx.currency)}</div>
        {Number(tx.fee) > 0 && <div className="tiny muted num">{['save_in', 'save_out'].includes(tx.type) && ['gold', 'silver'].includes(maps.savings?.[tx.savings_id]?.kind) ? t('workmanship') : t('fee')}: {money(tx.fee, tx.currency)}</div>}
      </div>
    </div>
  );
}

const EMPTY = { q: '', type: [], wallet_id: [], category_id: [], person_id: [], merchant_id: [], payment_method_id: [], investment_id: [], tag_id: [], tag_mode: 'any', currency: [], amount_min: '', amount_max: '', has_attachments: '', has_reference: '', has_fee: '', is_split: '', living: '', recurring: '', code: '', funded: '', due: '', income_target: '', sort: 'date', order: 'desc' };

export function FilterPanel({ f, set, lock = {} }) {
  const { data } = useApp();
  const yn = (key, label) => (
    <Field label={label}>
      <select className="input" value={f[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">{t('any')}</option><option value="1">{t('yes')}</option><option value="0">{t('no')}</option>
      </select>
    </Field>
  );
  return (
    <div className="filter-panel">
      {!lock.type && <Field label={t('f_type')}><MultiSelect value={f.type} onChange={(v) => set({ type: v })} options={TYPES.map((x) => ({ value: x, label: t('t_' + x) }))} /></Field>}
      {!lock.wallet_id && <Field label={t('wallets')}><MultiSelect value={f.wallet_id} onChange={(v) => set({ wallet_id: v })} options={data.wallets.map((w) => ({ value: w.id, label: w.name, color: w.color }))} /></Field>}
      {!lock.category_id && <Field label={t('categories')}><MultiSelect value={f.category_id} onChange={(v) => set({ category_id: v })} options={categoryOptions(data.categories)} /></Field>}
      {!lock.merchant_id && data.merchants?.length > 0 && data.settings.features?.merchants !== false && <Field label={t('merchants')}><MultiSelect value={f.merchant_id} onChange={(v) => set({ merchant_id: v })} options={data.merchants.map((m) => ({ value: m.id, label: m.name, color: m.color }))} /></Field>}
      {!lock.person_id && <Field label={t('people')}><MultiSelect value={f.person_id} onChange={(v) => set({ person_id: v })} options={data.people.map((p) => ({ value: p.id, label: p.name }))} /></Field>}
      {data.payment_methods?.length > 0 && <Field label={t('payment_method')}><MultiSelect value={f.payment_method_id} onChange={(v) => set({ payment_method_id: v })} options={data.payment_methods.map((m) => ({ value: m.id, label: m.name }))} /></Field>}
      {!lock.investment_id && <Field label={t('investments')}><MultiSelect value={f.investment_id} onChange={(v) => set({ investment_id: v })} options={data.investments.map((p) => ({ value: p.id, label: p.name }))} /></Field>}
      {!lock.tag_id && (
        <Field label={t('tags')}>
          <MultiSelect value={f.tag_id} onChange={(v) => set({ tag_id: v })} options={data.tags.map((p) => ({ value: p.id, label: p.name, color: p.color }))} />
          {f.tag_id.length > 1 && <select className="input" value={f.tag_mode} onChange={(e) => set({ tag_mode: e.target.value })}><option value="any">{t('f_tag_mode_any')}</option><option value="all">{t('f_tag_mode_all')}</option></select>}
        </Field>
      )}
      <Field label={t('f_amount_min')}><input type="number" className="input" value={f.amount_min} onChange={(e) => set({ amount_min: e.target.value })} /></Field>
      <Field label={t('f_amount_max')}><input type="number" className="input" value={f.amount_max} onChange={(e) => set({ amount_max: e.target.value })} /></Field>
      {data.settings.multi_currency && <Field label={t('currency')}><MultiSelect value={f.currency} onChange={(v) => set({ currency: v })} options={(data.settings.currencies || []).map((c) => ({ value: c.code, label: c.code }))} /></Field>}
      {yn('has_attachments', t('f_has_att'))}
      {yn('has_reference', t('f_has_ref'))}
      {yn('has_fee', t('f_has_fee'))}
      <Field label={t('f_living')}>
        <select className="input" value={f.living} onChange={(e) => set({ living: e.target.value })}>
          <option value="">{t('any')}</option><option value="1">{t('living_only')}</option><option value="0">{t('debt_inv_only')}</option>
        </select>
      </Field>
      {yn('is_split', t('f_split'))}
      {yn('recurring', t('f_recurring'))}
      {yn('code', t('f_code'))}
      {yn('funded', t('f_funded'))}
      <Field label={t('f_due')}>
        <select className="input" value={f.due} onChange={(e) => set({ due: e.target.value })}>
          <option value="">{t('any')}</option><option value="has">{t('f_has_due')}</option><option value="overdue">{t('f_overdue')}</option>
        </select>
      </Field>
      <Field label={t('income_target')}>
        <select className="input" value={f.income_target} onChange={(e) => set({ income_target: e.target.value })}>
          <option value="">{t('any')}</option><option value="wallet">{t('target_wallet')}</option><option value="capital">{t('target_capital')}</option><option value="receivable">{t('target_receivable')}</option>
        </select>
      </Field>
      <Field label={t('sort')}>
        <select className="input" value={`${f.sort}:${f.order}`} onChange={(e) => { const [sort, order] = e.target.value.split(':'); set({ sort, order }); }}>
          <option value="date:desc">{t('newest')}</option><option value="date:asc">{t('oldest')}</option><option value="amount:desc">{t('largest')}</option><option value="amount:asc">{t('smallest')}</option>
        </select>
      </Field>
    </div>
  );
}

export async function exportTxs(items, maps, format, filename = 'transactions') {
  const rows = items.map((x) => ({
    [t('date')]: x.date,
    [t('time')]: x.time ? String(x.time).slice(0, 5) : '',
    [t('type')]: t('t_' + x.type),
    [t('amount')]: Number(x.amount),
    [t('currency')]: x.currency,
    [t('wallet')]: maps.wallets[x.wallet_id]?.name || '',
    [t('to_wallet')]: maps.wallets[x.to_wallet_id]?.name || '',
    [t('funding_wallet')]: maps.wallets[x.funding_wallet_id]?.name || '',
    [t('payment_method')]: maps.payment_methods?.[x.payment_method_id]?.name || '',
    [t('category')]: maps.categories[x.category_id]?.name || '',
    [t('person')]: maps.people[x.person_id]?.name || '',
    [t('merchant')]: maps.merchants?.[x.merchant_id]?.name || '',
    [t('investment')]: maps.investments[x.investment_id]?.name || '',
    [t('fee')]: Number(x.fee || 0) + Number(x.funding_fee || 0),
    [t('reference_no')]: x.reference_no || '',
    [t('due_date')]: x.due_date || '',
    [t('tags')]: (x.tag_ids || []).map((id) => maps.tags[id]?.name).filter(Boolean).join(', '),
    [t('split_parts')]: (x.splits || []).map((s) => `${s.label || maps.categories[s.category_id]?.name || ''}: ${s.amount}`).join(' | '),
    [t('notes')]: x.notes || '',
  }));
  const XLSX = await import('@e965/xlsx');
  const ws = XLSX.utils.json_to_sheet(rows);
  if (document.dir === 'rtl') ws['!views'] = [{ RTL: true }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  if (format === 'csv') {
    const csv = '﻿' + XLSX.utils.sheet_to_csv(ws);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = filename + '.csv'; a.click();
  } else {
    wb.Workbook = { Views: [{ RTL: document.dir === 'rtl' }] };
    XLSX.writeFile(wb, filename + '.xlsx');
  }
}

function DayTxs({ date, params, walletId }) {
  const { editTx, version, toastError } = useApp();
  const [items, setItems] = useState(null);
  useEffect(() => { api.get('/transactions' + qs({ ...params, from: date, to: date, limit: 1000 })).then((r) => setItems(r.items)).catch(toastError); }, [date, version]); // eslint-disable-line
  if (!items) return <Empty text={t('loading')} />;
  const tot = dayTotals(items, walletId);
  return (
    <>
      <div className="row small" style={{ gap: 14 }}><span className="muted">{items.length} {t('results')}</span>{tot.inn > 0 && <span>{t('inflow')}: <b className="pos num">{money(tot.inn)}</b></span>}{tot.out > 0 && <span>{t('outflow')}: <b className="neg num">{money(tot.out)}</b></span>}</div>
      <div className="list">{items.map((tx) => <TxRow key={tx.id} tx={tx} walletId={walletId} hideDate onClick={() => editTx(tx.id)} />)}</div>
    </>
  );
}

export default function TxList({ preset = {}, lock = {}, walletId, initialPeriod = 'all', initialRange = null, initialFilter = null, title, showSums = true, initialQ = '', exportName, invoicePerson = null, invoiceFor = null }) {
  const { maps, editTx, version, toastError, toast, changed } = useApp();
  const [selMode, setSelMode] = useState(null); // 'invoice' | 'bulk'
  const [bulkEdit, setBulkEdit] = useState(false);
  const startSel = (mode, first) => { setSelMode(mode); setSel(new Set(first ? [first] : [])); };
  const stopSel = () => { setSel(null); setSelMode(null); };
  const bulkDelete = async () => {
    const ids = [...sel];
    try { await api.post('/transactions/bulk', { action: 'delete', ids }); undoToast('transactions', ids); stopSel(); changed(); } catch (e) { toastError(e); }
  };
  // long press on a row starts selecting (phones)
  const press = (tx) => {
    let timer = null, fired = false;
    return {
      onPointerDown: () => { fired = false; timer = setTimeout(() => { fired = true; if (navigator.vibrate) navigator.vibrate(15); startSel('bulk', tx.id); }, 520); },
      onPointerUp: () => clearTimeout(timer), onPointerLeave: () => clearTimeout(timer), onPointerMove: (e) => { if (Math.abs(e.movementY) > 3 || Math.abs(e.movementX) > 3) clearTimeout(timer); },
      onClickCapture: (e) => { if (fired) { e.stopPropagation(); e.preventDefault(); fired = false; } },
      onContextMenu: (e) => e.preventDefault(),
    };
  };
  const [f, setF] = useState({ ...EMPTY, q: initialQ, ...(initialFilter || {}) });
  const [period, setPeriod] = useState(initialRange ? { period: 'custom', ...initialRange } : { period: initialPeriod, ...periodRange(initialPeriod) });
  const [showF, setShowF] = useState(false);
  const [sel, setSel] = useState(null); // invoice selection (Set of ids) or null
  const [view, setViewState] = useState(() => { try { return localStorage.getItem('tx_view') || 'cards'; } catch { return 'cards'; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem('tx_view', v); } catch { /* ignore */ } };
  const [day, setDay] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const toggleSel = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [res, setRes] = useState(null);
  const [limit, setLimit] = useState(60);
  const set = (p) => { setF((x) => ({ ...x, ...p })); setLimit(60); };
  useEffect(() => { setF((x) => ({ ...x, q: initialQ })); }, [initialQ]);

  const params = useMemo(() => ({ ...f, ...preset, from: period.from, to: period.to }), [f, preset, period]);
  useEffect(() => {
    let alive = true;
    const h = setTimeout(() => {
      api.get('/transactions' + qs({ ...params, limit })).then((r) => alive && setRes(r)).catch(toastError);
    }, 200);
    return () => { alive = false; clearTimeout(h); };
  }, [JSON.stringify(params), limit, version]); // eslint-disable-line

  const activeCount = Object.entries(f).filter(([k, v]) => !['q', 'sort', 'order', 'tag_mode'].includes(k) && (Array.isArray(v) ? v.length : v !== '')).length;
  const doExport = async (fmt) => {
    try {
      const all = await api.get('/transactions' + qs({ ...params, limit: 5000 }));
      await exportTxs(all.items, maps, fmt, exportName || 'transactions');
    } catch (e) { toastError(e); }
  };

  return (
    <div className="card">
      <div className="col" style={{ gap: 12 }}>
        <div className="row wrap between">
          {title && <h3>{title}</h3>}
          <div className="row wrap" style={{ marginInlineStart: 'auto' }}>
            <PeriodPicker value={period} onChange={(p) => { setPeriod(p); setLimit(60); }} />
            <button className={`btn ${activeCount ? 'primary' : ''}`} onClick={() => setShowF(!showF)}>⚙ {t('filters')}{activeCount ? ` (${activeCount})` : ''}</button>
            <div className="seg"><button type="button" className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')} title={t('view_cards')}>▦</button><button type="button" className={view === 'list' ? 'on' : ''} onClick={() => setView('list')} title={t('view_list')}>☰</button></div>
            <button className={`btn ${selMode === 'bulk' ? 'primary' : ''}`} onClick={() => (selMode === 'bulk' ? stopSel() : startSel('bulk'))}>☑ {selMode === 'bulk' ? t('cancel') : t('select')}</button>
            {(invoicePerson || invoiceFor) && <button className={`btn ${selMode === 'invoice' ? 'primary' : ''}`} onClick={() => (selMode === 'invoice' ? stopSel() : startSel('invoice'))}>🧾 {selMode === 'invoice' ? t('cancel') : t('make_invoice')}</button>}
            <button className="btn" onClick={() => doExport('xlsx')} title={t('export_excel')}>⬇ Excel</button>
            <button className="btn hide-m" onClick={() => doExport('csv')}>CSV</button>
          </div>
        </div>
        <input className="input" placeholder={t('search_ph')} value={f.q} onChange={(e) => set({ q: e.target.value })} />
        {showF && <FilterPanel f={f} set={set} lock={lock} />}
        {showF && activeCount > 0 && <div><button className="btn sm ghost" onClick={() => setF({ ...EMPTY })}>✕ {t('clear_filters')}</button></div>}
        {res && showSums && (
          <div className="row wrap small" style={{ gap: 14 }}>
            <span className="muted">{res.total} {t('results')}</span>
            {res.sums.income > 0 && <span>{t('incomes')}: <b className="pos num">{money(res.sums.income)}</b></span>}
            {res.sums.expense > 0 && <span>{t('expenses')}: <b className="neg num">{money(res.sums.expense)}</b></span>}
            {(res.sums.income > 0 || res.sums.expense > 0) && <span>{t('net')}: <b className="num">{money(res.sums.net)}</b></span>}
            {walletId && <span>{t('inflow')}: <b className="pos num">{money(res.sums.inflow)}</b> · {t('outflow')}: <b className="neg num">{money(res.sums.outflow)}</b></span>}
          </div>
        )}
      </div>
      <div className="list" style={{ marginTop: 8 }}>
        {!res && <Empty text={t('loading')} />}
        {res && !res.items.length && <Empty text={activeCount || f.q ? t('no_results') : t('empty')} />}
        {sel && <div className="notice small">{selMode === 'invoice' ? t('select_for_invoice') : t('select_hint')}</div>}
        {res && res.items.map((tx) => sel ? (
          <label key={tx.id} className={`sel-row${sel.has(tx.id) ? ' on' : ''}`}>
            <input type="checkbox" checked={sel.has(tx.id)} onChange={() => toggleSel(tx.id)} />
            <div className="grow" style={{ pointerEvents: 'none' }}><TxRow tx={tx} walletId={walletId} /></div>
          </label>
        ) : null)}
        {res && !sel && (f.sort === 'amount' ? res.items.map((tx) => <div key={tx.id} className="lp" {...press(tx)}><TxRow tx={tx} walletId={walletId} onClick={() => editTx(tx.id)} /></div>) : groupByDay(res.items).map((g) => {
          const lb = dayLabel(g.date); const tot = dayTotals(g.items, walletId);
          const head = (
            <div className="day-head">
              <span><b>{lb.name}</b> <span className="muted small">{lb.date}</span></span>
              <span className="small">{tot.inn > 0 && <span className="pos num">+{money(tot.inn)}</span>}{tot.inn > 0 && tot.out > 0 && ' · '}{tot.out > 0 && <span className="neg num">−{money(tot.out)}</span>}</span>
            </div>
          );
          if (view === 'list') return (
            <div key={g.date} className="day-sep-group">
              <div className="day-sep">{head}</div>
              {g.items.map((tx) => <div key={tx.id} className="lp" {...press(tx)}><TxRow tx={tx} walletId={walletId} hideDate onClick={() => editTx(tx.id)} /></div>)}
            </div>
          );
          const more = g.items.length - CARD_ROWS;
          return (
            <div key={g.date} className="day-card">
              <button type="button" className="day-card-head" onClick={() => setDay(g.date)}>{head}<span className="muted">‹</span></button>
              {g.items.slice(0, CARD_ROWS).map((tx) => <div key={tx.id} className="lp" {...press(tx)}><TxRow tx={tx} walletId={walletId} hideDate onClick={() => editTx(tx.id)} /></div>)}
              {more > 0 && <button type="button" className="day-more" onClick={() => setDay(g.date)}>+{more} {t('more_tx')}</button>}
            </div>
          );
        }))}
      </div>
      {day && (
        <Modal wide title={`${dayLabel(day).name} · ${dayLabel(day).date}`} onClose={() => setDay(null)}>
          <DayTxs date={day} params={params} walletId={walletId} />
        </Modal>
      )}
      {sel && (
        <div className="sel-bar">
          <span>{sel.size} {t('selected_n')}</span>
          <button className="btn sm ghost" onClick={() => setSel(new Set(res?.items.map((x) => x.id) || []))}>{t('select_all')}</button>
          {selMode === 'invoice' ? <button className="btn primary" disabled={!sel.size} onClick={() => setInvoice([...sel])}>🧾 {t('make_invoice')}</button> : <>
            <button className="btn" disabled={!sel.size} onClick={() => setBulkEdit(true)}>✎ {t('edit')}</button>
            <button className="btn danger" disabled={!sel.size} onClick={bulkDelete}>🗑 {t('delete')}</button>
          </>}
          <button className="btn sm ghost" onClick={stopSel}>✕</button>
        </div>
      )}
      {bulkEdit && sel && <BulkEdit ids={[...sel]} onClose={() => setBulkEdit(false)} onDone={() => { setBulkEdit(false); stopSel(); changed(); }} />}
      {invoice && invoicePerson && <InvoiceModal personId={invoicePerson} ids={invoice} onClose={() => setInvoice(null)} />}
      {invoice && invoiceFor && <AssetInvoiceModal kind={invoiceFor.kind} id={invoiceFor.id} ids={invoice} onClose={() => setInvoice(null)} />}
      {res && res.total > res.items.length && <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}><button className="btn" onClick={() => setLimit(limit + 100)}>{t('load_more')} ({res.items.length} {t('of')} {res.total})</button></div>}
    </div>
  );
}

// Change several transactions at once: only the fields you set are changed.
function BulkEdit({ ids, onClose, onDone }) {
  const { data, toast, toastError } = useApp();
  const [p, setP] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setP((x) => { const n = { ...x }; if (v === undefined) delete n[k]; else n[k] = v; return n; });
  const row = (k, label, input) => (
    <div className="bulk-row">
      <label className="check"><input type="checkbox" checked={k in p} onChange={(e) => set(k, e.target.checked ? (k.endsWith('tag_ids') ? [] : k === 'date' ? new Date().toISOString().slice(0, 10) : null) : undefined)} />{label}</label>
      {k in p && input}
    </div>
  );
  const tagPick = (k) => (
    <div className="chips">{data.tags.map((tg) => { const on = (p[k] || []).includes(tg.id); return <span key={tg.id} className={`chip btnlike ${on ? 'on' : ''}`} onClick={() => set(k, on ? p[k].filter((x) => x !== tg.id) : [...(p[k] || []), tg.id])}>{tg.name}</span>; })}</div>
  );
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/transactions/bulk', { action: 'update', ids, patch: p });
      toast(`${t('saved')} · ${r.done}` + (r.failed?.length ? ` · ${t('bulk_skipped')}: ${r.failed.length}` : ''), r.failed?.length ? 'err' : 'ok');
      onDone();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={`✎ ${t('edit')} · ${ids.length} ${t('selected_n')}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" disabled={busy || !Object.keys(p).length} onClick={save}>{t('save')}</button></>}>
      <div className="small muted">{t('bulk_hint')}</div>
      {row('wallet_id', t('wallet'), <WalletSelect value={p.wallet_id} onChange={(v) => set('wallet_id', v)} />)}
      {row('category_id', t('category') + ` (${t('t_expense')}/${t('t_income')})`, <CategorySelect value={p.category_id} onChange={(v) => set('category_id', v)} />)}
      {data.merchants?.length > 0 && row('merchant_id', t('merchant'), <EntitySelect items={data.merchants} value={p.merchant_id} onChange={(v) => set('merchant_id', v)} emptyLabel={t('none')} />)}
      {row('date', t('date'), <input type="date" className="input" value={p.date || ''} onChange={(e) => set('date', e.target.value)} />)}
      {data.payment_methods?.length > 0 && row('payment_method_id', t('payment_method'), <EntitySelect items={data.payment_methods} value={p.payment_method_id} onChange={(v) => set('payment_method_id', v)} emptyLabel={t('none')} />)}
      {row('person_id', t('person') + ` (${t('r_debts')})`, <EntitySelect items={data.people} value={p.person_id} onChange={(v) => set('person_id', v)} />)}
      {data.tags.length > 0 && row('add_tag_ids', t('add_tags'), tagPick('add_tag_ids'))}
      {data.tags.length > 0 && row('remove_tag_ids', t('remove_tags'), tagPick('remove_tag_ids'))}
    </Modal>
  );
}
