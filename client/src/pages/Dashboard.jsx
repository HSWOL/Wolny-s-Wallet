import React, { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, txLink, periodRange, periodToRange } from '../util';
import { Money, Empty } from '../components/ui';
import { TxRow } from '../components/TxList';
import Favorites from '../components/Favorites';
import { NextPrayerCard } from './Prayer';
import { feat } from '../features';
import { BarsChart, Donut, LinesChart } from '../components/charts';

export function payRecurring(openTx, r) {
  openTx({ type: r.type, amount: r.amount, wallet_id: r.wallet_id, category_id: r.category_id, person_id: r.person_id, investment_id: r.investment_id, recurring_id: r.id, notes: r.name, date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10) });
}

export default function Dashboard() {
  const { data, version, openTx, toastError, maps } = useApp();
  const [d, setD] = useState(null);
  const nav = useNavigate();
  useEffect(() => { api.get('/dashboard').then(setD).catch(toastError); }, [version]); // eslint-disable-line
  if (!d) return <Empty text={t('loading')} />;
  const nw = d.networth;
  const cfg = data.settings.dashboard || {};
  const today = data.today;
  const month = periodRange('this_month');
  const EXP = { type: ['expense'], living: '1' };
  return (
    <div className="col" style={{ gap: 16 }}>
      <Favorites />
      {feat(data.settings, 'prayer') && <NextPrayerCard />}
      <div className="grid g3">
        <div className="card hero clickable" style={{ gridColumn: 'span 2' }} onClick={(e) => !e.target.closest('a') && nav('/reports?tab=networth')}>
          <div className="row between"><span className="label">{t('headline_net')}</span><Link to="/settings/dashboard" className="chip" style={{ color: '#fff' }}>✎ {t('customize')}</Link></div>
          <div className="big num" style={{ margin: '6px 0 10px' }}>{money(nw.headline)}</div>
          <div className="chips">
            <span className="chip">{t('wallets')}: {cfg.wallets === 'all' || !cfg.wallets ? t('all') : cfg.wallets.length}</span>
            {cfg.include_investments && <span className="chip">+ {t('investments')}</span>}
            {cfg.include_savings && <span className="chip">+ {t('savings')}</span>}
            {cfg.include_receivables && <span className="chip">+ {t('receivables')}</span>}
            {cfg.include_payables && <span className="chip">− {t('payables')}</span>}
          </div>
        </div>
        <div className="card stat">
          <span className="label">{t('net_worth')}</span>
          <span className="value num">{money(nw.net_worth)}</span>
          <div className="col small" style={{ gap: 3, marginTop: 6 }}>
            <div className="row between clickable" onClick={() => nav('/wallets')}><span className="muted">{t('cash')}</span><Money v={nw.cash} /></div>
            <div className="row between clickable" onClick={() => nav('/investments')}><span className="muted">{t('investments')}</span><Money v={nw.investments} /></div>
            {(nw.savings > 0 || (data.savings || []).length > 0) && <div className="row between clickable" onClick={() => nav('/savings')}><span className="muted">{t('savings')}</span><Money v={nw.savings || 0} /></div>}
            <div className="row between clickable" onClick={() => nav('/people')}><span className="muted">{t('receivables')}</span><Money v={nw.receivables} cls="pos" /></div>
            <div className="row between clickable" onClick={() => nav('/people')}><span className="muted">{t('payables')}</span><Money v={-nw.payables} /></div>
          </div>
        </div>
      </div>

      <div className="kpi-row">
        <div className="card stat clickable" onClick={() => nav(txLink({ type: ['income'] }, month, `${t('incomes')} · ${t('this_month')}`))}><span className="label">{t('incomes')} · {t('this_month')}</span><span className="value num pos">{money(d.month.income)}</span></div>
        <div className="card stat clickable" onClick={() => nav(txLink(EXP, month, `${t('expenses')} · ${t('this_month')}`))}><span className="label">{t('expenses')} · {t('this_month')}</span><span className="value num neg">{money(d.month.expense)}</span></div>
        <div className="card stat clickable" onClick={() => nav(txLink({ type: ['income', 'expense'] }, month, `${t('net')} · ${t('this_month')}`))}><span className="label">{t('net')} · {t('this_month')}</span><span className={`value num ${d.month.net < 0 ? 'neg' : ''}`}>{money(d.month.net)}</span></div>
        <div className="card stat clickable" onClick={() => nav('/reports')}><span className="label">{t('savings_rate')}</span><span className="value num">{d.month.savings_rate === null ? '—' : d.month.savings_rate + '%'}</span></div>
      </div>

      {(d.recurring.length > 0 || d.upcoming_debts.length > 0) && (
        <div className="grid g2">
          {d.recurring.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>🔁 {t('due_items')}</h3><Link to="/recurring" className="small">{t('view_all')}</Link></div>
              {d.recurring.map((r) => (
                <div key={r.id} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                  <div><div style={{ fontWeight: 600 }}>{r.name}</div><div className={`small ${r.next_due < today ? 'neg' : r.next_due === today ? 'warn' : 'muted'}`}>{r.next_due < today ? t('overdue') : r.next_due === today ? t('due_now') : fdate(r.next_due)} · {money(r.amount)}</div></div>
                  <button className="btn sm primary" onClick={() => payRecurring(openTx, r)}>✓ {t('mark_paid')}</button>
                </div>
              ))}
            </div>
          )}
          {d.upcoming_debts.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>⏰ {t('upcoming_debts')}</h3></div>
              {d.upcoming_debts.map((x) => (
                <div key={x.id} className="row between clickable" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }} onClick={() => nav('/people/' + x.person_id)}>
                  <div><div style={{ fontWeight: 600 }}>{maps.people[x.person_id]?.name}</div><div className={`small ${x.due_date < today ? 'neg' : 'muted'}`}>{t('ts_' + x.type)} · {fdate(x.due_date)}</div></div>
                  <Money v={x.amount} cur={x.currency} cls={x.type === 'lend' ? 'pos' : 'neg'} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h3>{t('income_vs_expense')} · {t('last_6_months')}</h3><Link to="/reports" className="small">{t('reports')}</Link></div>
          <BarsChart data={d.trend} onPeriod={(k) => nav(txLink({ type: ['income', 'expense'] }, periodToRange(k, 'month'), t('income_vs_expense')))} series={[{ key: 'income', name: t('incomes'), color: 'var(--pos)' }, { key: 'expense', name: t('expenses'), color: 'var(--neg)' }]} />
        </div>
        <div className="card">
          <div className="card-head"><h3>{t('expenses')} · {t('by_category')} · {t('this_month')}</h3></div>
          {d.expense_by_category.length ? <Donut data={d.expense_by_category.map((c) => ({ id: c.id, name: c.id === 'fees' ? t('fees') : c.name || t('uncategorized'), value: c.amount, color: c.color }))} onClick={(c) => nav(c.id === 'fees' ? txLink({ has_fee: '1' }, month, t('fees')) : txLink(c.id && !isNaN(c.id) ? { ...EXP, category_id: [Number(c.id)] } : EXP, month, c.name))} /> : <Empty />}
        </div>
      </div>

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h3>{t('net_worth')}</h3></div>
          <LinesChart area data={d.networth_trend} series={[{ key: 'net_worth', name: t('net_worth'), color: 'var(--accent)' }]} height={220} />
        </div>
        <div className="card">
          <div className="card-head"><h3>👛 {t('wallets')}</h3><Link to="/wallets" className="small">{t('view_all')}</Link></div>
          {data.wallets.filter((w) => !w.archived).map((w) => (
            <div key={w.id} className="row between clickable" style={{ padding: '7px 0' }} onClick={() => nav('/wallets/' + w.id)}>
              <span className="row"><span className="dot" style={{ background: w.color || 'var(--accent)' }} />{w.name}</span>
              <Money v={w.balance} cur={w.currency} />
            </div>
          ))}
        </div>
      </div>

      {(() => {
        const F = (k) => feat(data.settings, k);
        const top = !F('merchants') ? [] : (data.merchants || []).filter((m) => m.month_spend > 0).sort((a, b) => b.month_spend - a.month_spend).slice(0, 5);
        const max = top[0]?.month_spend || 1;
        const cards = !F('credit_cards') ? [] : data.wallets.filter((w) => w.type === 'credit_card' && !w.archived && data.cards?.[w.id]);
        const fc = F('forecast') ? d.forecast : null;
        const unusual = F('unusual') ? d.unusual || [] : [];
        if (!top.length && !fc && !cards.length && !unusual.length) return null;
        return (
          <div className="grid g2">
            {fc && (
              <div className="card clickable" onClick={() => nav('/forecast')}>
                <div className="card-head"><h3>🔮 {t('forecast')} · 30 {t('days')}</h3><span className="small">{t('view_all')}</span></div>
                <div className="row between small"><span className="muted">{t('fc_now')}</span><b className="num">{money(fc.start)}</b></div>
                <div className="row between small"><span className="muted">{t('fc_end')}</span><b className={`num ${fc.end < 0 ? 'neg' : ''}`}>{money(fc.end)}</b></div>
                <div className="row between small"><span className={fc.low.balance < 0 ? 'neg' : 'muted'}>{fc.low.balance < 0 ? '⚠️ ' : ''}{t('fc_low')} · {fdate(fc.low.date)}</span><b className={`num ${fc.low.balance < 0 ? 'neg' : ''}`}>{money(fc.low.balance)}</b></div>
                {fc.events.slice(0, 3).map((e, i) => <div key={i} className="row between tiny muted" style={{ marginTop: 4 }}><span>{fdate(e.date)} · {e.label}</span><span className={`num ${e.amount < 0 ? 'neg' : 'pos'}`}>{money(e.amount, undefined, { plus: true })}</span></div>)}
              </div>
            )}
            {top.length > 0 && (
              <div className="card">
                <div className="card-head"><h3>🏪 {t('top_merchants')} · {t('this_month')}</h3><Link to="/merchants" className="small">{t('view_all')}</Link></div>
                {top.map((m) => (
                  <div key={m.id} className="col clickable" style={{ gap: 3, marginBottom: 8 }} onClick={() => nav('/merchants/' + m.id)}>
                    <div className="row between small"><span>{m.name}</span><span className="num">{money(m.month_spend)}</span></div>
                    <div className="progress"><div style={{ width: Math.round((m.month_spend / max) * 100) + '%', background: m.color || undefined }} /></div>
                  </div>
                ))}
              </div>
            )}
            {cards.length > 0 && (
              <div className="card">
                <div className="card-head"><h3>💳 {t('credit_cards')}</h3></div>
                {cards.map((w) => { const c = data.cards[w.id]; return (
                  <div key={w.id} className="row between clickable" style={{ padding: '6px 0' }} onClick={() => nav('/wallets/' + w.id)}>
                    <span>{w.name}<div className="tiny muted">{t('cc_available')}: {money(c.available || 0, w.currency)}</div></span>
                    <span style={{ textAlign: 'end' }}>{c.due > 0 ? <><b className={`num ${c.overdue ? 'neg' : ''}`}>{money(c.due, w.currency)}</b><div className={`tiny ${c.overdue ? 'neg' : 'muted'}`}>{c.overdue ? t('cc_overdue') : t('cc_until')} {fdate(c.due_date)}</div></> : <span className="tiny muted">{t('cc_used')}: {money(c.used || 0, w.currency)}</span>}</span>
                  </div>
                ); })}
              </div>
            )}
            {unusual.length > 0 && (
              <div className="card">
                <div className="card-head"><h3>📈 {t('unusual_title')}</h3></div>
                {unusual.map((u) => (
                  <div key={u.kind + u.id} className="row between clickable" style={{ padding: '6px 0' }} onClick={() => nav(u.kind === 'merchant' ? '/merchants/' + u.id : '/categories/' + u.id)}>
                    <span>{u.kind === 'merchant' ? '🏪' : '🗂️'} {u.name}<div className="tiny muted">{t('unusual_avg')}: {money(u.avg)}</div></span>
                    <span style={{ textAlign: 'end' }}><b className="num neg">{money(u.spent)}</b><div className="tiny neg">▲ {u.pct}%</div></span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {(d.budgets.length > 0 || d.goals.length > 0) && (
        <div className="grid g2">
          {d.budgets.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>{t('r_budgets')}</h3><Link to="/goals" className="small">{t('view_all')}</Link></div>
              {d.budgets.map((b) => (
                <div key={b.id} className="col clickable" style={{ gap: 4, marginBottom: 10 }} onClick={() => nav(txLink({ ...EXP, category_id: [b.id] }, month, b.name))}>
                  <div className="row between small"><span>{b.name}</span><span className="num">{money(b.spent)} / {money(b.budget)}</span></div>
                  <div className={`progress ${b.pct >= 100 ? 'over' : b.pct >= 85 ? 'near' : ''}`}><div style={{ width: Math.min(100, b.pct) + '%' }} /></div>
                </div>
              ))}
            </div>
          )}
          {d.goals.length > 0 && (
            <div className="card">
              <div className="card-head"><h3>🎯 {t('goals_title')}</h3><Link to="/goals" className="small">{t('view_all')}</Link></div>
              {d.goals.map((g) => { const pct = Math.round((g.saved / g.target) * 100); return (
                <div key={g.id} className="col clickable" style={{ gap: 4, marginBottom: 10 }} onClick={() => nav(g.wallet_id ? '/wallets/' + g.wallet_id : '/goals')}>
                  <div className="row between small"><span>{g.name}</span><span className="num">{pct}%</span></div>
                  <div className="progress"><div style={{ width: Math.min(100, pct) + '%' }} /></div>
                </div>
              ); })}
            </div>
          )}
        </div>
      )}

      {d.investments.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>📈 {t('investments')} · {t('this_month')}</h3><Link to="/investments" className="small">{t('view_all')}</Link></div>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>{t('name')}</th><th>{t('capital')}</th><th>{t('current_value')}</th><th>{t('period_profit')}</th><th>{t('roi')}</th></tr></thead>
            <tbody>{d.investments.map((i) => (
              <tr key={i.id} className="clickable" onClick={() => nav('/investments/' + i.id)}>
                <td>{i.name}</td><td><Money v={i.capital} /></td><td><Money v={i.current_value} /></td><td><Money v={i.period_profit} cls={i.period_profit >= 0 ? 'pos' : 'neg'} /></td><td className="num">{i.period_roi === null ? '—' : i.period_roi + '%'}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      <div className="card">
        <div className="card-head"><h3>{t('recent_tx')}</h3><Link to="/transactions" className="small">{t('view_all')}</Link></div>
        {d.recent.length ? d.recent.map((tx) => <TxRowLink key={tx.id} tx={tx} />) : <Empty text={t('empty')} />}
      </div>
    </div>
  );
}
function TxRowLink({ tx }) { const { editTx } = useApp(); return <TxRow tx={tx} onClick={() => editTx(tx.id)} />; }
