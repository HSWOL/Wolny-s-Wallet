import React, { useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { todayStr } from '../util';
import { feat } from '../features';
import { Modal, Field, CategorySelect, EntitySelect, WalletSelect, NumInput } from './ui';

export const WALLET_TYPES = ['cash', 'bank', 'card', 'ewallet', 'savings', 'credit_card', 'other'];
export const INV_TYPES = ['business', 'stocks', 'gold', 'real_estate', 'certificate', 'partnership', 'crypto', 'other'];
export const SAVE_KINDS = ['gold', 'silver', 'fx', 'cash', 'certificate'];
const TX_TYPES = ['expense', 'income', 'lend', 'borrow', 'repay_in', 'repay_out', 'invest_in', 'transfer'];

const DEFAULTS = {
  wallets: { name: '', type: 'cash', currency: '', opening_balance: 0, color: '#0f766e', low_balance: '', archived: false, notes: '' },
  people: { name: '', kind: 'person', phone: '', email: '', notes: '' },
  categories: { name: '', kind: 'expense', parent_id: null, color: '', monthly_budget: '', notes: '' },
  tags: { name: '', color: '#2563eb' },
  merchants: { name: '', kind: 'shop', category_id: null, color: '#7c3aed', notes: '' },
  marketers: { name: '', phone: '', active: true, notes: '' },
  payment_methods: { name: '', active: true, sort: 0 },
  investments: { name: '', type: 'business', currency: '', start_date: '', status: 'active', notes: '' },
  goals: { name: '', target: '', saved: 0, wallet_id: null, savings_id: null, deadline: '', notes: '' },
  savings: { name: '', kind: 'gold', currency: '', karat: 21, rate_pct: '', maturity_date: '', color: '#b8860b', archived: false, notes: '' },
  recurring: { name: '', type: 'expense', amount: '', wallet_id: null, category_id: null, person_id: null, investment_id: null, frequency: 'monthly', every_n: 1, next_due: todayStr(), remind_days_before: 2, notify: true, active: true, notes: '' },
};

export default function EntityForm({ entity, item, preset = {}, onClose, onSaved }) {
  const { data, changed, toast, toastError } = useApp();
  const [f, setF] = useState(() => {
    const x = { ...DEFAULTS[entity], currency: data.settings.base_currency, ...preset, ...(item || {}) };
    if (entity === 'savings' && item && item.kind === 'certificate' && !item.maturity_date) x.no_maturity = true;
    if (entity === 'wallets') x.cc_used = Math.abs(Number(x.opening_balance) || 0) || '';
    return x;
  });
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const currencies = data.settings.multi_currency ? (data.settings.currencies || []).map((c) => c.code) : [data.settings.base_currency];

  const save = async () => {
    if (entity === 'savings' && f.kind === 'certificate' && f.payout_target === 'wallet' && f.payout && !f.payout_wallet_id) return toastError(new Error(t('wallet_required')));
    if (entity === 'savings' && f.kind === 'fx' && (!f.currency || f.currency === data.settings.base_currency)) {
      const c = (data.settings.currencies || []).find((x) => x.code !== data.settings.base_currency && !x.code.startsWith('GOLD'));
      if (!c) return toastError(new Error(t('fx_need_currency')));
      f.currency = c.code;
    }
    let body = f;
    if (entity === 'wallets' && f.type === 'credit_card') {
      if (!(Number(f.credit_limit) > 0)) return toastError(new Error(t('cc_need_limit')));
      body = { ...f, opening_balance: -Math.abs(Number(f.cc_used) || 0) };
    }
    setBusy(true);
    try {
      const row = item ? await api.put(`/${entity}/${item.id}`, body) : await api.post(`/${entity}`, body);
      toast(t('saved'));
      await changed();
      onSaved && onSaved(row);
      onClose();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };

  const NOT_MONEY = ['statement_day', 'due_day', 'min_pay_pct', 'remind_days', 'fx_fee_pct', 'bonus_expiry_months', 'every_n', 'remind_days_before', 'karat', 'rate_pct', 'commission_pct', 'quantity'];
  const text = (k, label, type = 'text') => <Field label={label}>{type === 'number' && !NOT_MONEY.includes(k) ? <NumInput value={f[k] ?? ''} onChange={(v) => set({ [k]: v })} /> : <input type={type} className="input" value={f[k] ?? ''} onChange={(e) => set({ [k]: e.target.value })} />}</Field>;
  const color = (k = 'color') => <Field label={t('color')}><input type="color" className="input" style={{ height: 40, padding: 4 }} value={f[k] || '#0f766e'} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  const fromField = <Field label={t('invoice_from_custom')}><input className="input" value={f.invoice_from ?? ''} placeholder={data.settings.invoice_name || t('app_name')} onChange={(e) => set({ invoice_from: e.target.value })} /><div className="tiny muted">{t('invoice_from_hint')}</div></Field>;
  const notes = <Field label={t('notes')}><textarea className="input" value={f.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>;
  const curSel = <Field label={t('currency')}><select className="input" value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{currencies.map((c) => <option key={c}>{c}</option>)}</select></Field>;

  let body;
  if (entity === 'wallets') body = (<>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('type')}><select className="input" value={f.type} onChange={(e) => set({ type: e.target.value })}>{WALLET_TYPES.filter((x) => x !== 'credit_card' || feat(data.settings, 'credit_cards') || f.type === 'credit_card').map((x) => <option key={x} value={x}>{t('w_' + x)}</option>)}</select></Field>
      {f.type === 'credit_card' ? <>{text('credit_limit', t('cc_limit'), 'number')}{text('cc_used', t('cc_used_now'), 'number')}</> : text('opening_balance', t('opening_balance'), 'number')}
      {curSel}{f.type !== 'credit_card' && text('low_balance', t('low_balance'), 'number')}{color()}</div>
    {f.type === 'credit_card' && <div className="card soft" style={{ padding: 12, marginBottom: 10 }}>
      <div className="grid g2">{text('statement_day', t('cc_statement_day'), 'number')}{text('due_day', t('cc_due_day'), 'number')}
        {text('min_pay_pct', t('cc_min_pct'), 'number')}{text('remind_days', t('cc_remind_days'), 'number')}
        {text('spend_limit', t('cc_spend_limit'), 'number')}{text('fx_fee_pct', t('cc_fx_fee'), 'number')}</div>
      <div className="tiny muted" style={{ margin: '6px 0' }}>{t('cc_bonus_rule_hint')}</div>
      <div className="grid g2">{text('bonus_per', t('cc_bonus_per'), 'number')}{text('bonus_value', t('cc_bonus_value'), 'number')}{text('bonus_expiry_months', t('cc_bonus_expiry'), 'number')}</div>
    </div>}
    {item && <label className="check"><input type="checkbox" checked={!!f.archived} onChange={(e) => set({ archived: e.target.checked })} />{t('archived')}</label>}
    {notes}</>);
  if (entity === 'people') body = (<>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('kind')}><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value })}><option value="person">{t('k_person')}</option><option value="company">{t('k_company')}</option></select></Field>
      {text('phone', t('phone'), 'tel')}{text('email', t('email'), 'email')}</div>{fromField}{notes}</>);
  if (entity === 'categories') body = (<>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('kind')}><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value })}><option value="expense">{t('kind_expense')}</option><option value="income">{t('kind_income')}</option><option value="both">{t('kind_both')}</option></select></Field>
      <Field label={t('parent')}><EntitySelect items={data.categories.filter((c) => !c.parent_id && c.id !== item?.id)} value={f.parent_id} onChange={(v) => set({ parent_id: v })} emptyLabel={t('none')} /></Field>
      {text('monthly_budget', t('monthly_budget'), 'number')}{color()}</div>{notes}</>);
  if (entity === 'marketers') body = (<>
    <div className="grid g2">{text('name', t('name'))}{text('phone', t('phone'), 'tel')}</div>{fromField}
    <label className="check"><input type="checkbox" checked={!!f.active} onChange={(e) => set({ active: e.target.checked })} />{t('active')}</label>{notes}</>);
  if (entity === 'payment_methods') body = (<>
    {text('name', t('name'))}
    <label className="check"><input type="checkbox" checked={!!f.active} onChange={(e) => set({ active: e.target.checked })} />{t('active')}</label></>);
  if (entity === 'merchants') body = (<>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('kind')}><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{['shop', 'online', 'restaurant', 'fuel', 'service', 'other'].map((k) => <option key={k} value={k}>{t('mk_' + k)}</option>)}</select></Field>
      <Field label={t('default_category')}><CategorySelect kind="expense" value={f.category_id} onChange={(v) => set({ category_id: v })} /></Field>{color()}</div>{notes}</>);
  if (entity === 'tags') body = <div className="grid g2">{text('name', t('name'))}{color()}</div>;
  if (entity === 'investments') body = (<>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('type')}><select className="input" value={f.type} onChange={(e) => set({ type: e.target.value })}>{INV_TYPES.map((x) => <option key={x} value={x}>{t('i_' + x)}</option>)}</select></Field>
      {curSel}{text('start_date', t('start_date'), 'date')}
      <Field label={t('status')}><select className="input" value={f.status} onChange={(e) => set({ status: e.target.value })}><option value="active">{t('active')}</option><option value="closed">{t('closed')}</option></select></Field></div>
    {f.type === 'real_estate' && <>
      <div className="tiny muted">{t('re_hint')}</div>
      <div className="grid g2">{text('unit_info', t('re_unit'))}{text('area_m2', t('re_area'), 'number')}{text('price_per_m2', t('re_price_m2'), 'number')}{text('contract_price', t('re_contract'), 'number')}</div>
    </>}{notes}</>);
  if (entity === 'savings') body = (<>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('kind')}><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value })}>{SAVE_KINDS.map((x) => <option key={x} value={x}>{t('sk_' + x)}</option>)}</select></Field>
      {f.kind === 'fx' && <Field label={t('currency')}><select className="input" value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{(data.settings.currencies || []).map((c) => c.code).filter((c) => c !== data.settings.base_currency && !c.startsWith('GOLD')).map((c) => <option key={c}>{c}</option>)}</select></Field>}
      {f.kind === 'gold' && <Field label={t('karat')}><select className="input" value={f.karat || 21} onChange={(e) => set({ karat: Number(e.target.value) })}>{[24, 22, 21, 18].map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>}
      {f.kind === 'certificate' && <>{text('rate_pct', t('rate_pct'), 'number')}{text('start_date', t('start_date'), 'date')}
        {!f.no_maturity && text('maturity_date', t('maturity_date'), 'date')}
        <Field label={t('payout')}><select className="input" value={f.payout || ''} onChange={(e) => set({ payout: e.target.value || null })}><option value="">{t('payout_maturity')}</option>{['daily', 'monthly', 'quarterly', 'semiannual', 'yearly'].map((x) => <option key={x} value={x}>{t('po_' + x)}</option>)}</select></Field>
        {f.payout && <Field label={t('payout_to')}><select className="input" value={f.payout_target || 'vault'} onChange={(e) => set({ payout_target: e.target.value })}><option value="vault">{t('payout_to_vault')}</option><option value="wallet">{t('payout_to_wallet')}</option></select></Field>}
        {f.payout && f.payout_target === 'wallet' && <Field label={t('payout_wallet')}><WalletSelect value={f.payout_wallet_id} onChange={(v) => set({ payout_wallet_id: v })} /></Field>}</>}
      {color()}</div>
    {f.kind === 'certificate' && <div className="col" style={{ gap: 8 }}>
      <label className="check"><input type="checkbox" checked={!!f.no_maturity} onChange={(e) => set({ no_maturity: e.target.checked, maturity_date: e.target.checked ? null : f.maturity_date })} />{t('no_maturity')}</label>
      {f.payout && <label className="check"><input type="checkbox" checked={!!f.payout_auto} onChange={(e) => set({ payout_auto: e.target.checked })} />⚡ {t('payout_auto')}</label>}
      {f.payout && f.payout_auto && <div className="notice small">{t('payout_auto_hint')}</div>}
    </div>}
        {f.kind === 'fx' && !(data.settings.currencies || []).some((c) => c.code !== data.settings.base_currency && !c.code.startsWith('GOLD')) && <div className="notice small">{t('fx_need_currency')}</div>}
    {item && <label className="check"><input type="checkbox" checked={!!f.archived} onChange={(e) => set({ archived: e.target.checked })} />{t('archived')}</label>}
    {notes}</>);
  if (entity === 'goals') body = (<>
    <div className="grid g2">{text('name', t('name'))}{text('target', t('target'), 'number')}
      {!f.savings_id && <Field label={t('linked_wallet')}><WalletSelect value={f.wallet_id} onChange={(v) => set({ wallet_id: v })} emptyLabel={t('none')} /></Field>}
      {!f.wallet_id && (data.savings || []).length > 0 && <Field label={t('linked_vault')}><EntitySelect items={data.savings} value={f.savings_id} onChange={(v) => set({ savings_id: v })} emptyLabel={t('none')} /></Field>}
      {!f.wallet_id && !f.savings_id && text('saved', t('saved_amount'), 'number')}{text('deadline', t('deadline'), 'date')}</div>{notes}</>);
  if (entity === 'recurring') body = (<>
    <div className="notice small">{t('recurring_hint')}</div>
    <div className="grid g2">{text('name', t('name'))}
      <Field label={t('type')}><select className="input" value={f.type} onChange={(e) => set({ type: e.target.value })}>{TX_TYPES.map((x) => <option key={x} value={x}>{t('t_' + x)}</option>)}</select></Field>
      {text('amount', t('amount'), 'number')}
      <Field label={t('wallet')}><WalletSelect value={f.wallet_id} onChange={(v) => set({ wallet_id: v })} /></Field>
      {['expense', 'income'].includes(f.type) && <Field label={t('category')}><CategorySelect kind={f.type} value={f.category_id} onChange={(v) => set({ category_id: v })} /></Field>}
      {['lend', 'borrow', 'repay_in', 'repay_out'].includes(f.type) && <Field label={t('person')}><EntitySelect items={data.people} value={f.person_id} onChange={(v) => set({ person_id: v })} /></Field>}
      {['invest_in', 'income', 'expense'].includes(f.type) && <Field label={t('investment')}><EntitySelect items={data.investments} value={f.investment_id} onChange={(v) => set({ investment_id: v })} emptyLabel={t('none')} /></Field>}
      <Field label={t('frequency')}><div className="row"><span className="small muted">{t('every_n')}</span><input type="number" min="1" className="input" style={{ width: 70 }} value={f.every_n} onChange={(e) => set({ every_n: e.target.value })} />
        <select className="input" value={f.frequency} onChange={(e) => set({ frequency: e.target.value })}>{['daily', 'weekly', 'monthly', 'yearly'].map((x) => <option key={x} value={x}>{t('fr_' + x)}</option>)}</select></div></Field>
      {text('next_due', t('next_due'), 'date')}{text('remind_days_before', t('remind_days_before'), 'number')}</div>
    <div className="row wrap" style={{ gap: 18 }}>
      <label className="check"><input type="checkbox" checked={!!f.notify} onChange={(e) => set({ notify: e.target.checked })} />🔔 {t('notify_item')}</label>
      <label className="check"><input type="checkbox" checked={!!f.active} onChange={(e) => set({ active: e.target.checked })} />{t('active')}</label>
    </div>{notes}</>);

  return (
    <Modal title={(item ? t('edit') : t('add')) + ' · ' + t('e_' + entity)} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button></>}>
      {body}
    </Modal>
  );
}
