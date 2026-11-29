import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, todayStr } from '../util';
import { Modal, Field, NumInput, Empty, WalletSelect } from './ui';

const addMonths = (d, k) => {
  const [y, m, dd] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + k, Math.min(dd, last))).toISOString().slice(0, 10);
};

const dayIn = (y, m, d) => { const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };
// Build the instalment list: down payment, monthly instalments on a fixed day, and periodic payments
// (e.g. every December), until the contract total is reached.
export function buildPlan(g) {
  const total = Number(g.total) || 0;
  const ev = [];
  if (Number(g.down) > 0) ev.push({ due_date: g.down_date || g.start, amount: Number(g.down), label: t('re_down'), kind: 'down' });
  const [fy, fm] = (g.first_month || g.start.slice(0, 7)).split('-').map(Number);
  if (Number(g.monthly) > 0) for (let i = 0; i < 600; i++) ev.push({ due_date: dayIn(fy + Math.floor((fm - 1 + i) / 12), ((fm - 1 + i) % 12) + 1, Number(g.day) || 1), amount: Number(g.monthly), kind: 'm' });
  (g.periodic || []).forEach((p, pi) => {
    if (!(Number(p.amount) > 0)) return;
    const every = Number(p.every) || 12;
    let y = Number(g.start.slice(0, 4)), m = Number(p.month) || 12;
    let d = dayIn(y, m, Number(p.day) || 1);
    while (d <= g.start) { m += every; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12) + 1; d = dayIn(y, m, Number(p.day) || 1); }
    for (let i = 0; i < 200; i++) {
      ev.push({ due_date: d, amount: Number(p.amount), kind: 'p' + pi });
      m += every; y += Math.floor((m - 1) / 12); m = ((m - 1) % 12) + 1; d = dayIn(y, m, Number(p.day) || 1);
    }
  });
  ev.sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : a.kind === 'down' ? -1 : b.kind === 'down' ? 1 : 0));
  const out = []; let cum = 0, mi = 0, pn = {};
  for (const e of ev) {
    if (total > 0 && cum >= total - 0.005) break;
    const amount = total > 0 ? Math.min(e.amount, Math.round((total - cum) * 100) / 100) : e.amount;
    cum += amount;
    const label = e.kind === 'down' ? e.label : e.kind === 'm' ? `${t('re_inst')} ${++mi}` : `${t('re_payment')} ${(pn[e.kind] = (pn[e.kind] || 0) + 1)}`;
    out.push({ due_date: e.due_date, amount, label, kind: e.kind });
    if (!total && out.length > 360) break;
  }
  return out;
}

// Real-estate investment: value from a hand-entered price per metre, and the payment plan.
export default function RealEstate({ inv }) {
  const { data, openTx, changed, toast, toastError, version } = useApp();
  const [plan, setPlan] = useState(null);
  const [priceForm, setPriceForm] = useState(null);
  const [gen, setGen] = useState(null);
  const [editPlan, setEditPlan] = useState(null);
  useEffect(() => { api.get(`/investments/${inv.id}/installments`).then(setPlan).catch(toastError); }, [inv.id, version]); // eslint-disable-line
  const savePlan = async (items) => { try { setPlan(await api.put(`/investments/${inv.id}/installments`, { items })); toast(t('saved')); changed(); } catch (e) { toastError(e); } };
  const savePrice = async () => { try { await api.post(`/investments/${inv.id}/valuations`, { date: priceForm.date, unit_price: priceForm.unit, notes: priceForm.notes }); setPriceForm(null); toast(t('saved')); changed(); } catch (e) { toastError(e); } };
  const genItems = gen ? buildPlan(gen) : [];
  const generate = async () => {
    const today = todayStr();
    const recurring = [];
    if (gen.recurring) {
      const nm = genItems.find((x) => x.kind === 'm' && x.due_date > today);
      if (nm) recurring.push({ name: `${t('re_inst')} · ${inv.name}`, amount: Number(gen.monthly), frequency: 'monthly', every_n: 1, next_due: nm.due_date });
      (gen.periodic || []).forEach((p, pi) => {
        const np = genItems.find((x) => x.kind === 'p' + pi && x.due_date > today);
        const every = Number(p.every) || 12;
        if (np) recurring.push({ name: `${t('re_payment')} · ${inv.name}`, amount: Number(p.amount), frequency: every === 12 ? 'yearly' : 'monthly', every_n: every === 12 ? 1 : every, next_due: np.due_date });
      });
    }
    try {
      const r = await api.post(`/investments/${inv.id}/plan`, { items: genItems.map(({ due_date, amount, label }) => ({ due_date, amount, label })), backfill_wallet_id: gen.backfill ? gen.wallet_id : null, wallet_id: gen.wallet_id, recurring: gen.recurring ? recurring : undefined });
      toast(`${t('saved')} · ${r.installments} ${t('re_inst_n')}${r.backfilled ? ` · ${r.backfilled} ${t('re_backfilled')}` : ''}${r.recurring ? ` · ${r.recurring} ${t('re_to_recurring')}` : ''}`);
      setGen(null); changed();
    } catch (e) { toastError(e); }
  };
  const paid = Number(inv.paid || 0);
  let cum = 0;
  const today = todayStr();
  const rows = (plan || []).map((x) => {
    cum += Number(x.amount);
    const left = Math.max(0, Math.min(Number(x.amount), cum - paid));
    const st = left < 0.005 ? 'paid' : left < Number(x.amount) - 0.005 ? 'partial' : String(x.due_date).slice(0, 10) < today ? 'late' : 'due';
    return { ...x, left, st };
  });
  const stCls = { paid: 'pos', partial: 'warn', late: 'neg', due: '' };
  const pay = (x) => openTx({ type: 'invest_in', investment_id: inv.id, amount: x.left, notes: `${x.label || t('re_inst')} · ${inv.name}` });
  return (
    <>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('re_price_m2')}</span><span className="value num">{inv.unit_price ? money(inv.unit_price) : '—'}</span><span className="tiny muted">{Number(inv.area_m2 || 0)} {t('re_m2')}{inv.unit_info ? ' · ' + inv.unit_info : ''}</span></div>
        <div className="card stat"><span className="label">{t('re_market')}</span><span className="value num">{money(inv.market_value || 0)}</span>{inv.valuation_date && <span className="tiny muted">{fdate(inv.valuation_date)}</span>}</div>
        <div className="card stat"><span className="label">{t('re_paid')}</span><span className="value num">{money(paid)}</span>{inv.paid_pct !== null && inv.paid_pct !== undefined && <span className="tiny muted">{Math.round(inv.paid_pct)}% {t('re_of')} {money(inv.plan_total || 0)}</span>}</div>
        <div className="card stat"><span className="label">{t('re_remaining')}</span><span className="value num neg">{money(inv.remaining || 0)}</span>{inv.overdue > 0 && <span className="tiny neg">{t('re_overdue')}: {money(inv.overdue)}</span>}</div>
        <div className="card stat"><span className="label">{t('re_equity')}</span><span className="value num pos">{money(inv.current_value || 0)}</span><span className="tiny muted">{t('re_equity_hint')}</span></div>
        <div className="card stat"><span className="label">{t('re_gain')}</span><span className={`value num ${(inv.market_value || 0) - (inv.plan_total || 0) < 0 ? 'neg' : 'pos'}`}>{money((inv.market_value || 0) - (inv.plan_total || 0))}</span><span className="tiny muted">{t('re_gain_hint')}</span></div>
      </div>
      <div className="card">
        <div className="card-head row between wrap">
          <h3>🏠 {t('re_plan')}{inv.next_installment ? <span className="small muted"> · {t('re_next')}: {fdate(inv.next_installment.date)} · {money(inv.next_installment.amount)}</span> : null}</h3>
          <div className="row wrap">
            <button className="btn primary" onClick={() => setPriceForm({ date: todayStr(), unit: inv.unit_price || '', notes: '' })}>📐 {t('re_update_price')}</button>
            <button className="btn" onClick={() => { const st = inv.start_date ? String(inv.start_date).slice(0, 10) : todayStr(); setGen({ start: st, down: '', down_date: st, total: inv.contract_price ? String(Number(inv.contract_price)) : '', monthly: '', day: Number(st.slice(8, 10)) || 1, first_month: addMonths(st, 1).slice(0, 7), periodic: [], backfill: true, wallet_id: data.wallets.find((w) => !w.archived)?.id || null, recurring: true }); }}>⚙️ {t('re_make_plan')}</button>
            <button className="btn" onClick={() => setEditPlan((plan || []).map((x) => ({ ...x, due_date: String(x.due_date).slice(0, 10), amount: String(x.amount) })))}>✎</button>
          </div>
        </div>
        {!plan ? <Empty text={t('loading')} /> : !rows.length ? <Empty text={t('re_no_plan')} /> : (
          <table className="tbl">
            <thead><tr><th>#</th><th>{t('date')}</th><th>{t('details')}</th><th>{t('amount')}</th><th>{t('status')}</th><th></th></tr></thead>
            <tbody>{rows.map((x, i) => (
              <tr key={x.id}>
                <td className="muted">{i + 1}</td>
                <td className="nowrap">{fdate(x.due_date)}</td>
                <td>{x.label}</td>
                <td className="num">{money(Number(x.amount))}{x.st === 'partial' && <div className="tiny muted">{t('re_left')}: {money(x.left)}</div>}</td>
                <td className={`small ${stCls[x.st]}`}>{t('re_st_' + x.st)}</td>
                <td>{x.st !== 'paid' && <button className="btn sm primary" onClick={() => pay(x)}>✓ {t('mark_paid')}</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <div className="tiny muted" style={{ marginTop: 8 }}>{t('re_plan_hint')}</div>
      </div>
      {priceForm && (
        <Modal title={'📐 ' + t('re_update_price')} onClose={() => setPriceForm(null)} footer={<><button className="btn" onClick={() => setPriceForm(null)}>{t('cancel')}</button><button className="btn primary" disabled={!(Number(priceForm.unit) > 0)} onClick={savePrice}>{t('save')}</button></>}>
          <div className="grid g2">
            <Field label={t('date')}><input type="date" className="input" value={priceForm.date} onChange={(e) => setPriceForm({ ...priceForm, date: e.target.value })} /></Field>
            <Field label={t('re_price_m2')}><NumInput value={priceForm.unit} onChange={(v) => setPriceForm({ ...priceForm, unit: v })} /></Field>
          </div>
          <div className="small">{t('re_market')}: <b className="num">{money(Number(inv.area_m2 || 0) * Number(priceForm.unit || 0))}</b> <span className="muted">({Number(inv.area_m2 || 0)} {t('re_m2')})</span></div>
          {!(Number(inv.area_m2) > 0) && <div className="small warn">⚠️ {t('re_need_area')}</div>}
          <Field label={t('notes')}><input className="input" value={priceForm.notes} onChange={(e) => setPriceForm({ ...priceForm, notes: e.target.value })} /></Field>
        </Modal>
      )}
      {gen && (() => {
        const today = todayStr();
        const past = genItems.filter((x) => x.due_date <= today);
        const sum = genItems.reduce((a2, x) => a2 + x.amount, 0);
        const setP = (i, patch) => { const p = [...gen.periodic]; p[i] = { ...p[i], ...patch }; setGen({ ...gen, periodic: p }); };
        const MONTHS = Array.from({ length: 12 }, (_, i) => new Date(2000, i, 1).toLocaleString(document.documentElement.lang === 'en' ? 'en' : 'ar-EG', { month: 'long' }));
        return (
          <Modal wide title={'⚙️ ' + t('re_make_plan')} onClose={() => setGen(null)} footer={<><button className="btn" onClick={() => setGen(null)}>{t('cancel')}</button><button className="btn primary" disabled={!genItems.length || (gen.backfill && past.length > 0 && !gen.wallet_id)} onClick={generate}>{t('save')}</button></>}>
            {plan?.length > 0 && <div className="small warn">⚠️ {t('re_replace_plan')}</div>}
            <div className="grid g2">
              <Field label={t('re_purchase_date')}><input type="date" className="input" value={gen.start} onChange={(e) => setGen({ ...gen, start: e.target.value, down_date: e.target.value, first_month: addMonths(e.target.value, 1).slice(0, 7) })} /></Field>
              <Field label={t('re_total')}><NumInput value={gen.total} onChange={(v) => setGen({ ...gen, total: v })} /></Field>
              <Field label={t('re_down')}><NumInput value={gen.down} onChange={(v) => setGen({ ...gen, down: v })} /></Field>
              <Field label={t('re_down_date')}><input type="date" className="input" value={gen.down_date} onChange={(e) => setGen({ ...gen, down_date: e.target.value })} /></Field>
              <Field label={t('re_monthly_amt')}><NumInput value={gen.monthly} onChange={(v) => setGen({ ...gen, monthly: v })} /></Field>
              <Field label={t('re_pay_day')}><select className="input" value={gen.day} onChange={(e) => setGen({ ...gen, day: Number(e.target.value) })}>{Array.from({ length: 31 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></Field>
              <Field label={t('re_first_month')}><input type="month" className="input" value={gen.first_month} onChange={(e) => setGen({ ...gen, first_month: e.target.value })} /></Field>
            </div>
            <div className="card-head" style={{ marginTop: 10 }}><b>{t('re_periodic')}</b><button type="button" className="btn sm" onClick={() => setGen({ ...gen, periodic: [...gen.periodic, { amount: '', every: 12, month: 12, day: 1 }] })}>+ {t('re_add_periodic')}</button></div>
            {gen.periodic.map((p, i) => (
              <div key={i} className="grid g2" style={{ borderTop: '1px dashed var(--border)', paddingTop: 8, marginTop: 6 }}>
                <Field label={t('amount')}><NumInput value={p.amount} onChange={(v) => setP(i, { amount: v })} /></Field>
                <Field label={t('re_every')}><select className="input" value={p.every} onChange={(e) => setP(i, { every: Number(e.target.value) })}>{[[12, 're_yearly'], [6, 're_semi'], [3, 're_quarterly'], [1, 're_monthly']].map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}</select></Field>
                <Field label={t('re_in_month')}><select className="input" value={p.month} onChange={(e) => setP(i, { month: Number(e.target.value) })}>{MONTHS.map((m, k) => <option key={k} value={k + 1}>{m}</option>)}</select></Field>
                <Field label={t('re_pay_day')}><div className="row" style={{ gap: 6 }}><select className="input" value={p.day} onChange={(e) => setP(i, { day: Number(e.target.value) })}>{Array.from({ length: 31 }, (_, k) => <option key={k + 1} value={k + 1}>{k + 1}</option>)}</select><button type="button" className="btn ghost" onClick={() => setGen({ ...gen, periodic: gen.periodic.filter((_, j) => j !== i) })}>✕</button></div></Field>
              </div>
            ))}
            <div className="rp-box" style={{ marginTop: 12 }}>
              <div><b className="num">{genItems.length}</b> {t('re_inst_n')} · {t('total')} <b className="num">{money(sum)}</b>{genItems.length ? <> · {t('re_ends')} <b>{fdate(genItems[genItems.length - 1].due_date)}</b></> : null}</div>
              {!(Number(gen.total) > 0) && <div className="small warn">⚠️ {t('re_total_hint')}</div>}
              {past.length > 0 && <div className="small">{t('re_past')}: <b className="num">{past.length}</b> · <b className="num">{money(past.reduce((a2, x) => a2 + x.amount, 0))}</b></div>}
            </div>
            {past.length > 0 && (
              <div className="row wrap" style={{ gap: 10, marginTop: 8 }}>
                <label className="check"><input type="checkbox" checked={gen.backfill} onChange={(e) => setGen({ ...gen, backfill: e.target.checked })} />{t('re_backfill')}</label>
                {gen.backfill && <div style={{ minWidth: 200 }}><WalletSelect value={gen.wallet_id} onChange={(v) => setGen({ ...gen, wallet_id: v })} /></div>}
              </div>
            )}
            <label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={gen.recurring} onChange={(e) => setGen({ ...gen, recurring: e.target.checked })} />🔁 {t('re_add_recurring')}</label>
            {genItems.length > 0 && (
              <details style={{ marginTop: 8 }}><summary className="small">{t('re_preview_list')}</summary>
                <table className="tbl"><tbody>{genItems.map((x, i) => <tr key={i} className={x.due_date <= today ? 'muted' : ''}><td className="nowrap">{fdate(x.due_date)}</td><td>{x.label}</td><td className="num">{money(x.amount)}</td><td className="tiny">{x.due_date <= today ? (gen.backfill ? '✓ ' + t('re_st_paid') : t('re_st_late')) : ''}</td></tr>)}</tbody></table>
              </details>
            )}
          </Modal>
        );
      })()}
      {editPlan && (
        <Modal wide title={'✎ ' + t('re_plan')} onClose={() => setEditPlan(null)} footer={<><button className="btn" onClick={() => setEditPlan(null)}>{t('cancel')}</button><button className="btn primary" onClick={() => { savePlan(editPlan); setEditPlan(null); }}>{t('save')}</button></>}>
          {editPlan.map((x, i) => (
            <div key={i} className="row" style={{ gap: 6, marginBottom: 6 }}>
              <input type="date" className="input" style={{ width: 150 }} value={x.due_date} onChange={(e) => { const p = [...editPlan]; p[i] = { ...x, due_date: e.target.value }; setEditPlan(p); }} />
              <div style={{ flex: 1 }}><NumInput value={x.amount} onChange={(v) => { const p = [...editPlan]; p[i] = { ...x, amount: v }; setEditPlan(p); }} /></div>
              <input className="input" style={{ flex: 1 }} value={x.label || ''} placeholder={t('details')} onChange={(e) => { const p = [...editPlan]; p[i] = { ...x, label: e.target.value }; setEditPlan(p); }} />
              <button type="button" className="btn ghost" onClick={() => setEditPlan(editPlan.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button type="button" className="btn" onClick={() => setEditPlan([...editPlan, { due_date: todayStr(), amount: '', label: '' }])}>+ {t('re_add_inst')}</button>
          <div className="small" style={{ marginTop: 8 }}>{t('total')}: <b className="num">{money(editPlan.reduce((a, x) => a + Number(x.amount || 0), 0))}</b></div>
        </Modal>
      )}
    </>
  );
}
