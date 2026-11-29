import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate, todayStr, fileToDataUrl, periodRange } from '../util';
import { Empty, Seg, Modal, Field, WalletSelect, PeriodPicker, MultiSelect, EntitySelect } from '../components/ui';
import { BarsChart } from '../components/charts';
import ShareBar from '../components/ShareBar';
import StatementOptions, { stmtOpts } from '../components/StatementOptions';

// A "slot" is the code the employee sent; replacements live in the same slot and count once.
export function buildSlots(rows) {
  const byId = Object.fromEntries(rows.map((c) => [c.id, c]));
  const childOf = {};
  for (const c of rows) if (c.replaces_id && byId[c.replaces_id]) childOf[c.replaces_id] = c;
  const slots = [];
  for (const c of rows) {
    if (c.replaces_id && byId[c.replaces_id]) continue;
    const chain = [c];
    let cur = c;
    while (childOf[cur.id] && chain.length < 20) { cur = childOf[cur.id]; chain.push(cur); }
    const active = chain[chain.length - 1];
    const state = active.status === 'expired' ? 'needs_replacement' : active.status;
    slots.push({ id: c.id, root: c, chain, active, state, created: String(c.created_at).slice(0, 10) });
  }
  return slots;
}

export default function Codes() {
  const { data, maps, version, changed, toast, toastError, editTx } = useApp();
  const cs = data.settings.codes || {};
  const mk = Object.fromEntries((data.marketers || []).map((m) => [m.id, m]));
  const activeMarketers = (data.marketers || []).filter((m) => m.active);
  const [rows, setRows] = useState(null);
  const [fil, setFil] = useState('pending');
  const listRef = useRef(null);
  const show = (state) => { setFil(state); setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); };
  const onCls = (state) => `card stat clickable${fil === state ? ' on' : ''}`;
  const [mFil, setMFil] = useState([]);
  const [q, setQ] = useState('');
  const [period, setPeriod] = useState({ period: 'all', from: '', to: '' });
  const [adding, setAdding] = useState(null);
  const [pay, setPay] = useState(null);
  const [editRow, setEditRow] = useState(null);
  const [replace, setReplace] = useState(null);
  const [chartPeriod, setChartPeriod] = useState({ period: '6m', ...periodRange('6m') });
  const [rep, setRep] = useState(null);
  useEffect(() => { api.get('/codes').then(setRows).catch(toastError); }, [version]); // eslint-disable-line
  useEffect(() => {
    if (!cs.investment_id) return;
    api.get('/reports' + qs({ investment_id: cs.investment_id, from: chartPeriod.from, to: chartPeriod.to, group: 'month' })).then(setRep).catch(() => {});
  }, [chartPeriod.from, chartPeriod.to, version, cs.investment_id]);

  const today = todayStr();
  const company = maps.people[cs.company_person_id];
  const pctOf = (c) => (c.commission_pct !== null && c.commission_pct !== undefined ? Number(c.commission_pct) : Number(cs.commission_pct ?? 10));
  const slots = useMemo(() => buildSlots(rows || []), [rows]);
  const inPeriod = (s) => (!period.from || s.created >= period.from) && (!period.to || s.created <= period.to);
  const scoped = slots.filter((s) => inPeriod(s) && (!mFil.length || mFil.map(String).includes(String(s.root.marketer_id ?? 'none'))));
  const list = scoped.filter((s) => (fil === 'all' || s.state === fil) && (!q || s.chain.some((c) => c.code.includes(q) || (c.notes || '').includes(q)) || String(s.active.amount).includes(q) || (mk[s.root.marketer_id]?.name || '').includes(q)));
  const counts = { pending: 0, paid: 0, needs_replacement: 0, cancelled: 0 };
  for (const s of scoped) counts[s.state] = (counts[s.state] || 0) + 1;
  const pendingTotal = scoped.filter((s) => s.state === 'pending').reduce((a, s) => a + Number(s.active.amount), 0);

  const summary = useMemo(() => {
    const m = {};
    for (const s of scoped) {
      const k = s.root.marketer_id || 'none';
      m[k] ||= { id: k, slots: 0, paid: 0, pending: 0, needs: 0, replacements: 0, paid_amount: 0, commission: 0 };
      const r = m[k];
      r.slots++; r.replacements += s.chain.length - 1;
      if (s.state === 'paid') { r.paid++; r.paid_amount += Number(s.active.amount); r.commission += (Number(s.active.amount) * pctOf(s.active)) / 100; }
      if (s.state === 'pending') r.pending++;
      if (s.state === 'needs_replacement') r.needs++;
    }
    return Object.values(m).sort((a, b) => b.slots - a.slots);
  }, [scoped]); // eslint-disable-line

  const addCodes = async () => {
    const codes = adding.text.split(/\n|,/).map((l) => l.trim()).filter(Boolean).map((l) => { const [code, amount] = l.split(/\s+/); return { code, amount: amount || adding.amount }; });
    if (!codes.length) return;
    try { await api.post('/codes', { codes, marketer_id: adding.marketer_id, expires_at: adding.expires_at }); toast(t('saved')); setAdding(null); changed(); } catch (e) { toastError(e); }
  };
  const doPay = async () => {
    try { const r = await api.post(`/codes/${pay.code.id}/pay`, { ...pay, code: undefined }); toast(`${t('saved')} · ${t('commission')}: ${money(r.commission)}`); setPay(null); changed(); } catch (e) { toastError(e); }
  };
  const act = async (url, confirmMsg) => { if (confirmMsg && !window.confirm(confirmMsg)) return; try { await api.post(url); toast(t('saved')); changed(); } catch (e) { toastError(e); } };
  const del = async (c) => { if (!window.confirm(c.status === 'paid' ? t('confirm_delete_paid_code') : t('confirm_delete'))) return; await api.del('/codes/' + c.id); undoToast('codes', Number(c.id)); changed(); };
  const saveEdit = async () => { try { await api.put('/codes/' + editRow.id, editRow); setEditRow(null); changed(); } catch (e) { toastError(e); } };
  const doReplace = async () => { try { await api.post(`/codes/${replace.orig.id}/replace`, replace); toast(t('saved')); setReplace(null); changed(); } catch (e) { toastError(e); } };
  const openPay = (c) => setPay({ code: c, wallet_id: data.wallets.find((w) => !w.archived)?.id, date: today, commission_pct: pctOf(c), funding_wallet_id: null, funding_fee: '', fee: '', notes: '', uploads: [] });

  const exportXlsx = async () => {
    const XLSX = await import('@e965/xlsx');
    const rowsX = list.map((s) => ({
      [t('code')]: s.root.code,
      [t('replaced_by')]: s.chain.slice(1).map((c) => c.code).join(' → '),
      [t('marketer')]: mk[s.root.marketer_id]?.name || '',
      [t('amount')]: Number(s.active.amount),
      [t('commission')]: (Number(s.active.amount) * pctOf(s.active)) / 100,
      [t('status')]: t(s.state),
      [t('expires_at')]: s.active.expires_at || '',
      [t('paid_on')]: s.active.paid_at || '',
      [t('date')]: s.created,
      [t('notes')]: s.chain.map((c) => c.notes).filter(Boolean).join(' | '),
    }));
    const ws = XLSX.utils.json_to_sheet(rowsX);
    const ws2 = XLSX.utils.json_to_sheet(summary.map((r) => ({ [t('marketer')]: r.id === 'none' ? t('no_marketer') : mk[r.id]?.name, [t('slots')]: r.slots, [t('paid')]: r.paid, [t('pending')]: r.pending, [t('needs_replacement')]: r.needs, [t('replacements')]: r.replacements, [t('paid_amount')]: r.paid_amount, [t('commission')]: r.commission })));
    if (document.dir === 'rtl') { ws['!views'] = [{ RTL: true }]; ws2['!views'] = [{ RTL: true }]; }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, t('codes').slice(0, 30));
    XLSX.utils.book_append_sheet(wb, ws2, t('per_marketer').slice(0, 30));
    wb.Workbook = { Views: [{ RTL: document.dir === 'rtl' }] };
    XLSX.writeFile(wb, `codes-${today}.xlsx`);
  };

  const expiryCell = (c) => {
    if (!c.expires_at) return <span className="muted">—</span>;
    const left = Math.round((new Date(c.expires_at) - new Date(today)) / 86400000);
    const warn = c.status === 'pending' && left < 0 ? 'neg' : c.status === 'pending' && left <= Number(data.settings.notifications?.code_expiry_days ?? 2) ? 'warn' : '';
    return <span className={`small nowrap ${warn}`}>{fdate(c.expires_at)}{warn === 'neg' ? ` ⚠ ${t('past_expiry')}` : warn === 'warn' ? ` ⏳` : ''}</span>;
  };

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🔢 {t('codes')}</h1><div className="sub">{t('codes_hint')}</div></div>
        <div className="row wrap">
          <Link to="/settings/codes" className="btn">⚙ {t('commission_pct')}: {cs.commission_pct ?? 10}% · {t('marketers')}</Link>
          <button className="btn" onClick={exportXlsx}>⬇ Excel</button>
          <button className="btn primary" onClick={() => setAdding({ text: '', amount: cs.default_amount || '', marketer_id: mFil.length === 1 && mFil[0] !== 'none' ? Number(mFil[0]) : null, expires_at: '' })}>+ {t('add_codes')}</button>
        </div>
      </div>
      {!company && <div className="notice warn">{t('codes_company_missing')} → <Link to="/settings/codes">{t('settings')}</Link></div>}
      <div className="kpi-row">
        <div className={onCls('pending')} onClick={() => show('pending')}><span className="label">{t('pending')}</span><span className="value num">{counts.pending}</span><span className="small muted num">{money(pendingTotal)}</span></div>
        <div className={onCls('needs_replacement')} onClick={() => show('needs_replacement')}><span className="label">{t('expired_needs_replacement')}</span><span className={`value num ${counts.needs_replacement ? 'warn' : ''}`}>{counts.needs_replacement}</span></div>
        <div className={onCls('paid')} onClick={() => show('paid')}><span className="label">{t('paid')}</span><span className="value num">{counts.paid}</span></div>
        {company && <Link to={`/people/${company.id}`} className="card stat clickable" style={{ color: 'inherit' }}><span className="label">{t('company_balance')} · {company.name}</span><span className={`value num ${company.balance >= 0 ? 'pos' : 'neg'}`}>{money(company.balance)}</span></Link>}
      </div>

      <div className="card" ref={listRef} style={{ scrollMarginTop: 80 }}>
        <div className="col" style={{ gap: 10, marginBottom: 10 }}>
          <div className="row wrap">
            <Seg value={fil} onChange={setFil} options={[{ value: 'pending', label: `${t('pending')} (${counts.pending})` }, { value: 'needs_replacement', label: `${t('needs_replacement')} (${counts.needs_replacement})` }, { value: 'paid', label: `${t('paid')} (${counts.paid})` }, { value: 'cancelled', label: t('cancelled') }, { value: 'all', label: t('all') }]} />
          </div>
          <div className="row wrap">
            <input className="input grow" style={{ minWidth: 160 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
            <div style={{ minWidth: 180 }}><MultiSelect value={mFil} onChange={setMFil} placeholder={`${t('marketers')}: ${t('all')}`} options={[...(data.marketers || []).map((m) => ({ value: m.id, label: m.name })), { value: 'none', label: t('no_marketer') }]} /></div>
            <PeriodPicker value={period} onChange={setPeriod} />
          </div>
          {period.period !== 'all' && <div className="tiny muted">{t('filter_by_created')}</div>}
        </div>
        {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty /> : (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th></th><th>{t('code')}</th><th>{t('marketer')}</th><th>{t('amount')}</th><th className="hide-m">{t('commission')}</th><th>{t('expires_at')}</th><th className="hide-m">{t('status')}</th><th></th></tr></thead>
            <tbody>{list.map((s) => {
              const c = s.active;
              const pct = pctOf(c);
              return (
                <tr key={s.id} style={{ opacity: s.state === 'cancelled' ? 0.5 : 1 }}>
                  <td>
                    {c.status === 'pending' && <input type="checkbox" style={{ width: 22, height: 22, accentColor: 'var(--accent)', cursor: 'pointer' }} checked={false} onChange={() => openPay(c)} title={t('pay_code')} />}
                    {c.status === 'paid' && <span style={{ fontSize: '1.2rem' }}>✅</span>}
                    {c.status === 'expired' && <span style={{ fontSize: '1.2rem' }} title={t('expired')}>⌛</span>}
                  </td>
                  <td>
                    {s.chain.length > 1 && <div className="tiny muted">{s.chain.slice(0, -1).map((x) => <span key={x.id} style={{ textDecoration: 'line-through', marginInlineEnd: 6 }} className="num">{x.code}</span>)}→</div>}
                    <b className="num">{c.code}</b>
                    {s.chain.length > 1 && <div className="tiny" style={{ color: 'var(--info)' }}>{t('replacement_for')} <bdi>{s.root.code}</bdi></div>}
                    {c.notes && <div className="tiny muted">{c.notes}</div>}
                  </td>
                  <td className="small">{mk[s.root.marketer_id]?.name || <span className="muted">—</span>}</td>
                  <td className="num">{money(c.amount)}</td>
                  <td className="num pos hide-m">{money((Number(c.amount) * pct) / 100)} <span className="tiny muted">({pct}%)</span></td>
                  <td>{expiryCell(c)}</td>
                  <td className="hide-m small">{t(s.state)}{c.paid_at ? ` · ${fdate(c.paid_at)}` : ''}</td>
                  <td className="nowrap">
                    {c.status === 'paid' && c.transaction_id && <button className="btn sm ghost" onClick={() => editTx(c.transaction_id)}>🧾</button>}
                    {c.status === 'paid' && <button className="btn sm ghost" onClick={() => act(`/codes/${c.id}/unpay`, t('unpay') + '؟')} title={t('unpay')}>↩</button>}
                    {c.status === 'pending' && <button className="btn sm ghost" onClick={() => act(`/codes/${c.id}/expire`, `${t('mark_expired')}: ${c.code}؟`)} title={t('mark_expired')}>⌛</button>}
                    {c.status === 'expired' && <button className="btn sm primary" onClick={() => setReplace({ orig: c, code: '', expires_at: '', amount: c.amount, notes: '' })}>+ {t('add_replacement')}</button>}
                    {c.status === 'expired' && <button className="btn sm ghost" onClick={() => act(`/codes/${c.id}/unexpire`)} title={t('unexpire')}>↺</button>}
                    {['pending', 'cancelled'].includes(c.status) && <button className="btn sm ghost" onClick={() => setEditRow({ ...c, marketer_id: s.root.marketer_id })}>✎</button>}
                    {['pending', 'cancelled'].includes(c.status) && <button className="btn sm ghost" onClick={async () => { await api.put('/codes/' + c.id, { status: c.status === 'cancelled' ? 'pending' : 'cancelled' }); changed(); }} title={t('cancelled')}>⊘</button>}
                    <button className="btn sm ghost danger" onClick={() => del(c)}>🗑</button>
                  </td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
        <div className="tiny muted" style={{ marginTop: 8 }}>ℹ {t('codes_slot_hint')}</div>
      </div>

      {summary.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>👥 {t('per_marketer')}</h3><span className="tiny muted">{t('p_' + period.period)}</span></div>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>{t('marketer')}</th><th>{t('slots')}</th><th>{t('paid')}</th><th>{t('pending')}</th><th>{t('needs_replacement')}</th><th className="hide-m">{t('replacements')}</th><th>{t('paid_amount')}</th><th className="hide-m">{t('commission')}</th></tr></thead>
            <tbody>{summary.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => setMFil(r.id === 'none' ? ['none'] : [r.id])}>
                <td><b>{r.id === 'none' ? t('no_marketer') : mk[r.id]?.name}</b>{r.id !== 'none' && <Link className="btn sm ghost" title={t('statement')} onClick={(e) => e.stopPropagation()} to={`/marketers/${r.id}/statement${period.from ? `?from=${period.from}&to=${period.to || ''}` : ''}`} target="_blank">🧾 PDF</Link>}</td>
                <td className="num"><b>{r.slots}</b></td><td className="num">{r.paid}</td><td className="num">{r.pending}</td>
                <td className={`num ${r.needs ? 'warn' : ''}`}>{r.needs}</td><td className="num hide-m">{r.replacements}</td>
                <td className="num">{money(r.paid_amount)}</td><td className="num pos hide-m">{money(r.commission)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      {rep && (
        <div className="card">
          <div className="row wrap between" style={{ marginBottom: 10 }}><h3>{t('commission_earned')}</h3><PeriodPicker value={chartPeriod} onChange={setChartPeriod} /></div>
          <div className="small" style={{ marginBottom: 8 }}>{t('total')}: <b className="num pos">{money(rep.totals.income)}</b></div>
          <BarsChart data={rep.series} group="month" series={[{ key: 'income', name: t('commission'), color: 'var(--pos)' }]} height={220} />
        </div>
      )}

      {adding && (
        <Modal title={t('add_codes')} onClose={() => setAdding(null)} footer={<><button className="btn" onClick={() => setAdding(null)}>{t('cancel')}</button><button className="btn primary" onClick={addCodes}>{t('save')}</button></>}>
          <div className="grid g2">
            <Field label={t('marketer')}><EntitySelect items={activeMarketers} value={adding.marketer_id} onChange={(v) => setAdding({ ...adding, marketer_id: v })} emptyLabel={t('no_marketer')} /></Field>
            <Field label={t('default_code_amount')}><input type="number" className="input" value={adding.amount} onChange={(e) => setAdding({ ...adding, amount: e.target.value })} /></Field>
            <Field label={t('expires_at')}><input type="date" className="input" value={adding.expires_at} onChange={(e) => setAdding({ ...adding, expires_at: e.target.value })} /></Field>
          </div>
          {!activeMarketers.length && <div className="small muted">{t('marketers_hint')} → <Link to="/settings/codes">{t('settings')}</Link></div>}
          <Field label={t('codes')}><textarea className="input" rows={8} style={{ direction: 'ltr' }} value={adding.text} onChange={(e) => setAdding({ ...adding, text: e.target.value })} placeholder={'123456\n123457\n123458 750'} autoFocus /></Field>
          <div className="small muted">{t('codes_bulk_hint')}</div>
        </Modal>
      )}
      {replace && (
        <Modal title={`${t('add_replacement')} · ${replace.orig.code}`} onClose={() => setReplace(null)} footer={<><button className="btn" onClick={() => setReplace(null)}>{t('cancel')}</button><button className="btn primary" onClick={doReplace}>{t('save')}</button></>}>
          <div className="notice small">{t('codes_slot_hint')}</div>
          <div className="grid g2">
            <Field label={t('replacement_code')}><input className="input" style={{ direction: 'ltr' }} value={replace.code} onChange={(e) => setReplace({ ...replace, code: e.target.value })} autoFocus /></Field>
            <Field label={t('amount')}><input type="number" className="input" value={replace.amount} onChange={(e) => setReplace({ ...replace, amount: e.target.value })} /></Field>
            <Field label={t('expires_at')}><input type="date" className="input" value={replace.expires_at} onChange={(e) => setReplace({ ...replace, expires_at: e.target.value })} /></Field>
          </div>
          <Field label={t('notes')}><input className="input" value={replace.notes} onChange={(e) => setReplace({ ...replace, notes: e.target.value })} /></Field>
        </Modal>
      )}
      {editRow && (
        <Modal title={t('edit') + ' · ' + t('code')} onClose={() => setEditRow(null)} footer={<><button className="btn" onClick={() => setEditRow(null)}>{t('cancel')}</button><button className="btn primary" onClick={saveEdit}>{t('save')}</button></>}>
          <div className="grid g2">
            <Field label={t('code')}><input className="input" style={{ direction: 'ltr' }} value={editRow.code} onChange={(e) => setEditRow({ ...editRow, code: e.target.value })} /></Field>
            <Field label={t('marketer')}><EntitySelect items={(data.marketers || []).filter((m) => m.active || m.id === editRow.marketer_id)} value={editRow.marketer_id} onChange={(v) => setEditRow({ ...editRow, marketer_id: v })} emptyLabel={t('no_marketer')} /></Field>
            <Field label={t('amount')}><input type="number" className="input" value={editRow.amount} onChange={(e) => setEditRow({ ...editRow, amount: e.target.value })} /></Field>
            <Field label={t('commission_pct')}><input type="number" className="input" value={editRow.commission_pct ?? ''} placeholder={String(cs.commission_pct ?? 10)} onChange={(e) => setEditRow({ ...editRow, commission_pct: e.target.value })} /></Field>
            <Field label={t('expires_at')}><input type="date" className="input" value={editRow.expires_at || ''} onChange={(e) => setEditRow({ ...editRow, expires_at: e.target.value })} /></Field>
          </div>
          <Field label={t('notes')}><input className="input" value={editRow.notes || ''} onChange={(e) => setEditRow({ ...editRow, notes: e.target.value })} /></Field>
        </Modal>
      )}
      {pay && (
        <Modal title={`${t('pay_code')} #${pay.code.code}`} onClose={() => setPay(null)} footer={<><button className="btn" onClick={() => setPay(null)}>{t('cancel')}</button><button className="btn primary" onClick={doPay}>✓ {t('confirm')}</button></>}>
          <div className="notice small">{t('amount')}: <b className="num">{money(pay.code.amount)}</b> → {company?.name}{mk[pay.code.marketer_id] ? ` · ${t('marketer')}: ${mk[pay.code.marketer_id].name}` : ''} · {t('commission')}: <b className="num pos">{money((Number(pay.code.amount) * Number(pay.commission_pct || 0)) / 100)}</b></div>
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

// Printable statement for one marketer: every code slot, its replacements, payments and commission.
export function MarketerStatement() {
  const { id } = useParams();
  const { data, toastError, saveSettings } = useApp();
  const cs = data.settings.codes || {};
  const [opts, setOpts] = useState(() => stmtOpts(data.settings));
  const [showOpts, setShowOpts] = useState(false);
  const docRef = useRef(null);
  const m = (data.marketers || []).find((x) => String(x.id) === String(id));
  const sp = new URLSearchParams(window.location.search);
  const [period, setPeriod] = useState(sp.get('from') ? { period: 'custom', from: sp.get('from'), to: sp.get('to') || '' } : { period: 'all', from: '', to: '' });
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/codes').then(setRows).catch(toastError); }, []); // eslint-disable-line
  const pctOf = (c) => (c.commission_pct !== null && c.commission_pct !== undefined ? Number(c.commission_pct) : Number(cs.commission_pct ?? 10));
  const slots = useMemo(() => buildSlots(rows || []).filter((s) => String(s.root.marketer_id) === String(id) && (!period.from || s.created >= period.from) && (!period.to || s.created <= period.to)), [rows, id, period]);
  if (!m) return <Empty />;
  const sum = { slots: slots.length, paid: 0, pending: 0, needs: 0, cancelled: 0, paid_amount: 0, pending_amount: 0, commission: 0 };
  for (const s of slots) {
    const a = Number(s.active.amount);
    if (s.state === 'paid') { sum.paid++; sum.paid_amount += a; sum.commission += (a * pctOf(s.active)) / 100; }
    else if (s.state === 'pending') { sum.pending++; sum.pending_amount += a; }
    else if (s.state === 'needs_replacement') sum.needs++;
    else sum.cancelled++;
  }
  const stateCls = { paid: 'inv-pos', pending: '', needs_replacement: 'inv-neg', cancelled: 'inv-muted' };
  const owner = (m.invoice_from || '').trim() || (data.settings.invoice_name || '').trim() || t('app_name');
  const range = period.from ? `${fdate(period.from)} → ${fdate(period.to || todayStr())}` : t('p_all');
  const detailed = opts.mode !== 'summary';
  const setO = (v) => { setOpts(v); saveSettings({ statement_options: v }); };
  const waText = `${t('statement')} ${owner} → ${m.name}\n${range}\n${t('paid_amount')}: ${money(sum.paid_amount)}\n${t('commission')}: ${money(sum.commission)}`;
  return (
    <div className="content print-page" style={{ maxWidth: 900 }}>
      <div className="col no-print" style={{ gap: 12, marginBottom: 16 }}>
        <div className="row between wrap" style={{ gap: 10 }}>
          <PeriodPicker value={period} onChange={setPeriod} />
          <button type="button" className="btn" onClick={() => setShowOpts(!showOpts)}>⚙️ {t('stmt_contents')}</button>
        </div>
        {showOpts && <div className="card"><StatementOptions value={opts} onChange={setO} /></div>}
        <ShareBar docRef={docRef} fileName={`${t('statement')}-${m.name}-${todayStr()}`} phone={m.phone} text={waText} disabled={!rows} />
      </div>
      {!rows ? <Empty text={t('loading')} /> : (
        <div className="inv-scroll">
          <div className="invoice" ref={docRef} dir={document.dir}>
            <div className="inv-head">
              <div><div className="inv-title">{t('statement')}</div><div className="inv-muted">{range}</div></div>
              <div style={{ textAlign: 'end' }}><div className="inv-owner">{owner}</div><div className="inv-muted">{t('print_date')}: {fdate(todayStr())}</div></div>
            </div>
            <div className="inv-party">
              <div><div className="inv-muted">{t('marketer')}</div><b>{m.name}</b>{opts.phone && m.phone && <div className="inv-muted" dir="ltr">{m.phone}</div>}</div>
              <div style={{ textAlign: 'end' }}><div className="inv-muted">{t('slots')}</div><b className="num">{sum.slots}</b></div>
            </div>
            {detailed && (
              <table className="inv-tbl">
                <thead><tr><th>#</th><th>{t('code')}</th><th>{t('date')}</th><th style={{ textAlign: 'end' }}>{t('amount')}</th><th>{t('status')}</th><th style={{ textAlign: 'end' }}>{t('commission')}</th></tr></thead>
                <tbody>
                  {slots.map((s, i) => (
                    <tr key={s.id}>
                      <td className="inv-muted">{i + 1}</td>
                      <td><b className="num" dir="ltr">{s.active.code}</b>{s.chain.length > 1 && <div className="inv-muted">{t('replacements')}: <span dir="ltr">{s.chain.slice(0, -1).map((c) => c.code).join(' → ')}</span></div>}{opts.notes && s.active.notes && <div className="inv-muted">{s.active.notes}</div>}</td>
                      <td className="inv-nowrap">{fdate(s.created)}{s.active.paid_at && <div className="inv-muted">{t('paid')}: {fdate(String(s.active.paid_at).slice(0, 10))}</div>}</td>
                      <td style={{ textAlign: 'end' }} className="num">{money(Number(s.active.amount), false)}</td>
                      <td className={stateCls[s.state] || ''}>{t(s.state)}</td>
                      <td style={{ textAlign: 'end' }} className="num inv-pos">{s.state === 'paid' ? money((Number(s.active.amount) * pctOf(s.active)) / 100, false) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="inv-sum">
              <div><span>{t('paid')} ({sum.paid})</span><span className="num inv-pos">{money(sum.paid_amount)}</span></div>
              <div><span>{t('pending')} ({sum.pending})</span><span className="num">{money(sum.pending_amount)}</span></div>
              {sum.needs > 0 && <div><span>{t('needs_replacement')}</span><span className="num">{sum.needs}</span></div>}
              <div className="inv-grand"><span>{t('commission')}</span><span className="num">{money(sum.commission)}</span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
