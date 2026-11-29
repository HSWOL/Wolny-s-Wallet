import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate, todayStr } from '../util';
import { Money, Empty, Modal, Field } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList from '../components/TxList';
import EntityReport from '../components/EntityReport';
import RealEstate from '../components/RealEstate';

const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);

export function Investments() {
  const { data } = useApp();
  const nav = useNavigate();
  const [form, setForm] = useState(null);
  const list = data.investments;
  const totals = list.filter((i) => i.status !== 'closed').reduce((a, i) => ({ capital: a.capital + i.capital, value: a.value + i.current_value, profit: a.profit + i.profit_total }), { capital: 0, value: 0, profit: 0 });
  return (
    <>
      <div className="page-head"><h1>{t('investments')}</h1><button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button></div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card stat"><span className="label">{t('capital')}</span><span className="value num">{money(totals.capital)}</span></div>
        <div className="card stat"><span className="label">{t('current_value')}</span><span className="value num">{money(totals.value)}</span></div>
        <div className="card stat"><span className="label">{t('income_total')}</span><span className="value num pos">{money(totals.profit)}</span></div>
      </div>
      {!list.length ? <Empty /> : (
        <div className="card"><div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>{t('name')}</th><th>{t('type')}</th><th>{t('capital')}</th><th>{t('current_value')}</th><th>{t('profit')}</th><th>{t('roi')}</th><th>{t('status')}</th></tr></thead>
          <tbody>{list.map((i) => (
            <tr key={i.id} className="clickable" onClick={() => nav('/investments/' + i.id)}>
              <td><b>{i.name}</b></td><td className="small">{t('i_' + i.type)}</td><td><Money v={i.capital} /></td><td><Money v={i.current_value} /></td>
              <td><Money v={i.profit_total} cls={i.profit_total >= 0 ? 'pos' : 'neg'} /></td><td className="num">{pct(i.total_roi)}</td><td className="small">{t(i.status)}</td>
            </tr>
          ))}</tbody>
        </table></div></div>
      )}
      {form && <EntityForm entity="investments" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </>
  );
}

export function InvestmentDetail() {
  const { id } = useParams();
  const { maps, openTx, changed, toast, toastError, version } = useApp();
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const [vals, setVals] = useState([]);
  const [valForm, setValForm] = useState(null);
  const inv = maps.investments[id];
  useEffect(() => { api.get(`/investments/${id}/valuations`).then(setVals).catch(() => {}); }, [id, version]);
  if (!inv) return <Empty />;
  const del = async () => {
    if (!window.confirm(t('confirm_delete'))) return;
    try { await api.del('/investments/' + id); undoToast('investments', Number(id)); await changed(); nav('/investments'); } catch (e) { toastError(e); }
  };
  const saveVal = async () => {
    try { await api.post(`/investments/${id}/valuations`, valForm); setValForm(null); toast(t('saved')); changed(); } catch (e) { toastError(e); }
  };
  const delVal = async (vid) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/valuations/' + vid); changed(); };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><div className="sub">{t('investment')} · {t('i_' + inv.type)} · {t(inv.status)}{inv.start_date ? ' · ' + fdate(inv.start_date) : ''}</div><h1>{inv.name}</h1></div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => openTx({ type: 'income', investment_id: inv.id })}>+ {t('add_income_from')}</button>
          <button className="btn" onClick={() => openTx({ type: 'invest_in', investment_id: inv.id })}>📈 {t('ts_invest_in')}</button>
          <button className="btn" onClick={() => openTx({ type: 'invest_out', investment_id: inv.id })}>📤 {t('ts_invest_out')}</button>
          {inv.type !== 'real_estate' && <button className="btn" onClick={() => setValForm({ date: todayStr(), value: inv.current_value, notes: '' })}>💹 {t('update_value')}</button>}
          <button className="btn" onClick={() => setEdit(true)}>✎</button>
          <button className="btn danger" onClick={del}>🗑</button>
        </div>
      </div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('capital')}</span><span className="value num">{money(inv.capital)}</span></div>
        <div className="card stat"><span className="label">{t('current_value')}</span><span className="value num">{money(inv.current_value)}</span>{inv.valuation_date && <span className="tiny muted">{fdate(inv.valuation_date)}</span>}</div>
        <div className="card stat"><span className="label">{t('income_total')}</span><span className="value num pos">{money(inv.income_total)}</span></div>
        <div className="card stat"><span className="label">{t('unrealized')}</span><span className={`value num ${inv.unrealized < 0 ? 'neg' : 'pos'}`}>{money(inv.unrealized)}</span></div>
        <div className="card stat"><span className="label">{t('contributed')}</span><span className="value num">{money(inv.contributed)}</span></div>
        <div className="card stat"><span className="label">{t('withdrawn')}</span><span className="value num">{money(inv.withdrawn)}</span></div>
        <div className="card stat"><span className="label">{t('reinvested')}</span><span className="value num">{money(inv.reinvested)}</span></div>
        <div className="card stat"><span className="label">{t('roi')}</span><span className="value num">{pct(inv.total_roi)}</span></div>
      </div>
      {inv.type === 'real_estate' && <RealEstate inv={inv} />}
      <EntityReport filter={{ investment_id: inv.id }} extra={(r) => {
        const s = r.investments.find((x) => x.id === inv.id);
        return s ? <>
          <div className="stat"><span className="label">{t('period_profit')}</span><span className={`value num ${s.period_profit < 0 ? 'neg' : 'pos'}`}>{money(s.period_profit)}</span></div>
          <div className="stat"><span className="label">{t('roi')} · {t('period')}</span><span className="value num">{pct(s.period_roi)}</span></div>
        </> : null;
      }} />
      {vals.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>{t('valuations')}</h3></div>
          <table className="tbl"><tbody>{vals.map((v) => <tr key={v.id}><td>{fdate(v.date)}</td><td className="num">{money(v.value, inv.currency)}{v.unit_price ? <div className="tiny muted">{money(v.unit_price)} / {t('re_m2')}</div> : null}</td><td className="small muted">{v.notes}</td><td><button className="btn sm ghost" onClick={() => delVal(v.id)}>✕</button></td></tr>)}</tbody></table>
        </div>
      )}
      <TxList preset={{ investment_id: inv.id }} lock={{ investment_id: true }} title={t('transactions')} exportName={`investment-${inv.name}`} invoiceFor={{ kind: 'investment', id: inv.id }} />
      {edit && <EntityForm entity="investments" item={inv} onClose={() => setEdit(false)} />}
      {valForm && (
        <Modal title={t('update_value')} onClose={() => setValForm(null)} footer={<><button className="btn" onClick={() => setValForm(null)}>{t('cancel')}</button><button className="btn primary" onClick={saveVal}>{t('save')}</button></>}>
          <div className="grid g2">
            <Field label={t('date')}><input type="date" className="input" value={valForm.date} onChange={(e) => setValForm({ ...valForm, date: e.target.value })} /></Field>
            <Field label={`${t('current_value')} (${inv.currency})`}><input type="number" className="input" value={valForm.value} onChange={(e) => setValForm({ ...valForm, value: e.target.value })} /></Field>
          </div>
          <Field label={t('notes')}><input className="input" value={valForm.notes} onChange={(e) => setValForm({ ...valForm, notes: e.target.value })} /></Field>
        </Modal>
      )}
    </div>
  );
}
