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
  const PER_MONTH = { daily: 30.4375, weekly: 52 / 12, monthly: 1, yearly: 1 / 12 };
  const monthly = (r) => (Number(r.amount) * (PER_MONTH[r.frequency] || 0)) / Math.max(1, Number(r.every_n) || 1);
  const act = (rows || []).filter((r) => r.active);
  const outM = act.filter((r) => r.type !== 'income').reduce((a, r) => a + monthly(r), 0);
  const inM = act.filter((r) => r.type === 'income').reduce((a, r) => a + monthly(r), 0);
  const monthEnd = today ? today.slice(0, 8) + String(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate()).padStart(2, '0') : '';
  const occ = (r) => { // how many times it falls due from its next date until the end of this month
    let n = 0; const d = new Date(String(r.next_due).slice(0, 10) + 'T00:00:00Z'); const k = Math.max(1, Number(r.every_n) || 1);
    for (let i = 0; i < 400 && d.toISOString().slice(0, 10) <= monthEnd; i++) {
      n++;
      if (r.frequency === 'daily') d.setUTCDate(d.getUTCDate() + k); else if (r.frequency === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * k);
      else if (r.frequency === 'monthly') d.setUTCMonth(d.getUTCMonth() + k); else d.setUTCFullYear(d.getUTCFullYear() + k);
    }
    return n;
  };
  const leftThisMonth = act.filter((r) => r.type !== 'income' && r.next_due).reduce((a, r) => a + Number(r.amount) * occ(r), 0);
  return (
    <>
      <div className="page-head"><div><h1>{t('recurring')}</h1><div className="sub">{t('recurring_hint')}</div></div><button className="btn primary" onClick={() => setForm({})}>+ {t('add')}</button></div>
      {rows && act.length > 0 && (
        <div className="kpi-row" style={{ marginBottom: 12 }}>
          <div className="card stat"><span className="label">{t('rec_monthly_out')}</span><span className="value num neg">{money(outM)}</span><span className="tiny muted">{act.filter((r) => r.type !== 'income').length} {t('rec_items')}</span></div>
          <div className="card stat"><span className="label">{t('rec_left_month')}</span><span className="value num">{money(leftThisMonth)}</span><span className="tiny muted">{t('rec_until')} {fdate(monthEnd)}</span></div>
          {inM > 0 && <div className="card stat"><span className="label">{t('rec_monthly_in')}</span><span className="value num pos">{money(inM)}</span></div>}
        </div>
      )}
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
