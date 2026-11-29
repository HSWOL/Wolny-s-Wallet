import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { Empty } from '../components/ui';
import { TxRow } from '../components/TxList';

export default function Duplicates() {
  const { data, saveSettings, version, changed, toast, toastError, editTx } = useApp();
  const days = Number(data.settings.duplicates?.window_days ?? 3);
  const setDays = async (v) => { const n = Math.max(0, Math.min(365, Number(v) || 0)); await saveSettings({ duplicates: { ...(data.settings.duplicates || {}), window_days: n } }); toast(t('saved')); changed(); };
  const [pairs, setPairs] = useState(null);
  useEffect(() => { api.get('/duplicates').then(setPairs).catch(toastError); }, [version]); // eslint-disable-line
  const notDup = async (p) => { await api.post('/duplicates/review', { key: p.key, decision: 'not_duplicate' }); toast(t('saved')); changed(); };
  const delTx = async (tx) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/transactions/' + tx.id); undoToast('transactions', Number(tx.id)); changed(); };
  return (
    <>
      <div className="page-head"><div><h1>👯 {t('duplicates')}</h1><div className="sub">{t('dup_hint')}</div></div></div>
      <div className="card row wrap" style={{ gap: 10, marginBottom: 14 }}>
        <span className="small">{t('dup_window')}:</span>
        <div className="seg">{[0, 1, 2, 3, 7, 14, 30].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d === 0 ? t('same_day') : `${d} ${t('days_short')}`}</button>)}</div>
        <input type="number" min="0" max="365" className="input" style={{ width: 90 }} defaultValue={days} key={days} onBlur={(e) => Number(e.target.value) !== days && setDays(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
        <span className="tiny muted">{t('dup_window_hint')}</span>
      </div>
      {!pairs ? <Empty text={t('loading')} /> : !pairs.length ? <div className="card"><Empty text={t('no_duplicates')} /></div> : (
        <div className="col" style={{ gap: 14 }}>
          {pairs.map((p) => (
            <div key={p.key} className="card">
              <div className="row between wrap" style={{ marginBottom: 6 }}>
                <span className="chips"><span className="chip">{p.same_wallet ? t('same_wallet') : t('diff_wallet')}</span><span className="chip">{p.days_apart} {t('days_apart')}</span></span>
                <button className="btn sm primary" onClick={() => notDup(p)}>✓ {t('not_duplicate')}</button>
              </div>
              {[p.a, p.b].map((tx) => (
                <div key={tx.id} className="row" style={{ gap: 6 }}>
                  <div className="grow"><TxRow tx={tx} onClick={() => editTx(tx.id)} /></div>
                  <button className="btn sm danger" onClick={() => delTx(tx)}>🗑 {t('delete_this')}</button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
