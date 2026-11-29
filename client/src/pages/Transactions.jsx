import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { t } from '../i18n';
import { useApp } from '../store';
import TxList from '../components/TxList';

export default function Transactions() {
  const [sp] = useSearchParams();
  const { openTx } = useApp();
  return (
    <>
      <div className="page-head"><div><h1>{t('transactions')}</h1></div><button className="btn primary" onClick={() => openTx()}>+ {t('add_tx')}</button></div>
      <TxList initialQ={sp.get('q') || ''} />
    </>
  );
}
