import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate } from '../util';
import { Empty, Seg } from '../components/ui';
import EntityForm from '../components/EntityForm';
import { payRecurring } from './Dashboard';

export default function Recurring() {
  const { data, maps, openTx, version, changed, toast, toastError } = useApp();
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState(null);
  const [fil, setFil] = useState('all');
  useEffect(() => { api.get('/recurring').then(setRows).catch(toastError); }, [version]); // eslint-disable-line
  const today = data.today;
  const days = (d) => Math.round((new Date(d) - new Date(today)) / 86400000);
  const skip = async (r) => { try { await api.post(`/recurring/${r.id}/skip`); toast(t('saved')); changed(); } catch (e) { toastError(e); } };
  const del = async (r) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/recurring/' + r.id); undoToast('recurring', Number(r.id)); changed(); };
  const list = (rows || []).filter((r) => fil === 'all' || (fil === 'due' && days(r.next_due) <= r.remind_days_before && r.active) || (fil === 'inactive' && !r.active)).sort((a, b) => (a.next_due < b.next_due ? -1 : 1));
  return (
    <>
      <div className="page-head"><div><h1>{t('recurring')}</h1><div className="sub">{t('recurring_hint')}</div></div><button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button></div>
      <div style={{ marginBottom: 12 }}><Seg value={fil} onChange={setFil} options={[{ value: 'all', label: t('all') }, { value: 'due', label: t('due_items') }, { value: 'inactive', label: t('closed') }]} /></div>
      <div className="card">
        {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty /> : list.map((r) => {
          const d = days(r.next_due);
          return (
            <div key={r.id} className="tx" style={{ cursor: 'default', opacity: r.active ? 1 : 0.55 }}>
              <div className="ic debt">🔁</div>
              <div className="grow">
                <div className="main-line">{r.name} {!r.notify && '🔕'}</div>
                <div className="meta">
                  <span>{t('t_' + r.type)}</span>
                  <span>· {t('every_n')} {r.every_n > 1 ? r.every_n + ' ' : ''}{t('fr_' + r.frequency)}</span>
                  {maps.wallets[r.wallet_id] && <span>· {maps.wallets[r.wallet_id].name}</span>}
                  {maps.categories[r.category_id] && <span>· {maps.categories[r.category_id].name}</span>}
                  {maps.people[r.person_id] && <span>· {maps.people[r.person_id].name}</span>}
                  <span className={d < 0 ? 'neg' : d === 0 ? 'warn' : ''}>· {t('next_due')}: {fdate(r.next_due)} {d < 0 ? `(${t('overdue')})` : d === 0 ? `(${t('due_now')})` : `(${d} ${t('days_left')})`}</span>
                </div>
              </div>
              <b className="num nowrap">{money(r.amount)}</b>
              <div className="row" style={{ gap: 4 }}>
                {r.active ? <button className="btn sm primary" onClick={() => payRecurring(openTx, r)}>✓ <span className="hide-m">{t('mark_paid')}</span></button> : null}
                {r.active ? <button className="btn sm" onClick={() => skip(r)} title={t('skip')}>⏭</button> : null}
                <button className="btn sm ghost" onClick={() => setForm(r)}>✎</button>
                <button className="btn sm ghost danger" onClick={() => del(r)}>🗑</button>
              </div>
            </div>
          );
        })}
      </div>
      {form && <EntityForm entity="recurring" item={form.id ? form : null} onClose={() => setForm(null)} />}
    </>
  );
}
