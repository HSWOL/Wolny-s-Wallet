import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, todayStr, fileToDataUrl, periodRange } from '../util';
import { Empty, Seg, Modal, Field, WalletSelect, Money, PeriodPicker } from '../components/ui';
import { BarsChart } from '../components/charts';

export default function Codes() {
  const { data, maps, version, changed, toast, toastError, editTx } = useApp();
  const cs = data.settings.codes || {};
  const [rows, setRows] = useState(null);
  const [fil, setFil] = useState('pending');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState('');
  const [bulkAmount, setBulkAmount] = useState(cs.default_amount || '');
  const [pay, setPay] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [period, setPeriod] = useState({ period: '6m', ...periodRange('6m') });
  const [rep, setRep] = useState(null);
  useEffect(() => { api.get('/codes').then(setRows).catch(toastError); }, [version]); // eslint-disable-line
  useEffect(() => {
    if (!cs.investment_id) return;
    api.get('/reports' + qs({ investment_id: cs.investment_id, from: period.from, to: period.to, group: 'month' })).then(setRep).catch(() => {});
  }, [period.from, period.to, version, cs.investment_id]);

  const company = maps.people[cs.company_person_id];
  const pctOf = (c) => (c.commission_pct !== null && c.commission_pct !== undefined ? Number(c.commission_pct) : Number(cs.commission_pct ?? 10));
  const list = (rows || []).filter((c) => (fil === 'all' || c.status === fil) && (!q || c.code.includes(q) || String(c.amount).includes(q) || (c.notes || '').includes(q)));
  const pending = (rows || []).filter((c) => c.status === 'pending');
  const pendingTotal = pending.reduce((a, c) => a + Number(c.amount), 0);

  const addCodes = async () => {
    const codes = bulk.split(/\n|,/).map((l) => l.trim()).filter(Boolean).map((l) => {
      const [code, amount] = l.split(/\s+/);
      return { code, amount: amount || bulkAmount };
    });
    if (!codes.length) return;
    try { await api.post('/codes', { codes }); toast(t('saved')); setAdding(false); setBulk(''); changed(); } catch (e) { toastError(e); }
  };
  const doPay = async () => {
    try {
      const r = await api.post(`/codes/${pay.code.id}/pay`, { ...pay, code: undefined });
      toast(`${t('saved')} · ${t('commission')}: ${money(r.commission)}`);
      setPay(null); changed();
    } catch (e) { toastError(e); }
  };
  const unpay = async (c) => { if (!window.confirm(t('unpay') + '؟')) return; await api.post(`/codes/${c.id}/unpay`); toast(t('saved')); changed(); };
  const del = async (c) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/codes/' + c.id); toast(t('deleted')); changed(); };
  const saveEdit = async () => { try { await api.put('/codes/' + editRow.id, editRow); setEditRow(null); changed(); } catch (e) { toastError(e); } };
  const toggleCancel = async (c) => { await api.put('/codes/' + c.id, { status: c.status === 'cancelled' ? 'pending' : 'cancelled' }); changed(); };

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🔢 {t('codes')}</h1><div className="sub">{t('codes_hint')}</div></div>
        <div className="row"><Link to="/settings/codes" className="btn">⚙ {t('commission_pct')}: {cs.commission_pct ?? 10}%</Link><button className="btn primary" onClick={() => setAdding(true)}>+ {t('add_codes')}</button></div>
      </div>
      {!company && <div className="notice warn">{t('codes_company_missing')} → <Link to="/settings/codes">{t('settings')}</Link></div>}
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('pending')}</span><span className="value num">{pending.length}</span><span className="small muted num">{money(pendingTotal)}</span></div>
        {company && <Link to={`/people/${company.id}`} className="card stat clickable" style={{ color: 'inherit' }}><span className="label">{t('company_balance')} · {company.name}</span><span className={`value num ${company.balance >= 0 ? 'pos' : 'neg'}`}>{money(company.balance)}</span></Link>}
        {rep && <div className="card stat"><span className="label">{t('commission_earned')} · {t('p_' + period.period)}</span><span className="value num pos">{money(rep.totals.income)}</span></div>}
        <div className="card stat"><span className="label">{t('paid')}</span><span className="value num">{(rows || []).filter((c) => c.status === 'paid').length}</span></div>
      </div>

      <div className="card">
        <div className="row wrap" style={{ marginBottom: 10 }}>
          <Seg value={fil} onChange={setFil} options={[{ value: 'pending', label: t('pending') }, { value: 'paid', label: t('paid') }, { value: 'cancelled', label: t('cancelled') }, { value: 'all', label: t('all') }]} />
          <input className="input grow" style={{ minWidth: 160 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty /> : (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th></th><th>{t('code')}</th><th>{t('amount')}</th><th>{t('commission')}</th><th className="hide-m">{t('status')}</th><th></th></tr></thead>
            <tbody>{list.map((c) => {
              const pct = pctOf(c);
              return (
                <tr key={c.id} style={{ opacity: c.status === 'cancelled' ? 0.5 : 1 }}>
                  <td>
                    {c.status === 'pending' && <input type="checkbox" style={{ width: 22, height: 22, accentColor: 'var(--accent)', cursor: 'pointer' }} checked={false} onChange={() => setPay({ code: c, wallet_id: data.wallets.find((w) => !w.archived)?.id, date: todayStr(), commission_pct: pct, funding_wallet_id: null, funding_fee: '', fee: '', notes: '', uploads: [] })} title={t('pay_code')} />}
                    {c.status === 'paid' && <span style={{ fontSize: '1.2rem' }}>✅</span>}
                  </td>
                  <td><b className="num">{c.code}</b>{c.notes && <div className="tiny muted">{c.notes}</div>}</td>
                  <td className="num">{money(c.amount)}</td>
                  <td className="num pos">{money((Number(c.amount) * pct) / 100)} <span className="tiny muted">({pct}%)</span></td>
                  <td className="hide-m small">{t(c.status)}{c.paid_at ? ` · ${fdate(c.paid_at)}` : ''}</td>
                  <td className="nowrap">
                    {c.status === 'paid' && c.transaction_id && <button className="btn sm ghost" onClick={() => editTx(c.transaction_id)}>🧾</button>}
                    {c.status === 'paid' && <button className="btn sm ghost" onClick={() => unpay(c)} title={t('unpay')}>↩</button>}
                    {c.status !== 'paid' && <button className="btn sm ghost" onClick={() => setEditRow({ ...c })}>✎</button>}
                    {c.status !== 'paid' && <button className="btn sm ghost" onClick={() => toggleCancel(c)} title={t('cancelled')}>⊘</button>}
                    <button className="btn sm ghost danger" onClick={() => del(c)}>🗑</button>
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
      </div>

      {rep && (
        <div className="card">
          <div className="row wrap between" style={{ marginBottom: 10 }}><h3>{t('commission_earned')}</h3><PeriodPicker value={period} onChange={setPeriod} /></div>
          <BarsChart data={rep.series} group="month" series={[{ key: 'income', name: t('commission'), color: 'var(--pos)' }]} height={220} />
        </div>
      )}

      {adding && (
        <Modal title={t('add_codes')} onClose={() => setAdding(false)} footer={<><button className="btn" onClick={() => setAdding(false)}>{t('cancel')}</button><button className="btn primary" onClick={addCodes}>{t('save')}</button></>}>
          <Field label={t('default_code_amount')}><input type="number" className="input" value={bulkAmount} onChange={(e) => setBulkAmount(e.target.value)} /></Field>
          <Field label={t('codes')}><textarea className="input" rows={8} style={{ direction: 'ltr' }} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={'123456\n123457\n123458 750'} autoFocus /></Field>
          <div className="small muted">{t('codes_bulk_hint')}</div>
        </Modal>
      )}
      {editRow && (
        <Modal title={t('edit') + ' · ' + t('code')} onClose={() => setEditRow(null)} footer={<><button className="btn" onClick={() => setEditRow(null)}>{t('cancel')}</button><button className="btn primary" onClick={saveEdit}>{t('save')}</button></>}>
          <div className="grid g2">
            <Field label={t('code')}><input className="input" value={editRow.code} onChange={(e) => setEditRow({ ...editRow, code: e.target.value })} /></Field>
            <Field label={t('amount')}><input type="number" className="input" value={editRow.amount} onChange={(e) => setEditRow({ ...editRow, amount: e.target.value })} /></Field>
            <Field label={t('commission_pct')}><input type="number" className="input" value={editRow.commission_pct ?? ''} placeholder={String(cs.commission_pct ?? 10)} onChange={(e) => setEditRow({ ...editRow, commission_pct: e.target.value })} /></Field>
          </div>
          <Field label={t('notes')}><input className="input" value={editRow.notes || ''} onChange={(e) => setEditRow({ ...editRow, notes: e.target.value })} /></Field>
        </Modal>
      )}
      {pay && (
        <Modal title={`${t('pay_code')} #${pay.code.code}`} onClose={() => setPay(null)} footer={<><button className="btn" onClick={() => setPay(null)}>{t('cancel')}</button><button className="btn primary" onClick={doPay}>✓ {t('confirm')}</button></>}>
          <div className="notice small">{t('amount')}: <b className="num">{money(pay.code.amount)}</b> → {company?.name} · {t('commission')}: <b className="num pos">{money((Number(pay.code.amount) * Number(pay.commission_pct || 0)) / 100)}</b></div>
          <div className="grid g2">
            <Field label={t('wallet')}><WalletSelect value={pay.wallet_id} onChange={(v) => setPay({ ...pay, wallet_id: v })} /></Field>
            <Field label={t('date')}><input type="date" className="input" value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
            <Field label={t('commission_pct')}><input type="number" className="input" value={pay.commission_pct} onChange={(e) => setPay({ ...pay, commission_pct: e.target.value })} /></Field>
            <Field label={t('fee')}><input type="number" className="input" value={pay.fee} onChange={(e) => setPay({ ...pay, fee: e.target.value })} /></Field>
            <Field label={t('funding_wallet') + ` (${t('none')}?)`}><WalletSelect value={pay.funding_wallet_id} onChange={(v) => setPay({ ...pay, funding_wallet_id: v })} emptyLabel={t('none')} exclude={pay.wallet_id} /></Field>
            {pay.funding_wallet_id && <Field label={t('funding_fee')}><input type="number" className="input" value={pay.funding_fee} onChange={(e) => setPay({ ...pay, funding_fee: e.target.value })} /></Field>}
          </div>
          <Field label={t('notes')}><input className="input" value={pay.notes} onChange={(e) => setPay({ ...pay, notes: e.target.value })} /></Field>
          <Field label={t('attachments')}>
            <div className="thumbs">
              {pay.uploads.map((u, i) => <div key={i} className="thumb">{u.mime.startsWith('image/') ? <img src={u.data} alt="" /> : '📄'}<button className="x" onClick={() => setPay({ ...pay, uploads: pay.uploads.filter((_, j) => j !== i) })}>✕</button></div>)}
              <label className="thumb" style={{ cursor: 'pointer', borderStyle: 'dashed' }}><span>📷<br />{t('add_images')}</span>
                <input type="file" accept="image/*,application/pdf" multiple hidden onChange={async (e) => { const l = []; for (const f of e.target.files) l.push(await fileToDataUrl(f)); setPay((p) => ({ ...p, uploads: [...p.uploads, ...l] })); }} /></label>
            </div>
          </Field>
        </Modal>
      )}
    </div>
  );
}
