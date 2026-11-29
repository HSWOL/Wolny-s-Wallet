import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, periodRange } from '../util';
import { Empty, Seg, PeriodPicker } from '../components/ui';
import EntityForm from '../components/EntityForm';

export default function CategoriesList() {
  const { data, version, toastError } = useApp();
  const nav = useNavigate();
  const [kind, setKind] = useState('expense');
  const [period, setPeriod] = useState({ period: 'this_month', ...periodRange('this_month') });
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('amount');
  const [form, setForm] = useState(null);
  const [showAll, setShowAll] = useState({});
  const [rep, setRep] = useState(null);
  useEffect(() => { api.get('/reports' + qs({ from: period.from, to: period.to, group: 'month' })).then(setRep).catch(toastError); }, [period.from, period.to, version]); // eslint-disable-line

  const amounts = useMemo(() => {
    const m = {};
    if (!rep) return m;
    for (const p of (kind === 'income' ? rep.income_by_category : rep.expense_by_category)) {
      m[p.id] = { total: p.amount, self: 0, count: p.count || 0 };
      for (const ch of p.children) { if (ch.self) m[p.id].self = ch.amount; else m[ch.id] = { total: ch.amount, count: ch.count || 0 }; }
    }
    return m;
  }, [rep, kind]);
  const budgets = Object.fromEntries((rep?.budgets || []).map((b) => [b.id, b]));
  const kids = (id) => data.categories.filter((c) => c.parent_id === id);
  const match = (c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || kids(c.id).some((k) => k.name.toLowerCase().includes(q.toLowerCase()));
  let roots = data.categories.filter((c) => !c.parent_id && (c.kind === kind || c.kind === 'both') && match(c));
  roots = roots.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : (amounts[b.id]?.total || 0) - (amounts[a.id]?.total || 0));
  const active = roots.filter((c) => (amounts[c.id]?.total || 0) > 0);
  const idle = roots.filter((c) => !((amounts[c.id]?.total || 0) > 0));
  const total = roots.reduce((a, c) => a + (amounts[c.id]?.total || 0), 0);
  const fees = kind === 'expense' ? amounts.fees?.total || 0 : 0;

  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🗂️ {t('categories')}</h1><div className="sub">{data.categories.filter((c) => c.kind === kind || c.kind === 'both').length} {t('categories')}</div></div>
        <button className="btn primary" onClick={() => setForm({ preset: { kind } })}>+ {t('add')}</button>
      </div>
      <div className="card">
        <div className="row wrap between">
          <Seg value={kind} onChange={setKind} options={[{ value: 'expense', label: t('expenses') }, { value: 'income', label: t('incomes') }]} />
          <div className="row wrap">
            <PeriodPicker value={period} onChange={setPeriod} />
            <select className="input" style={{ width: 'auto' }} value={sort} onChange={(e) => setSort(e.target.value)}><option value="amount">{t('sort_by_amount')}</option><option value="name">{t('sort_by_name')}</option></select>
          </div>
        </div>
        <div className="row wrap between" style={{ marginTop: 12 }}>
          <input className="input grow" style={{ minWidth: 180, maxWidth: 360 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="small">{t('total')} · {t('p_' + period.period)}: <b className={`num ${kind === 'income' ? 'pos' : 'neg'}`}>{money(total + fees)}</b></div>
        </div>
      </div>

      {!roots.length ? <div className="card"><Empty /></div> : (
        <>
        {active.length > 0 && <div className="grid g3">
          {active.map((c) => {
            const a = amounts[c.id]?.total || 0;
            const b = budgets[c.id];
            const subs = kids(c.id).sort((x, y) => (amounts[y.id]?.total || 0) - (amounts[x.id]?.total || 0));
            const self = amounts[c.id]?.self || 0;
            return (
              <div key={c.id} className="card col" style={{ gap: 10, borderTop: `4px solid ${c.color || 'var(--border)'}` }}>
                <div className="row between">
                  <div className="clickable grow" onClick={() => nav('/categories/' + c.id)} style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '1.02rem' }}>{c.name}</div>
                    <div className="tiny muted">{amounts[c.id]?.count || 0} {t('transactions')} · {t('p_' + period.period)}</div>
                  </div>
                  <div className="row" style={{ gap: 0 }}>
                    <button className="btn sm ghost" title={t('subcategory')} onClick={() => setForm({ preset: { parent_id: c.id, kind: c.kind } })}>＋</button>
                    <button className="btn sm ghost" title={t('edit')} onClick={() => setForm({ item: c })}>✎</button>
                  </div>
                </div>
                <div className="row between" style={{ alignItems: 'baseline' }}>
                  <span className={`num ${a ? (kind === 'income' ? 'pos' : 'neg') : 'muted'}`} style={{ fontSize: '1.3rem', fontWeight: 700 }}>{money(a)}</span>
                  {total > 0 && <span className="tiny muted num">{Math.round((a / total) * 100)}% {t('of_total')}</span>}
                </div>
                {b && (
                  <div className="col" style={{ gap: 3 }}>
                    <div className={`progress ${b.pct >= 100 ? 'over' : b.pct >= 85 ? 'near' : ''}`}><div style={{ width: Math.min(100, b.pct) + '%' }} /></div>
                    <div className="tiny muted num">{t('budget')}: {money(b.budget)} · {b.pct}%</div>
                  </div>
                )}
                {subs.length > 0 && (
                  <div className="col" style={{ gap: 0, borderTop: '1px solid var(--border)', paddingTop: 6 }}>
                    {subs.filter((s) => (amounts[s.id]?.total || 0) > 0 || showAll[c.id]).map((s) => {
                      const sa = amounts[s.id]?.total || 0;
                      return (
                        <div key={s.id} className="row between clickable small" style={{ padding: '5px 0' }} onClick={() => nav('/categories/' + s.id)}>
                          <span className="row" style={{ gap: 6, minWidth: 0 }}><span className="dot" style={{ background: s.color || c.color || 'var(--muted)' }} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</span></span>
                          <span className="row" style={{ gap: 6 }}>
                            {a > 0 && <span className="progress hide-m" style={{ width: 54, height: 6 }}><div style={{ width: Math.round((sa / a) * 100) + '%', background: c.color || 'var(--accent)' }} /></span>}
                            <span className={`num ${sa ? '' : 'muted'}`}>{money(sa)}</span>
                            <button className="btn sm ghost" style={{ padding: '0 6px' }} onClick={(e) => { e.stopPropagation(); setForm({ item: s }); }}>✎</button>
                          </span>
                        </div>
                      );
                    })}
                    {subs.some((s) => !((amounts[s.id]?.total || 0) > 0)) && (
                      <button className="btn sm ghost tiny muted" style={{ alignSelf: 'flex-start', padding: '2px 4px' }} onClick={() => setShowAll({ ...showAll, [c.id]: !showAll[c.id] })}>
                        {showAll[c.id] ? t('hide_empty_subs') : `${t('show_empty_subs')} (${subs.filter((s) => !((amounts[s.id]?.total || 0) > 0)).length})`}
                      </button>
                    )}
                    {self > 0 && <div className="row between small muted" style={{ padding: '5px 0' }}><span>{t('general_part')}</span><span className="num">{money(self)}</span></div>}
                  </div>
                )}
              </div>
            );
          })}
          {fees > 0 && (
            <div className="card col" style={{ gap: 6, borderTop: '4px solid var(--border)' }}>
              <div style={{ fontWeight: 700 }}>{t('fees')}</div>
              <div className="tiny muted">{amounts.fees?.count || 0} {t('transactions')} · {t('p_' + period.period)}</div>
              <div className="row between" style={{ alignItems: 'baseline' }}>
                <span className="num neg" style={{ fontSize: '1.3rem', fontWeight: 700 }}>{money(fees)}</span>
                {total + fees > 0 && <span className="tiny muted num">{Math.round((fees / (total + fees)) * 100)}% {t('of_total')}</span>}
              </div>
            </div>
          )}
        </div>}
        {idle.length > 0 && (
          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700 }}>{t('no_spend')} <span className="muted small">({idle.length})</span></div>
            </div>
            <div className="row wrap" style={{ gap: 8 }}>
              {idle.map((c) => (
                <span key={c.id} className="row" style={{ gap: 2, border: '1px solid var(--border)', borderInlineStart: `4px solid ${c.color || 'var(--border)'}`, borderRadius: 10, padding: '4px 4px 4px 10px' }}>
                  <span className="clickable small" onClick={() => nav('/categories/' + c.id)} style={{ paddingInline: 6 }}>{c.name}{kids(c.id).length > 0 && <span className="muted tiny"> · {kids(c.id).length}</span>}</span>
                  <button className="btn sm ghost" style={{ padding: '0 6px' }} title={t('subcategory')} onClick={() => setForm({ preset: { parent_id: c.id, kind: c.kind } })}>＋</button>
                  <button className="btn sm ghost" style={{ padding: '0 6px' }} title={t('edit')} onClick={() => setForm({ item: c })}>✎</button>
                </span>
              ))}
            </div>
          </div>
        )}
        </>
      )}
      {form && <EntityForm entity="categories" item={form.item} preset={form.preset} onClose={() => setForm(null)} />}
    </div>
  );
}
