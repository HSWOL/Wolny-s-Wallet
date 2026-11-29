import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { t } from '../i18n';
import { useApp } from '../store';
import TxList from '../components/TxList';

const ARRAYS = ['type', 'wallet_id', 'category_id', 'person_id', 'payment_method_id', 'investment_id', 'tag_id', 'currency'];

export default function Transactions() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { openTx } = useApp();
  const filter = {};
  for (const [k, v] of sp.entries()) {
    if (['from', 'to', 'title', 'q'].includes(k)) continue;
    filter[k] = ARRAYS.includes(k) ? v.split(',').filter(Boolean).map((x) => (isNaN(x) ? x : Number(x))) : v;
  }
  const range = sp.get('from') !== null || sp.get('to') !== null ? { from: sp.get('from') || '', to: sp.get('to') || '' } : null;
  const title = sp.get('title');
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{title || t('transactions')}</h1>
          {title && <div className="sub clickable" onClick={() => nav(-1)}>{t('back')}</div>}
        </div>
        <button className="btn primary" onClick={() => openTx()}>+ {t('add_tx')}</button>
      </div>
      <TxList key={sp.toString()} initialQ={sp.get('q') || ''} initialFilter={filter} initialRange={range} />
    </>
  );
}
