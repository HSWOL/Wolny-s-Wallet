import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, todayStr } from '../util';
import { Empty, Seg, Modal, Field, NumInput, CategorySelect, EntitySelect, WalletSelect } from '../components/ui';

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
// same math as server/installments.js calc()
export function instCalc(b) {
  const price = r2(b.price), down = Math.min(price, r2(b.down_payment)), months = Math.max(1, Math.min(120, Math.round(Number(b.months) || 1)));
  const financed = r2(price - down), pct = Number(b.interest_pct) || 0, mode = b.interest_mode || 'annual';
  let interest = mode === 'total' ? (financed * pct) / 100 : mode === 'monthly' ? (financed * pct * months) / 100 : (financed * pct * months) / 1200;
  const fee = r2(b.admin_fee), fin = b.fee_mode === 'financed';
  let installment = r2((financed + interest + (fin ? fee : 0)) / months);
  if (Number(b.installment) > 0) { installment = r2(b.installment); interest = Math.max(0, installment * months - financed - (fin ? fee : 0)); }
  interest = r2(interest);
  const total_debt = r2(financed + interest + (fin ? fee : 0));
  return { price, down, months, financed, interest, fee, installment, total_debt, total_cost: r2(price + interest + fee), upfront: r2(down + (fin ? 0 : fee)) };
}

export default function Installments() {
  const { version, toastError } = useApp();
  const [tab, setTab] = useState('plans');
  const [d, setD] = useState(null);
  const [form, setForm] = useState(false);
  const [open, setOpen] = useState(null);
  const [fil, setFil] = useState('active');
  const load = () => api.get('/installments').then(setD).catch(toastError);
  useEffect(() => { load(); }, [version]); // eslint-disable-line
  if (!d) return <Empty text={t('loading')} />;
  const active = d.plans.filter((p) => p.status === 'active');
  const monthly = active.reduce((a, p) => a + Number(p.installment), 0);
  const remaining = active.reduce((a, p) => a + Number(p.remaining || 0), 0);
  const list = d.plans.filter((p) => fil === 'all' || (fil === 'active' ? p.status === 'active' : p.status !== 'active'));
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🧾 {t('installments')}</h1><div className="sub">{t('inst_hint')}</div></div>
        <button className="btn primary" onClick={() => setForm(true)}>+ {t('inst_new')}</button>
      </div>
      <Seg value={tab} onChange={setTab} options={[{ value: 'plans', label: t('installments') }, { value: 'providers', label: t('inst_providers') }]} />
      {tab === 'plans' ? (<>
        <div className="kpi-row">
          <div className="card stat"><span className="label">{t('inst_monthly')}</span><span className="value num neg">{money(monthly)}</span><span className="tiny muted">{active.length} {t('inst_active')}</span></div>
          <div className="card stat"><span className="label">{t('inst_remaining')}</span><span className="value num">{money(remaining)}</span></div>
          <div className="card stat"><span className="label">{t('inst_interest_total')}</span><span className="value num">{money(active.reduce((a, p) => a + Number(p.interest_amount) + Number(p.admin_fee), 0))}</span></div>
        </div>
        <Seg value={fil} onChange={setFil} options={[{ value: 'active', label: t('inst_active') }, { value: 'done', label: t('inst_done') }, { value: 'all', label: t('all') }]} />
        {!list.length ? <Empty text={t('inst_empty')} /> : (
          <div className="grid g3">
            {list.map((p) => (
              <div key={p.id} className="card clickable" onClick={() => setOpen(p)} style={{ borderTop: `4px solid ${p.status !== 'active' ? 'var(--muted)' : p.overdue ? 'var(--neg)' : 'var(--accent)'}` }}>
                <div className="row between"><b>{p.name}</b><span className="chip">{p.source === 'card' ? '💳 ' + t('inst_card') : '🏢 ' + (d.providers.find((x) => x.id === p.person_id)?.name || t('inst_company'))}</span></div>
                <div className="num" style={{ fontSize: '1.25rem', fontWeight: 700, margin: '8px 0 2px' }}>{money(p.installment)} <span className="small muted">× {p.months}</span></div>
                <div className="progress"><div style={{ width: Math.min(100, p.pct) + '%' }} /></div>
                <div className="row between small" style={{ marginTop: 6 }}>
                  <span className="muted">{p.paid_count}/{p.months} · {t('inst_remaining')} {money(p.remaining)}</span>
                  {p.status === 'active' && p.next_due ? <span className={p.overdue ? 'neg' : 'muted'}>{p.overdue ? '⚠️ ' : ''}{fdate(p.next_due)}</span> : <span className="pos">✓ {t('inst_done')}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </>) : <Providers d={d} reload={load} />}
      {form && <PlanForm providers={d.providers} onClose={() => setForm(false)} onSaved={load} />}
      {open && <PlanDetail p={d.plans.find((x) => x.id === open.id) || open} providers={d.providers} onClose={() => setOpen(null)} reload={load} />}
    </div>
  );
}

function Providers({ d, reload }) {
  const { toast, toastError, changed } = useApp();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const add = async () => {
    if (!name.trim()) return;
    try { await api.post('/people', { name: name.trim(), kind: 'company', installment_provider: 1, notes: t('inst_company') }); setName(''); toast(t('saved')); await changed(); reload(); } catch (e) { toastError(e); }
  };
  return (
    <div className="card col" style={{ gap: 8, maxWidth: 640 }}>
      <div className="small muted">{t('inst_providers_hint')}</div>
      {d.providers.map((p) => (
        <div key={p.id} className="row between clickable" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }} onClick={() => nav('/people/' + p.id)}>
          <span>🏢 <b>{p.name}</b></span>
          <span className={`num ${p.balance < 0 ? 'neg' : 'muted'}`}>{p.balance < 0 ? `${t('you_owe_short')} ${money(-p.balance)}` : t('settled')}</span>
        </div>
      ))}
      <div className="row" style={{ gap: 6 }}>
        <input className="input" placeholder={t('inst_provider_ph')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <button className="btn primary" onClick={add}>+ {t('add')}</button>
      </div>
    </div>
  );
}

function PlanForm({ providers, onClose, onSaved }) {
  const { data, changed, toast, toastError } = useApp();
  const cards = data.wallets.filter((w) => w.type === 'credit_card' && !w.archived);
  const today = todayStr();
  const [f, setF] = useState({ name: '', source: providers.length ? 'company' : cards.length ? 'card' : 'company', person_id: providers[0]?.id || null, card_wallet_id: cards[0]?.id || null, wallet_id: data.wallets.find((w) => !w.archived && w.type !== 'credit_card')?.id || null, category_id: null, merchant_id: null, price: '', down_payment: '', interest_pct: '', interest_mode: 'annual', admin_fee: '', fee_mode: 'upfront', months: 12, start_date: today, pay_day: Number(today.slice(8, 10)), installment: '', backfill: true, no_bonus: true, remind_days: 3 });
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const c = useMemo(() => instCalc({ ...f, installment: manual ? f.installment : '' }), [f, manual]);
  const firstDue = useMemo(() => { const [y, m] = f.start_date.split('-').map(Number); const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(Number(f.pay_day) || 1, last))).toISOString().slice(0, 10); }, [f.start_date, f.pay_day]);
  const pastDue = f.source === 'company' && firstDue <= today;
  const save = async () => {
    if (!f.name.trim()) return toastError(new Error(t('inst_need_name')));
    if (!(Number(f.price) > 0)) return toastError(new Error(t('amount_required')));
    setBusy(true);
    try {
      await api.post('/installments', { ...f, first_due: firstDue, installment: manual ? f.installment : '', backfill: pastDue && f.backfill });
      toast(t('saved')); await changed(); onSaved(); onClose();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={`🧾 ${t('inst_new')}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{t('cancel')}</button><button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button></>}>
      <div className="grid g2">
        <Field label={t('inst_item')}><input className="input" value={f.name} placeholder={t('inst_item_ph')} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label={t('inst_price')}><NumInput value={f.price} onChange={(v) => set({ price: v })} /></Field>
      </div>
      <Field label={t('inst_source')}>
        <Seg value={f.source} onChange={(v) => set({ source: v })} options={[{ value: 'company', label: '🏢 ' + t('inst_from_company') }, { value: 'card', label: '💳 ' + t('inst_from_card') }]} />
        <div className="tiny muted">{f.source === 'card' ? t('inst_card_hint') : t('inst_company_hint')}</div>
      </Field>
      <div className="grid g2">
        {f.source === 'company'
          ? <Field label={t('inst_company')}><EntitySelect items={providers} value={f.person_id} onChange={(v) => set({ person_id: v })} /></Field>
          : <Field label={t('inst_card')}>{cards.length ? <EntitySelect items={cards} value={f.card_wallet_id} onChange={(v) => set({ card_wallet_id: v })} /> : <div className="small warn">{t('inst_no_cards')}</div>}</Field>}
        <Field label={f.source === 'company' ? t('inst_pay_wallet') : t('inst_down_wallet')}><WalletSelect value={f.wallet_id} onChange={(v) => set({ wallet_id: v })} /></Field>
        <Field label={t('inst_down')}><NumInput value={f.down_payment} onChange={(v) => set({ down_payment: v })} /></Field>
        <Field label={t('inst_months')}><input type="number" min="1" max="120" className="input" value={f.months} onChange={(e) => set({ months: e.target.value })} /></Field>
        <Field label={t('inst_interest')}>
          <div className="row" style={{ gap: 6 }}>
            <input type="number" step="0.01" className="input" style={{ width: 100 }} value={f.interest_pct} placeholder="0" onChange={(e) => set({ interest_pct: e.target.value })} disabled={manual} />
            <select className="input" value={f.interest_mode} onChange={(e) => set({ interest_mode: e.target.value })} disabled={manual}>
              <option value="annual">{t('inst_i_annual')}</option><option value="monthly">{t('inst_i_monthly')}</option><option value="total">{t('inst_i_total')}</option>
            </select>
          </div>
        </Field>
        <Field label={t('inst_admin_fee')}>
          <div className="row" style={{ gap: 6 }}>
            <div style={{ flex: 1 }}><NumInput value={f.admin_fee} onChange={(v) => set({ admin_fee: v })} /></div>
            <select className="input" style={{ width: 'auto' }} value={f.fee_mode} onChange={(e) => set({ fee_mode: e.target.value })}><option value="upfront">{t('inst_fee_upfront')}</option><option value="financed">{t('inst_fee_financed')}</option></select>
          </div>
        </Field>
        <Field label={t('inst_date')}><input type="date" className="input" value={f.start_date} onChange={(e) => set({ start_date: e.target.value })} /></Field>
        {f.source === 'company' && <Field label={t('inst_pay_day')}><input type="number" min="1" max="31" className="input" value={f.pay_day} onChange={(e) => set({ pay_day: e.target.value })} /><div className="tiny muted">{t('inst_first_due')}: {fdate(firstDue)}</div></Field>}
        <Field label={t('category')}><CategorySelect kind="expense" value={f.category_id} onChange={(v) => set({ category_id: v })} /></Field>
        {(data.merchants || []).length > 0 && data.settings.features?.merchants !== false && <Field label={t('merchant')}><EntitySelect items={data.merchants} value={f.merchant_id} emptyLabel={t('none')} onChange={(v) => set({ merchant_id: v })} /></Field>}
      </div>
      <label className="check"><input type="checkbox" checked={manual} onChange={(e) => { setManual(e.target.checked); if (e.target.checked && !f.installment) set({ installment: String(c.installment) }); }} />{t('inst_manual')}</label>
      {manual && <Field label={t('inst_installment')}><NumInput value={f.installment} onChange={(v) => set({ installment: v })} /></Field>}
      {pastDue && <label className="check"><input type="checkbox" checked={f.backfill} onChange={(e) => set({ backfill: e.target.checked })} />{t('inst_backfill')}</label>}
      {f.source === 'card' && <label className="check"><input type="checkbox" checked={f.no_bonus} onChange={(e) => set({ no_bonus: e.target.checked })} />{t('cc_no_bonus')}</label>}
      {c.price > 0 && (
        <div className="card soft col" style={{ padding: 12, gap: 4 }}>
          <div className="row between"><b>{t('inst_installment')}</b><b className="num" style={{ fontSize: '1.2rem' }}>{money(c.installment)} × {c.months}</b></div>
          <div className="row between small"><span className="muted">{t('inst_financed')}</span><span className="num">{money(c.financed)}</span></div>
          <div className="row between small"><span className="muted">{t('inst_interest_amt')}</span><span className="num">{money(c.interest)}</span></div>
          {c.fee > 0 && <div className="row between small"><span className="muted">{t('inst_admin_fee')}</span><span className="num">{money(c.fee)}</span></div>}
          <div className="row between small"><span className="muted">{t('inst_pay_now')}</span><span className="num">{money(c.upfront)}</span></div>
          <div className="row between small"><span className="muted">{t('inst_total_cost')}</span><b className="num">{money(c.total_cost)}</b></div>
          {c.price > 0 && c.total_cost > c.price && <div className="tiny muted">{t('inst_extra')}: {money(c.total_cost - c.price)} ({Math.round(((c.total_cost - c.price) / c.price) * 1000) / 10}%)</div>}
        </div>
      )}
    </Modal>
  );
}

function PlanDetail({ p, providers, onClose, reload }) {
  const { maps, changed, toast, toastError, openTx } = useApp();
  const [pay, setPay] = useState(null);
  const prov = providers.find((x) => x.id === p.person_id);
  const rec = p.recurring_id;
  const del = async () => {
    if (!window.confirm(t('inst_delete_confirm'))) return;
    try { await api.del('/installments/' + p.id); toast(t('deleted')); await changed(); reload(); onClose(); } catch (e) { toastError(e); }
  };
  const payoff = async () => {
    try { await api.post(`/installments/${p.id}/payoff`, { amount: Number(pay.amount) || 0, discount: Number(pay.discount) || 0, wallet_id: pay.wallet_id, date: pay.date }); toast(t('saved')); setPay(null); await changed(); reload(); } catch (e) { toastError(e); }
  };
  const payNext = () => { onClose(); openTx({ type: 'lend', amount: p.installment, person_id: p.person_id, wallet_id: p.wallet_id, recurring_id: rec, date: todayStr(), notes: `${t('inst_pay')} · ${p.name}` }); };
  return (
    <Modal wide title={`🧾 ${p.name}`} onClose={onClose} footer={<>
      <button className="btn danger" style={{ marginInlineEnd: 'auto' }} onClick={del}>🗑 {t('delete')}</button>
      {p.source === 'company' && p.status === 'active' && <button className="btn" onClick={() => setPay({ amount: String(p.remaining), discount: '', wallet_id: p.wallet_id, date: todayStr() })}>⚡ {t('inst_payoff')}</button>}
      {p.source === 'company' && p.status === 'active' && <button className="btn primary" onClick={payNext}>✓ {t('inst_pay_now_btn')} {money(p.installment)}</button>}
    </>}>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('inst_installment')}</span><span className="value num">{money(p.installment)}</span><span className="tiny muted">× {p.months}</span></div>
        <div className="card stat"><span className="label">{t('inst_paid')}</span><span className="value num pos">{money(p.paid)}</span><span className="tiny muted">{p.paid_count}/{p.months}</span></div>
        <div className="card stat"><span className="label">{t('inst_remaining')}</span><span className="value num neg">{money(p.remaining)}</span></div>
        <div className="card stat"><span className="label">{t('inst_total_cost')}</span><span className="value num">{money(Number(p.price) + Number(p.interest_amount) + Number(p.admin_fee))}</span><span className="tiny muted">{t('inst_price')}: {money(p.price)}</span></div>
      </div>
      <div className="small muted">
        {p.source === 'card' ? `💳 ${maps.wallets[p.card_wallet_id]?.name || ''}` : `🏢 ${prov?.name || ''} · ${maps.wallets[p.wallet_id]?.name || ''}`}
        {' · '}{fdate(p.start_date)}{Number(p.down_payment) > 0 ? ` · ${t('inst_down')} ${money(p.down_payment)}` : ''}{Number(p.interest_pct) > 0 ? ` · ${p.interest_pct}% ${t('inst_i_' + p.interest_mode)}` : ''}
        {p.category_id && maps.categories[p.category_id] ? ` · ${maps.categories[p.category_id].name}` : ''}
      </div>
      {p.source === 'card' && <div className="tiny muted">{t('inst_card_paid_hint')}</div>}
      <div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>#</th><th>{t('date')}</th><th>{t('amount')}</th><th></th></tr></thead>
        <tbody>{(p.schedule || []).map((x) => {
          const done = x.n <= p.paid_count || p.status === 'done';
          const late = !done && x.due < todayStr();
          return <tr key={x.n}><td>{x.n}</td><td>{fdate(x.due)}</td><td className="num">{money(x.amount)}</td><td className={done ? 'pos' : late ? 'neg' : 'muted'}>{done ? '✓' : late ? '⚠️' : '○'}</td></tr>;
        })}</tbody>
      </table></div>
      {pay && (
        <div className="card soft col" style={{ padding: 12, gap: 8 }}>
          <b>⚡ {t('inst_payoff')}</b>
          <div className="grid g2">
            <Field label={t('inst_payoff_amount')}><NumInput value={pay.amount} onChange={(v) => setPay({ ...pay, amount: v, discount: String(Math.max(0, r2(p.remaining - Number(v || 0)))) })} /></Field>
            <Field label={t('inst_discount')}><NumInput value={pay.discount} onChange={(v) => setPay({ ...pay, discount: v })} /></Field>
            <Field label={t('wallet')}><WalletSelect value={pay.wallet_id} onChange={(v) => setPay({ ...pay, wallet_id: v })} /></Field>
            <Field label={t('date')}><input type="date" className="input" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
          </div>
          <div className="tiny muted">{t('inst_payoff_hint')}</div>
          <div className="row" style={{ gap: 6 }}><button className="btn primary" onClick={payoff}>{t('save')}</button><button className="btn ghost" onClick={() => setPay(null)}>{t('cancel')}</button></div>
        </div>
      )}
    </Modal>
  );
}
