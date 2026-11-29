import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate } from '../util';
import { Empty } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList from '../components/TxList';
import EntityReport from '../components/EntityReport';

export function Merchants() {
  const { data, maps } = useApp();
  const nav = useNavigate();
  const [form, setForm] = useState(null);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('month');
  const list = useMemo(() => {
    const l = (data.merchants || []).filter((m) => !q || m.name.toLowerCase().includes(q.toLowerCase()));
    const k = { month: 'month_spend', total: 'total', count: 'tx_count' }[sort];
    return sort === 'name' ? l : l.slice().sort((a, b) => (b[k] || 0) - (a[k] || 0));
  }, [data.merchants, q, sort]);
  const month = (data.merchants || []).reduce((a, m) => a + (m.month_spend || 0), 0);
  return (
    <>
      <div className="page-head">
        <div><h1>🏪 {t('merchants')}</h1><div className="sub">{t('this_month')}: <b className="num">{money(month)}</b></div></div>
        <button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button>
      </div>
      <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
        <input className="input" style={{ maxWidth: 260 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="month">{t('this_month')}</option><option value="total">{t('total')}</option><option value="count">{t('count')}</option><option value="name">{t('name')}</option>
        </select>
      </div>
      {!list.length && <Empty text={t('merchants_empty')} />}
      <div className="grid g3">
        {list.map((m) => {
          const d = m.prev_month_spend ? Math.round(((m.month_spend - m.prev_month_spend) / m.prev_month_spend) * 100) : null;
          return (
            <div key={m.id} className="card clickable" onClick={() => nav('/merchants/' + m.id)} style={{ borderTop: `4px solid ${m.color || 'var(--accent)'}` }}>
              <div className="row between"><b>{m.name}</b><span className="chip">{t('mk_' + (m.kind || 'shop'))}</span></div>
              <div className="num" style={{ fontSize: '1.3rem', fontWeight: 700, margin: '8px 0 2px' }}>{money(m.month_spend)}</div>
              <div className="small muted">{t('this_month')}{d !== null && <span className={d > 0 ? 'neg' : 'pos'}> · {d > 0 ? '▲' : '▼'} {Math.abs(d)}%</span>}</div>
              <div className="small muted">{t('total')}: {money(m.total)} · {m.tx_count} {t('transactions')}{m.category_id && maps.categories[m.category_id] ? ` · ${maps.categories[m.category_id].name}` : ''}</div>
            </div>
          );
        })}
      </div>
      {form && <EntityForm entity="merchants" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </>
  );
}

export function MerchantDetail() {
  const { id } = useParams();
  const { maps, openTx, changed, toastError } = useApp();
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const m = maps.merchants?.[id];
  if (!m) return <Empty />;
  const del = async () => {
    if (!window.confirm(t('confirm_delete'))) return;
    try { await api.del('/merchants/' + id); undoToast('merchants', Number(id)); await changed(); nav('/merchants'); } catch (e) { toastError(e); }
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><div className="sub">{t('merchant')} · {t('mk_' + (m.kind || 'shop'))}</div><h1 className="row"><span className="dot" style={{ background: m.color || 'var(--accent)', width: 14, height: 14 }} />{m.name}</h1></div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => openTx({ type: 'expense', merchant_id: m.id, category_id: m.category_id || null })}>+ {t('add_tx')}</button>
          <button className="btn" onClick={() => setEdit(true)}>✎ {t('edit')}</button>
          <button className="btn danger" onClick={del}>🗑</button>
        </div>
      </div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('this_month')}</span><span className="value num neg">{money(m.month_spend)}</span></div>
        <div className="card stat"><span className="label">{t('last_month')}</span><span className="value num">{money(m.prev_month_spend)}</span></div>
        <div className="card stat"><span className="label">{t('total')}</span><span className="value num">{money(m.total)}</span></div>
        <div className="card stat"><span className="label">{t('transactions')}</span><span className="value num">{m.tx_count}</span>{m.last_date && <span className="tiny muted">{fdate(m.last_date)}</span>}</div>
      </div>
      {m.notes && <div className="card small">{m.notes}</div>}
      <EntityReport filter={{ merchant_id: m.id }} />
      <TxList preset={{ merchant_id: m.id }} lock={{ merchant_id: true }} title={t('transactions')} exportName={`merchant-${m.name}`} />
      {edit && <EntityForm entity="merchants" item={m} onClose={() => setEdit(false)} />}
    </div>
  );
}
