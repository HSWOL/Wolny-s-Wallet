import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money } from '../util';
import { Money, Empty } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList from '../components/TxList';
import EntityReport from '../components/EntityReport';

export function Wallets() {
  const { data, base } = useApp();
  const nav = useNavigate();
  const [form, setForm] = useState(null);
  const rate = (c) => (c === base ? 1 : Number((data.settings.currencies || []).find((x) => x.code === c)?.rate || 1));
  const active = data.wallets.filter((w) => !w.archived);
  const archived = data.wallets.filter((w) => w.archived);
  const total = active.reduce((a, w) => a + w.balance * rate(w.currency), 0);
  const card = (w) => (
    <div key={w.id} className="card clickable" onClick={() => nav('/wallets/' + w.id)} style={{ borderTop: `4px solid ${w.color || 'var(--accent)'}` }}>
      <div className="row between"><b>{w.name}</b><span className="chip">{t('w_' + w.type)}</span></div>
      <div className="num" style={{ fontSize: '1.4rem', fontWeight: 700, margin: '10px 0 4px' }}><Money v={w.balance} cur={w.currency} /></div>
      <div className="small muted">{w.tx_count} {t('transactions')}{w.low_balance !== null && w.balance < w.low_balance ? <span className="neg"> · ⚠ {t('low_balance')}</span> : ''}</div>
    </div>
  );
  return (
    <>
      <div className="page-head">
        <div><h1>{t('wallets')}</h1><div className="sub">{t('total')}: <b className="num">{money(total)}</b></div></div>
        <div className="row"><button className="btn" onClick={() => nav('/transactions')}>🧾</button><button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button></div>
      </div>
      {!active.length && <Empty />}
      <div className="grid g3">{active.map(card)}</div>
      {archived.length > 0 && <><div className="section-title">{t('archived')}</div><div className="grid g3">{archived.map(card)}</div></>}
      {form && <EntityForm entity="wallets" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </>
  );
}

export function WalletDetail() {
  const { id } = useParams();
  const { maps, openTx, changed, toast, toastError } = useApp();
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const w = maps.wallets[id];
  if (!w) return <Empty />;
  const del = async () => {
    if (!window.confirm(t('confirm_delete'))) return;
    try { await api.del('/wallets/' + id); undoToast('wallets', Number(id)); await changed(); nav('/wallets'); } catch (e) { toastError(e); }
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><div className="sub">{t('wallet')} · {t('w_' + w.type)}</div><h1 className="row"><span className="dot" style={{ background: w.color || 'var(--accent)', width: 14, height: 14 }} />{w.name}</h1></div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => openTx({ wallet_id: w.id })}>+ {t('add_tx')}</button>
          <button className="btn" onClick={() => openTx({ type: 'transfer', wallet_id: w.id })}>⇄ {t('ts_transfer')}</button>
          <button className="btn" onClick={() => setEdit(true)}>✎ {t('edit')}</button>
          <button className="btn danger" onClick={del}>🗑</button>
        </div>
      </div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('balance')}</span><span className="value num"><Money v={w.balance} cur={w.currency} /></span></div>
        <div className="card stat"><span className="label">{t('opening_balance')}</span><span className="value num">{money(w.opening_balance, w.currency)}</span></div>
        <div className="card stat"><span className="label">{t('transactions')}</span><span className="value num">{w.tx_count}</span></div>
        {w.low_balance !== null && <div className="card stat"><span className="label">{t('low_balance')}</span><span className="value num">{money(w.low_balance, w.currency)}</span></div>}
      </div>
      {w.notes && <div className="card small">{w.notes}</div>}
      <EntityReport filter={{ wallet_id: w.id }} kind="wallet" walletId={w.id} />
      <TxList preset={{ wallet_id: w.id }} lock={{ wallet_id: true }} walletId={w.id} title={t('transactions')} exportName={`wallet-${w.name}`} />
      {edit && <EntityForm entity="wallets" item={w} onClose={() => setEdit(false)} />}
    </div>
  );
}
