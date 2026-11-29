import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate, fdatetime } from '../util';
import { Empty, Modal, Field } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList from '../components/TxList';

const KIND_ICON = { gold: '🥇', silver: '🥈', fx: '💵', cash: '💰', certificate: '📜' };
const qtyText = (s) => {
  if (s.kind === 'fx') return `${money(s.quantity)} ${s.currency}`;
  if (s.kind === 'gold' || s.kind === 'silver') return `${Number(s.quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 3 })} ${t('gram')}`;
  return null;
};
const kindText = (s) => `${t('sk_' + s.kind)}${s.kind === 'gold' ? ' ' + (s.karat || 21) : ''}${s.kind === 'certificate' && s.rate_pct ? ` · ${Number(s.rate_pct)}%` : ''}${s.kind === 'certificate' && s.payout ? ` · ${t('po_' + s.payout)}` : ''}`;
function nextPayout(s) {
  if (s.payout === 'daily') { const d = new Date(); d.setDate(d.getDate() + 1); const dt = d.toISOString().slice(0, 10); return s.maturity_date && dt > String(s.maturity_date).slice(0, 10) ? null : dt; }
  const step = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 }[s.payout];
  if (!step || !s.start_date) return null;
  const st = String(s.start_date).slice(0, 10); const today = new Date().toISOString().slice(0, 10);
  const [y, m, d] = st.split('-').map(Number);
  for (let k = step; k < 1200; k += step) {
    const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
    const dt = new Date(Date.UTC(y, m - 1 + k, Math.min(d, last))).toISOString().slice(0, 10);
    if (s.maturity_date && dt > String(s.maturity_date).slice(0, 10)) return null;
    if (dt >= today) return dt;
  }
  return null;
}
const plCls = (v) => (v > 0.004 ? 'pos' : v < -0.004 ? 'neg' : '');

function PriceBoard() {
  const { data, changed, toast, toastError } = useApp();
  const p = data.prices || {};
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const fx = (data.settings.currencies || []).filter((c) => c.code !== data.settings.base_currency && !c.code.startsWith('GOLD'));
  const refresh = async () => {
    setBusy(true);
    try { const r = await api.post('/prices/refresh'); await changed(); toast(r.status === 'ok' ? t('saved') : t('prices_status_err'), r.status === 'ok' ? undefined : 'err'); } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const save = async () => {
    try { await api.put('/prices', edit); setEdit(null); toast(t('saved')); changed(); } catch (e) { toastError(e); }
  };
  const m = p.manual || {};
  const cell = (label, v, manual) => (
    <div className="price-cell"><span className="muted small">{label}</span><b className="num">{v ? money(v) : '—'}</b><span className="tiny muted">{manual ? '✎ ' + t('manual') : t('auto')}</span></div>
  );
  return (
    <div className="card">
      <div className="card-head">
        <h3>💹 {t('prices')}</h3>
        <div className="row wrap" style={{ gap: 6 }}>
          <button className="btn sm" disabled={busy} onClick={refresh}>↻ {t('refresh_now')}</button>
          <button className="btn sm" onClick={() => setEdit({ gold_premium_pct: p.gold_premium_pct || 0, auto_fx: p.auto_fx !== false, manual: { g24: m.g24 ?? '', g21: m.g21 ?? '', g18: m.g18 ?? '', silver: m.silver ?? '' } })}>✎ {t('edit_prices')}</button>
        </div>
      </div>
      <div className="price-grid">
        {cell(`${t('gold')} 24 · ${t('price_per_gram')}`, p.gold24, m.g24)}
        {cell(`${t('gold')} 21`, p.gold21, m.g21 || m.g24)}
        {cell(`${t('gold')} 18`, p.gold18, m.g18 || m.g21 || m.g24)}
        {cell(`${t('silver')} · ${t('price_per_gram')}`, p.silver, m.silver)}
        {fx.map((c) => <div key={c.code} className="price-cell"><span className="muted small">{c.code}</span><b className="num">{money(Number(c.rate))}</b><span className="tiny muted">{p.auto_fx !== false ? t('auto') : t('manual')}</span></div>)}
      </div>
      <div className="tiny muted" style={{ marginTop: 8 }}>
        {t('prices_updated')}: {p.updated_at ? fdatetime(p.updated_at) : '—'}
        {p.gold_premium_pct ? ` · ${t('gold_premium')}: ${p.gold_premium_pct}%` : ''}
        {p.status && p.status !== 'ok' && <div className="neg">⚠ {t('prices_status_err')}</div>}
      </div>
      {edit && (
        <Modal title={t('edit_prices')} onClose={() => setEdit(null)} footer={<><button className="btn" onClick={() => setEdit(null)}>{t('cancel')}</button><button className="btn primary" onClick={save}>{t('save')}</button></>}>
          <div className="notice small">{t('gold_premium_hint')}</div>
          <Field label={t('gold_premium')}><input type="number" className="input" value={edit.gold_premium_pct} onChange={(e) => setEdit({ ...edit, gold_premium_pct: e.target.value })} /></Field>
          <div className="small muted">{t('manual_price')}</div>
          <div className="grid g2 keep">
            {[['g24', `${t('gold')} 24`], ['g21', `${t('gold')} 21`], ['g18', `${t('gold')} 18`], ['silver', t('silver')]].map(([k, label]) => (
              <Field key={k} label={label}><input type="number" className="input" placeholder={t('auto')} value={edit.manual[k]} onChange={(e) => setEdit({ ...edit, manual: { ...edit.manual, [k]: e.target.value } })} /></Field>
            ))}
          </div>
          <label className="check"><input type="checkbox" checked={edit.auto_fx} onChange={(e) => setEdit({ ...edit, auto_fx: e.target.checked })} />{t('auto_fx')}</label>
        </Modal>
      )}
    </div>
  );
}

export function Savings() {
  const { data } = useApp();
  const nav = useNavigate();
  const [form, setForm] = useState(false);
  const list = data.savings || [];
  const active = list.filter((s) => !s.archived);
  const tot = active.reduce((a, s) => ({ value: a.value + Number(s.value || 0), cost: a.cost + Number(s.cost || 0) }), { value: 0, cost: 0 });
  const pl = tot.value - tot.cost;
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head"><h1>🏦 {t('savings')}</h1><button className="btn primary" onClick={() => setForm(true)}>+ {t('add')}</button></div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('total_savings')}</span><span className="value num">{money(tot.value)}</span></div>
        <div className="card stat"><span className="label">{t('cost_basis')}</span><span className="value num">{money(tot.cost)}</span></div>
        <div className="card stat"><span className="label">{t('pl')}</span><span className={`value num ${plCls(pl)}`}>{pl > 0 ? '+' : ''}{money(pl)}</span></div>
      </div>
      {!list.length ? <div className="card"><Empty text={t('no_savings')} /></div> : (
        <div className="vault-grid">
          {list.map((s) => (
            <div key={s.id} className={`card vault clickable ${s.archived ? 'dim' : ''}`} onClick={() => nav('/savings/' + s.id)} style={{ borderInlineStartColor: s.color || 'var(--accent)' }}>
              <div className="row between"><b>{KIND_ICON[s.kind]} {s.name}</b><span className="chip">{kindText(s)}</span></div>
              <div className="vault-val num">{money(s.value || 0)}</div>
              <div className="row between small">
                <span className="muted">{qtyText(s) || `${s.count || 0} ${t('transactions')}`}</span>
                <span className={`num ${plCls(s.pl)}`}>{s.pl > 0 ? '+' : ''}{money(s.pl || 0)}{s.pl_pct != null && Math.abs(s.pl) > 0.004 ? ` (${s.pl_pct}%)` : ''}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <PriceBoard />
      {form && <EntityForm entity="savings" onClose={() => setForm(false)} />}
    </div>
  );
}

export function SavingDetail() {
  const { id } = useParams();
  const { data, maps, openTx, changed, toast, toastError } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const [edit, setEdit] = useState(false);
  const s = maps.savings?.[id];
  const per = { daily: 365, monthly: 12, quarterly: 4, semiannual: 2, yearly: 1 }[s?.payout];
  const payoutAmt = s && per && s.rate_pct ? Math.round(((Number(s.value || 0) * Number(s.rate_pct)) / 100 / per) * 100) / 100 : null;
  const recordPayout = () => {
    const cat = data.categories.find((c) => c.kind !== 'expense' && /عائد|interest|return/i.test(c.name));
    openTx({ type: 'income', amount: payoutAmt || '', wallet_id: s.payout_wallet_id || undefined, category_id: cat?.id || null, notes: `${t('cert_return')} · ${s.name}` });
  };
  const [nx, setNx] = useState(null);
  useEffect(() => { if (s?.payout && s.rate_pct) api.get(`/savings/${s.id}/next`).then((r) => setNx(r.next)).catch(() => {}); }, [s?.id, s?.value, s?.rate_pct, s?.payout]); // eslint-disable-line
  useEffect(() => { if (s && sp.get('payout') === '1') { recordPayout(); sp.delete('payout'); setSp(sp, { replace: true }); } }, [s?.id]); // eslint-disable-line
  if (!s) return <Empty />;
  const del = async () => {
    if (!window.confirm(t('confirm_delete'))) return;
    try { await api.del('/savings/' + id); undoToast('savings', Number(id)); await changed(); nav('/savings'); } catch (e) { toastError(e); }
  };
  const hasQty = ['gold', 'silver', 'fx'].includes(s.kind);
  const yearly = s.kind === 'certificate' && s.rate_pct ? (Number(s.value || 0) * Number(s.rate_pct)) / 100 : null;
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><div className="sub">{t('saving_vault')} · {kindText(s)}{s.maturity_date ? ` · ${t('maturity_date')}: ${fdate(s.maturity_date)}` : ''}</div><h1>{KIND_ICON[s.kind]} {s.name}</h1></div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => openTx({ type: 'save_in', savings_id: s.id })}>🏦 {t('ts_save_in')}</button>
          <button className="btn" onClick={() => openTx({ type: 'save_out', savings_id: s.id })}>🏧 {t('ts_save_out')}</button>
          {s.kind === 'certificate' && !s.payout_auto && <button className="btn" onClick={recordPayout}>💰 {t('record_return')}</button>}
          <button className="btn" onClick={() => setEdit(true)}>✎</button>
          <button className="btn danger" onClick={del}>🗑</button>
        </div>
      </div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('market_value')}</span><span className="value num">{money(s.value || 0)}</span></div>
        {hasQty && <div className="card stat"><span className="label">{t('quantity')}</span><span className="value num">{qtyText(s)}</span></div>}
        <div className="card stat"><span className="label">{t('cost_basis')}</span><span className="value num">{money(s.cost || 0)}</span></div>
        <div className="card stat"><span className="label">{t('pl')}</span><span className={`value num ${plCls(s.pl)}`}>{s.pl > 0 ? '+' : ''}{money(s.pl || 0)}{s.pl_pct != null && Math.abs(s.pl) > 0.004 ? ` · ${s.pl_pct}%` : ''}</span></div>
        {hasQty && <div className="card stat"><span className="label">{t('avg_cost')}</span><span className="value num">{s.avg_cost ? money(s.avg_cost) : '—'}</span></div>}
        {hasQty && <div className="card stat"><span className="label">{t('market_price')}</span><span className="value num">{s.unit_price ? money(s.unit_price) : '—'}</span></div>}
        <div className="card stat"><span className="label">{t('deposited')}</span><span className="value num">{money(s.deposited || 0)}</span></div>
        <div className="card stat"><span className="label">{t('withdrawn')}</span><span className="value num">{money(s.withdrawn || 0)}</span></div>
        {yearly !== null && <div className="card stat"><span className="label">{t('certificate_interest')}</span><span className="value num pos">{money(yearly)}</span></div>}
        {Number(s.returns) > 0 && <div className="card stat"><span className="label">{t('returns_total')}</span><span className="value num pos">{money(s.returns)}</span></div>}
        {payoutAmt !== null && <div className="card stat"><span className="label">{t('po_' + s.payout)}{s.payout_auto ? ' · ⚡ ' + t('auto') : ''}</span><span className="value num pos">{money(nx ? nx.amount : payoutAmt)}</span>{(nx?.date || nextPayout(s)) && <span className="tiny muted">{t('next_payout')}: {fdate(nx?.date || nextPayout(s))}</span>}</div>}
      </div>
      {s.notes && <div className="card small">{s.notes}</div>}
      <TxList preset={{ savings_id: s.id }} lock={{ savings_id: true }} title={t('transactions')} exportName={`savings-${s.name}`} invoiceFor={{ kind: 'savings', id: s.id }} />
      {edit && <EntityForm entity="savings" item={s} onClose={() => setEdit(false)} />}
    </div>
  );
}
