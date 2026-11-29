import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate, ftime, todayStr, periodRange } from '../util';
import { Money, Empty, Seg, PeriodPicker } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList, { txTitle } from '../components/TxList';
import EntityReport from '../components/EntityReport';
import ShareBar from '../components/ShareBar';
import StatementOptions, { stmtOpts } from '../components/StatementOptions';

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
  const { maps, data, toastError, saveSettings } = useApp();
  const [period, setPeriod] = useState({ period: 'all', from: '', to: '' });
  const [all, setAll] = useState(null);
  const [opts, setOpts] = useState(() => stmtOpts(data.settings));
  const [showOpts, setShowOpts] = useState(false);
  const docRef = useRef(null);
  useEffect(() => { api.get('/transactions' + qs({ person_id: id, limit: 5000, order: 'asc' })).then((r) => setAll(r.items)).catch(toastError); }, [id]); // eslint-disable-line
  const p = maps.people[id];
  const rows = useMemo(() => {
    if (!all) return null;
    let opening = 0; const out = [];
    let run = 0, given = 0, got = 0;
    for (const tx of all) {
      const d = personDelta(tx);
      if (period.from && tx.date < period.from) { opening += d; continue; }
      if (period.to && tx.date > period.to) continue;
      if (Math.abs(d) < 0.0001) continue;
      out.push({ tx, d });
      if (d > 0) given += d; else got -= d;
    }
    run = opening;
    for (const r of out) { run += r.d; r.run = run; }
    return { opening, closing: run, out, given, got };
  }, [all, period]);
  if (!p) return <Empty />;
  const setO = (v) => { setOpts(v); saveSettings({ statement_options: v }); };
  const owner = (p.invoice_from || '').trim() || (data.settings.invoice_name || '').trim() || t('app_name');
  const range = period.from ? `${fdate(period.from)} → ${fdate(period.to || todayStr())}` : t('p_all');
  const due = (v) => (v > 0.004 ? `${t('they_owe')}` : v < -0.004 ? `${t('you_owe')}` : t('settled'));
  const detailed = opts.mode !== 'summary';
  const waText = rows ? `${t('statement')} ${owner} → ${p.name}\n${range}\n${t('closing')}: ${money(Math.abs(rows.closing))} (${due(rows.closing)})` : '';
  return (
    <div className="content print-page" style={{ maxWidth: 900 }}>
      <div className="col no-print" style={{ gap: 12, marginBottom: 16 }}>
        <div className="row between wrap" style={{ gap: 10 }}>
          <PeriodPicker value={period} onChange={setPeriod} />
          <button type="button" className="btn" onClick={() => setShowOpts(!showOpts)}>⚙️ {t('stmt_contents')}</button>
        </div>
        {showOpts && <div className="card"><StatementOptions value={opts} onChange={setO} /></div>}
        <ShareBar docRef={docRef} fileName={`${t('statement')}-${p.name}-${todayStr()}`} phone={p.phone} text={waText} disabled={!rows} />
      </div>
      {!rows ? <Empty text={t('loading')} /> : (
        <div className="inv-scroll">
          <div className="invoice" ref={docRef} dir={document.dir}>
            <div className="inv-head">
              <div><div className="inv-title">{t('statement')}</div><div className="inv-muted">{range}</div></div>
              <div style={{ textAlign: 'end' }}><div className="inv-owner">{owner}</div><div className="inv-muted">{t('print_date')}: {fdate(todayStr())}</div></div>
            </div>
            <div className="inv-party">
              <div><div className="inv-muted">{t('inv_to')}</div><b>{p.name}</b>{opts.phone && p.phone && <div className="inv-muted" dir="ltr">{p.phone}</div>}</div>
              <div style={{ textAlign: 'end' }}><div className="inv-muted">{t('stmt_count')}</div><b className="num">{rows.out.length}</b></div>
            </div>
            {detailed && (
              <table className="inv-tbl">
                <thead><tr><th>{t('date')}</th><th>{t('details')}</th>{opts.reference && <th>{t('reference_no')}</th>}<th style={{ textAlign: 'end' }}>{t('debit_owed')}</th><th style={{ textAlign: 'end' }}>{t('credit_owed')}</th>{opts.running && <th style={{ textAlign: 'end' }}>{t('running_balance')}</th>}</tr></thead>
                <tbody>
                  <tr><td colSpan={2 + (opts.reference ? 1 : 0) + 2}><b>{t('opening')}</b></td>{opts.running && <td style={{ textAlign: 'end' }} className="num"><b>{money(rows.opening, false)}</b></td>}</tr>
                  {rows.out.map(({ tx, d, run }) => (
                    <tr key={tx.id}>
                      <td className="inv-nowrap">{fdate(tx.date)}{opts.time && tx.time && <div className="inv-muted">{ftime(tx.time)}</div>}</td>
                      <td>{txTitle(tx, maps)}
                        {opts.category && tx.category_id && maps.categories[tx.category_id] && <div className="inv-muted">{maps.categories[tx.category_id].name}</div>}
                        {opts.notes && tx.notes && <div className="inv-muted">{tx.notes}</div>}
                        {opts.splits && tx.splits?.length > 0 && <div className="inv-splits">{tx.splits.map((s) => <div key={s.id} className="inv-split"><span>•{'\u00a0'}{s.label || maps.categories[s.category_id]?.name || t('split')}</span><span className="num">{money(Number(s.amount), false)}</span></div>)}</div>}
                      </td>
                      {opts.reference && <td className="inv-muted num">{tx.reference_no || ''}</td>}
                      <td style={{ textAlign: 'end' }} className="num inv-pos">{d > 0 ? money(d, false) : ''}</td>
                      <td style={{ textAlign: 'end' }} className="num inv-neg">{d < 0 ? money(-d, false) : ''}</td>
                      {opts.running && <td style={{ textAlign: 'end' }} className="num">{money(run, false)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="inv-sum">
              <div><span>{t('opening')}</span><span><b className="num">{money(Math.abs(rows.opening))}</b><small>{due(rows.opening)}</small></span></div>
              <div><span>{t('debit_owed')}</span><span className="num inv-pos">{money(rows.given)}</span></div>
              <div><span>{t('credit_owed')}</span><span className="num inv-neg">{money(rows.got)}</span></div>
              <div className="inv-grand"><span>{t('closing')}</span><span><b className="num">{money(Math.abs(rows.closing))}</b><small>{due(rows.closing)}</small></span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
