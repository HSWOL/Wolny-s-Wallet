import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate, todayStr, periodRange } from '../util';
import { Money, Empty, Seg, PeriodPicker } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList, { txTitle } from '../components/TxList';
import EntityReport from '../components/EntityReport';

export function personDelta(tx) {
  const amt = Number(tx.amount) * Number(tx.rate || 1);
  const fee = Number(tx.fee || 0) * Number(tx.rate || 1);
  const feeToPerson = ['lend', 'borrow', 'repay_in', 'repay_out'].includes(tx.type) && tx.fee_mode !== 'wallet' ? fee : 0;
  switch (tx.type) {
    case 'lend': case 'repay_out': return amt + feeToPerson;
    case 'borrow': case 'repay_in': return -amt + feeToPerson;
    case 'income': return tx.income_target === 'receivable' ? amt : 0;
    default: return 0;
  }
}

const BalanceLabel = ({ v }) => v > 0.004 ? <span className="pos">{t('they_owe')} <b className="num">{money(v)}</b></span> : v < -0.004 ? <span className="neg">{t('you_owe')} <b className="num">{money(-v)}</b></span> : <span className="muted">{t('settled')}</span>;

export function People() {
  const { data } = useApp();
  const nav = useNavigate();
  const [form, setForm] = useState(null);
  const [q, setQ] = useState('');
  const [fil, setFil] = useState('all');
  const [sort, setSort] = useState('balance');
  const owed = data.people.reduce((a, p) => a + Math.max(0, p.balance), 0);
  const owe = data.people.reduce((a, p) => a + Math.max(0, -p.balance), 0);
  let list = data.people.filter((p) => (!q || p.name.toLowerCase().includes(q.toLowerCase()) || (p.phone || '').includes(q)) &&
    (fil === 'all' || (fil === 'owes' && p.balance > 0.004) || (fil === 'owe' && p.balance < -0.004) || (fil === 'settled' && Math.abs(p.balance) <= 0.004) || (fil === 'company' && p.kind === 'company')));
  list = list.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'count' ? b.tx_count - a.tx_count : Math.abs(b.balance) - Math.abs(a.balance));
  return (
    <>
      <div className="page-head"><div><h1>{t('people')}</h1></div><button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button></div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card stat"><span className="label">{t('owes_you_total')}</span><span className="value num pos">{money(owed)}</span></div>
        <div className="card stat"><span className="label">{t('you_owe_total')}</span><span className="value num neg">{money(owe)}</span></div>
        <div className="card stat"><span className="label">{t('net')}</span><span className="value num">{money(owed - owe)}</span></div>
      </div>
      <div className="card">
        <div className="row wrap" style={{ marginBottom: 10 }}>
          <input className="input grow" style={{ minWidth: 180 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
          <Seg value={fil} onChange={setFil} options={[{ value: 'all', label: t('all') }, { value: 'owes', label: t('they_owe') }, { value: 'owe', label: t('you_owe') }, { value: 'settled', label: t('settled') }, { value: 'company', label: t('k_company') }]} />
          <select className="input" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)}><option value="balance">{t('balance')}</option><option value="name">{t('name')}</option><option value="count">{t('count')}</option></select>
        </div>
        {!list.length ? <Empty /> : (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>{t('name')}</th><th>{t('kind')}</th><th>{t('balance')}</th><th className="hide-m">{t('transactions')}</th></tr></thead>
            <tbody>{list.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => nav('/people/' + p.id)}>
                <td><b>{p.name}</b>{p.phone && <div className="tiny muted num">{p.phone}</div>}</td>
                <td className="small">{t('k_' + p.kind)}</td>
                <td><BalanceLabel v={p.balance} /></td>
                <td className="hide-m num">{p.tx_count}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {form && <EntityForm entity="people" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </>
  );
}

export function PersonDetail() {
  const { id } = useParams();
  const { maps, openTx, changed, toast, toastError } = useApp();
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const p = maps.people[id];
  if (!p) return <Empty />;
  const del = async () => {
    if (!window.confirm(t('confirm_delete'))) return;
    try { await api.del('/people/' + id); undoToast('people', Number(id)); await changed(); nav('/people'); } catch (e) { toastError(e); }
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><div className="sub">{t('k_' + p.kind)}{p.phone ? ' · ' + p.phone : ''}</div><h1>{p.name}</h1></div>
        <div className="row wrap">
          <Link className="btn" to={`/people/${p.id}/statement`} target="_blank">🧾 {t('statement')} PDF</Link>
          <button className="btn" onClick={() => setEdit(true)}>✎ {t('edit')}</button>
          <button className="btn danger" onClick={del}>🗑</button>
        </div>
      </div>
      <div className="grid g2">
        <div className="card stat"><span className="label">{t('balance')}</span><span className="value" style={{ fontSize: '1.4rem' }}><BalanceLabel v={p.balance} /></span></div>
        <div className="card">
          <div className="row wrap">
            <button className="btn" onClick={() => openTx({ type: 'lend', person_id: p.id })}>↑ {t('d_out')}</button>
            <button className="btn" onClick={() => openTx({ type: 'borrow', person_id: p.id })}>↓ {t('d_in')}</button>
          </div>
        </div>
      </div>
      {p.notes && <div className="card small">{p.notes}</div>}
      <EntityReport filter={{ person_id: p.id }} kind="debt" />
      <TxList preset={{ person_id: p.id }} lock={{ person_id: true }} title={t('transactions')} exportName={`person-${p.name}`} invoicePerson={p.id} />
      {edit && <EntityForm entity="people" item={p} onClose={() => setEdit(false)} />}
    </div>
  );
}

export function PersonStatement() {
  const { id } = useParams();
  const { maps, data, toastError } = useApp();
  const [period, setPeriod] = useState({ period: 'all', from: '', to: '' });
  const [all, setAll] = useState(null);
  useEffect(() => { api.get('/transactions' + qs({ person_id: id, limit: 5000, order: 'asc' })).then((r) => setAll(r.items)).catch(toastError); }, [id]); // eslint-disable-line
  const p = maps.people[id];
  const rows = useMemo(() => {
    if (!all) return null;
    let opening = 0; const out = [];
    let run = 0;
    for (const tx of all) {
      const d = personDelta(tx);
      if (period.from && tx.date < period.from) { opening += d; continue; }
      if (period.to && tx.date > period.to) continue;
      out.push({ tx, d });
    }
    run = opening;
    for (const r of out) { run += r.d; r.run = run; }
    return { opening, closing: run, out };
  }, [all, period]);
  if (!p) return <Empty />;
  return (
    <div className="content" style={{ maxWidth: 900 }}>
      <div className="row between no-print" style={{ marginBottom: 16 }}>
        <PeriodPicker value={period} onChange={setPeriod} />
        <button className="btn primary" onClick={() => window.print()}>🖨 {t('print_pdf')}</button>
      </div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 16 }}>
          <div><h1>{t('statement')}: {p.name}</h1><div className="muted small">{period.from ? `${fdate(period.from)} → ${fdate(period.to || todayStr())}` : t('p_all')}</div></div>
          <div style={{ textAlign: 'end' }}><b>{t('app_name')}</b><div className="tiny muted">{t('print_date')}: {fdate(todayStr())}</div></div>
        </div>
        {!rows ? <Empty text={t('loading')} /> : (
          <>
            <table className="tbl">
              <thead><tr><th>{t('date')}</th><th>{t('details')}</th><th>{t('reference_no')}</th><th>{t('debit_owed')}</th><th>{t('credit_owed')}</th><th>{t('running_balance')}</th></tr></thead>
              <tbody>
                <tr><td colSpan={5}><b>{t('opening')}</b></td><td className="num"><b>{money(rows.opening)}</b></td></tr>
                {rows.out.map(({ tx, d, run }) => (
                  <tr key={tx.id}>
                    <td className="nowrap">{fdate(tx.date)}</td>
                    <td>{txTitle(tx, maps)}{tx.notes ? <div className="tiny muted">{tx.notes}</div> : null}{tx.splits?.length ? <div className="tiny muted">{tx.splits.map((s) => `${s.label || maps.categories[s.category_id]?.name || ''}: ${money(s.amount, false)}`).join(' · ')}</div> : null}</td>
                    <td className="small num">{tx.reference_no || ''}</td>
                    <td className="num pos">{d > 0 ? money(d, false) : ''}</td>
                    <td className="num neg">{d < 0 ? money(-d, false) : ''}</td>
                    <td className="num">{money(run, false)}</td>
                  </tr>
                ))}
                <tr><td colSpan={5}><b>{t('closing')}</b></td><td className="num"><b>{money(rows.closing)}</b></td></tr>
              </tbody>
            </table>
            <div style={{ marginTop: 16 }}><BalanceLabel v={rows.closing} /></div>
          </>
        )}
      </div>
    </div>
  );
}
