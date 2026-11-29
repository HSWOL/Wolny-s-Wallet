import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, todayStr } from '../util';
import { Modal, Field, NumInput, Empty } from './ui';

const addMonths = (d, k) => {
  const [y, m, dd] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + k, Math.min(dd, last))).toISOString().slice(0, 10);
};

// Real-estate investment: value from a hand-entered price per metre, and the payment plan.
export default function RealEstate({ inv }) {
  const { openTx, changed, toast, toastError, version } = useApp();
  const [plan, setPlan] = useState(null);
  const [priceForm, setPriceForm] = useState(null);
  const [gen, setGen] = useState(null);
  const [editPlan, setEditPlan] = useState(null);
  useEffect(() => { api.get(`/investments/${inv.id}/installments`).then(setPlan).catch(toastError); }, [inv.id, version]); // eslint-disable-line
  const savePlan = async (items) => { try { setPlan(await api.put(`/investments/${inv.id}/installments`, { items })); toast(t('saved')); changed(); } catch (e) { toastError(e); } };
  const savePrice = async () => { try { await api.post(`/investments/${inv.id}/valuations`, { date: priceForm.date, unit_price: priceForm.unit, notes: priceForm.notes }); setPriceForm(null); toast(t('saved')); changed(); } catch (e) { toastError(e); } };
  const generate = () => {
    const items = [];
    if (Number(gen.down) > 0) items.push({ due_date: gen.down_date, amount: Number(gen.down), label: t('re_down') });
    const n = Math.max(0, Number(gen.count) || 0), step = Number(gen.every) || 1;
    for (let i = 0; i < n; i++) items.push({ due_date: addMonths(gen.start, i * step), amount: Number(gen.each), label: `${t('re_inst')} ${i + 1}` });
    if (Number(gen.extra) > 0 && gen.extra_date) items.push({ due_date: gen.extra_date, amount: Number(gen.extra), label: t('re_extra') });
    savePlan(items.sort((a, b) => (a.due_date < b.due_date ? -1 : 1)));
    setGen(null);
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
            <button className="btn" onClick={() => setGen({ down: '', down_date: todayStr(), count: 12, every: 1, each: '', start: addMonths(todayStr(), 1), extra: '', extra_date: '' })}>⚙️ {t('re_make_plan')}</button>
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
      {gen && (
        <Modal title={'⚙️ ' + t('re_make_plan')} onClose={() => setGen(null)} footer={<><button className="btn" onClick={() => setGen(null)}>{t('cancel')}</button><button className="btn primary" disabled={!(Number(gen.each) > 0 || Number(gen.down) > 0)} onClick={generate}>{t('save')}</button></>}>
          {plan?.length > 0 && <div className="small warn">⚠️ {t('re_replace_plan')}</div>}
          <div className="grid g2">
            <Field label={t('re_down')}><NumInput value={gen.down} onChange={(v) => setGen({ ...gen, down: v })} /></Field>
            <Field label={t('date')}><input type="date" className="input" value={gen.down_date} onChange={(e) => setGen({ ...gen, down_date: e.target.value })} /></Field>
            <Field label={t('re_count')}><input type="number" className="input" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value })} /></Field>
            <Field label={t('re_every')}><select className="input" value={gen.every} onChange={(e) => setGen({ ...gen, every: Number(e.target.value) })}>{[[1, 're_monthly'], [3, 're_quarterly'], [6, 're_semi'], [12, 're_yearly']].map(([v, k]) => <option key={v} value={v}>{t(k)}</option>)}</select></Field>
            <Field label={t('re_each')}><NumInput value={gen.each} onChange={(v) => setGen({ ...gen, each: v })} /></Field>
            <Field label={t('re_first')}><input type="date" className="input" value={gen.start} onChange={(e) => setGen({ ...gen, start: e.target.value })} /></Field>
            <Field label={t('re_extra')}><NumInput value={gen.extra} onChange={(v) => setGen({ ...gen, extra: v })} /></Field>
            <Field label={t('date')}><input type="date" className="input" value={gen.extra_date} onChange={(e) => setGen({ ...gen, extra_date: e.target.value })} /></Field>
          </div>
          <div className="small">{t('total')}: <b className="num">{money(Number(gen.down || 0) + Number(gen.count || 0) * Number(gen.each || 0) + Number(gen.extra || 0))}</b></div>
        </Modal>
      )}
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
