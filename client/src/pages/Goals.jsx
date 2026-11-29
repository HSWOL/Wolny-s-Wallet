import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money, fdate, periodRange } from '../util';
import { Empty } from '../components/ui';
import EntityForm from '../components/EntityForm';

export default function Goals() {
  const { data, maps, version, changed, toast } = useApp();
  const nav = useNavigate();
  const [goals, setGoals] = useState(null);
  const [rep, setRep] = useState(null);
  const [form, setForm] = useState(null);
  const [catForm, setCatForm] = useState(null);
  useEffect(() => {
    api.get('/goals').then(setGoals);
    const p = periodRange('this_month');
    api.get('/reports' + qs({ ...p, group: 'month' })).then(setRep);
  }, [version]);
  const wb = Object.fromEntries(data.wallets.map((w) => [w.id, w.balance]));
  const del = async (g) => { if (!window.confirm(t('confirm_delete'))) return; await api.del('/goals/' + g.id); undoToast('goals', Number(g.id)); changed(); };
  const noBudget = data.categories.filter((c) => c.kind !== 'income' && !c.parent_id && !(Number(c.monthly_budget) > 0));
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head"><h1>🎯 {t('goals')}</h1><button className="btn primary" onClick={() => setForm({})}>+ {t('goal')}</button></div>
      <div className="card">
        <div className="card-head"><h3>{t('goals_title')}</h3></div>
        {!goals ? <Empty text={t('loading')} /> : !goals.length ? <Empty /> : goals.map((g) => {
          const sv = g.savings_id && maps.savings?.[g.savings_id]; const saved = sv ? Number(sv.value || 0) : g.wallet_id ? wb[g.wallet_id] ?? 0 : Number(g.saved);
          const pct = Math.round((saved / Number(g.target)) * 100);
          return (
            <div key={g.id} className="col" style={{ gap: 6, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
              <div className="row between wrap"><b>{g.name}</b>
                <div className="row"><span className="num small">{money(saved)} / {money(g.target)} · {pct}%</span><button className="btn sm ghost" onClick={() => setForm(g)}>✎</button><button className="btn sm ghost danger" onClick={() => del(g)}>🗑</button></div></div>
              <div className="progress"><div style={{ width: Math.min(100, pct) + '%' }} /></div>
              <div className="tiny muted">{g.deadline ? `${t('deadline')}: ${fdate(g.deadline)}` : ''}{sv ? ` · 🏦 ${sv.name}` : g.wallet_id ? ` · ${data.wallets.find((w) => w.id === g.wallet_id)?.name}` : ''}</div>
            </div>
          );
        })}
      </div>
      <div className="card">
        <div className="card-head"><h3>{t('r_budgets')} · {t('this_month')}</h3></div>
        <div className="small muted" style={{ marginBottom: 10 }}>{t('budgets_hint')}</div>
        {rep && rep.budgets.map((b) => (
          <div key={b.id} className="col clickable" style={{ gap: 4, marginBottom: 12 }} onClick={() => nav('/categories/' + b.id)}>
            <div className="row between small"><b>{b.name}</b><span className="num">{money(b.spent)} / {money(b.budget)} · {b.pct}%</span></div>
            <div className={`progress ${b.pct >= 100 ? 'over' : b.pct >= 85 ? 'near' : ''}`}><div style={{ width: Math.min(100, b.pct) + '%' }} /></div>
          </div>
        ))}
        {noBudget.length > 0 && <div className="chips" style={{ marginTop: 8 }}>{noBudget.map((c) => <span key={c.id} className="chip btnlike" onClick={() => setCatForm(c)}>+ {c.name}</span>)}</div>}
      </div>
      {form && <EntityForm entity="goals" item={form.id ? form : null} onClose={() => setForm(null)} />}
      {catForm && <EntityForm entity="categories" item={catForm} onClose={() => setCatForm(null)} />}
    </div>
  );
}
