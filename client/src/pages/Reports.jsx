import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, periodRange, periodLabel, fdate, colorFor, txLink, periodToRange } from '../util';
import { Empty, Seg, PeriodPicker, MultiSelect, Field, Money, categoryOptions } from '../components/ui';
import { BarsChart, Donut, LinesChart } from '../components/charts';
import ShareBar from '../components/ShareBar';

const TABS = ['overview', 'categories', 'investments', 'debts', 'wallets', 'networth', 'tags', 'budgets'];
const pct = (v) => (v === null || v === undefined ? '—' : `${v}%`);

export default function Reports() {
  const { data, maps, version, toastError } = useApp();
  const nav = useNavigate();
  const docRef = useRef(null);
  const [sp] = useSearchParams();
  const [tab, setTab] = useState(() => TABS.includes(sp.get('tab')) ? sp.get('tab') : 'overview');
  const [period, setPeriod] = useState(() => sp.get('from') ? { period: 'custom', from: sp.get('from'), to: sp.get('to') } : { period: '6m', ...periodRange('6m') });
  const [group, setGroup] = useState('month');
  const [f, setF] = useState({ wallet_id: [], category_id: [], person_id: [], investment_id: [], tag_id: [] });
  const [showF, setShowF] = useState(false);
  const [r, setR] = useState(null);
  const [drill, setDrill] = useState(null);
  useEffect(() => {
    api.get('/reports' + qs({ ...f, from: period.from, to: period.to, group })).then(setR).catch(toastError);
  }, [JSON.stringify(f), period.from, period.to, group, version]); // eslint-disable-line

  const exportXlsx = async () => {
    const XLSX = await import('@e965/xlsx');
    const wb = XLSX.utils.book_new();
    const add = (name, rows) => { const ws = XLSX.utils.json_to_sheet(rows); if (document.dir === 'rtl') ws['!views'] = [{ RTL: true }]; XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 30)); };
    add(t('r_overview'), [{ [t('from')]: r.from, [t('to')]: r.to, [t('incomes')]: r.totals.income, [t('expenses')]: r.totals.expense, [t('net')]: r.totals.net, [t('fees_total')]: r.totals.fees, [t('savings_rate')]: r.totals.savings_rate, [t('daily_avg')]: r.totals.daily_expense, [t('count')]: r.totals.count }]);
    add(t('period'), r.series.map((s) => ({ [t('period')]: s.period, [t('incomes')]: s.income, [t('expenses')]: s.expense, [t('net')]: s.net, [t('lent')]: s.lent, [t('repaid_in')]: s.repaid_in, [t('borrowed')]: s.borrowed, [t('repaid_out')]: s.repaid_out, [t('invested')]: s.invested, [t('withdrawn')]: s.withdrawn })));
    add(t('expenses'), r.expense_by_category.flatMap((c) => [{ [t('category')]: c.id === 'fees' ? t('fees') : c.name || t('uncategorized'), [t('amount')]: c.amount }, ...c.children.filter((x) => !x.self).map((x) => ({ [t('category')]: '  ↳ ' + x.name, [t('amount')]: x.amount }))]));
    add(t('incomes'), r.income_by_category.map((c) => ({ [t('category')]: c.name || t('uncategorized'), [t('amount')]: c.amount })));
    add(t('investments'), r.investments.map((i) => ({ [t('name')]: i.name, [t('capital')]: i.capital, [t('current_value')]: i.current_value, [t('period_profit')]: i.period_profit, [t('roi')]: i.period_roi, [t('income_total')]: i.income_total, [t('unrealized')]: i.unrealized })));
    add(t('people'), r.by_person.map((p) => ({ [t('name')]: p.name, [t('balance')]: p.balance, [t('lent')]: p.lent || 0, [t('repaid_in')]: p.repaid_in || 0, [t('borrowed')]: p.borrowed || 0, [t('repaid_out')]: p.repaid_out || 0 })));
    add(t('wallets'), r.by_wallet.map((w) => ({ [t('name')]: w.name, [t('currency')]: w.currency, [t('balance')]: w.balance, [t('inflow')]: w.inflow, [t('outflow')]: w.outflow })));
    add(t('net_worth'), r.networth.map((x) => ({ [t('date')]: x.date, [t('cash')]: x.cash, [t('investments')]: x.investments, [t('receivables')]: x.receivables, [t('payables')]: x.payables, [t('net_worth')]: x.net_worth })));
    wb.Workbook = { Views: [{ RTL: document.dir === 'rtl' }] };
    XLSX.writeFile(wb, `report-${r.from}-${r.to}.xlsx`);
  };

  const activeF = Object.values(f).filter((v) => v.length).length;
  return (
    <div className="col" style={{ gap: 16 }} ref={docRef}>
      <div className="page-head">
        <h1>📊 {t('reports')}{r && <span className="tiny muted" style={{ marginInlineStart: 8 }}>{fdate(r.from)} → {fdate(r.to)}</span>}</h1>
        <div className="row wrap no-print">
          <button className="btn" onClick={exportXlsx} disabled={!r}>⬇ {t('export_excel')}</button>
        </div>
      </div>
      <div className="no-print"><ShareBar docRef={docRef} width={1000} fileName={`${t('reports')}-${r?.from || ''}-${r?.to || ''}`} text={r ? `${t('reports')} ${r.from} → ${r.to}\n${t('incomes')}: ${money(r.totals.income)}\n${t('expenses')}: ${money(r.totals.expense)}\n${t('net')}: ${money(r.totals.net)}` : ''} disabled={!r} /></div>
      <div className="card no-print">
        <div className="row wrap between">
          <div className="row wrap"><PeriodPicker value={period} onChange={setPeriod} /><Seg value={group} onChange={setGroup} options={['day', 'week', 'month', 'year'].map((g) => ({ value: g, label: t('g_' + g) }))} /></div>
          <button className={`btn ${activeF ? 'primary' : ''}`} onClick={() => setShowF(!showF)}>⚙ {t('report_filters')}{activeF ? ` (${activeF})` : ''}</button>
        </div>
        {showF && (
          <div className="filter-panel" style={{ marginTop: 12 }}>
            <Field label={t('wallets')}><MultiSelect value={f.wallet_id} onChange={(v) => setF({ ...f, wallet_id: v })} options={data.wallets.map((w) => ({ value: w.id, label: w.name }))} /></Field>
            <Field label={t('categories')}><MultiSelect value={f.category_id} onChange={(v) => setF({ ...f, category_id: v })} options={categoryOptions(data.categories)} /></Field>
            <Field label={t('people')}><MultiSelect value={f.person_id} onChange={(v) => setF({ ...f, person_id: v })} options={data.people.map((w) => ({ value: w.id, label: w.name }))} /></Field>
            <Field label={t('investments')}><MultiSelect value={f.investment_id} onChange={(v) => setF({ ...f, investment_id: v })} options={data.investments.map((w) => ({ value: w.id, label: w.name }))} /></Field>
            <Field label={t('tags')}><MultiSelect value={f.tag_id} onChange={(v) => setF({ ...f, tag_id: v })} options={data.tags.map((w) => ({ value: w.id, label: w.name }))} /></Field>
          </div>
        )}
      </div>
      <div className="tabs no-print">{TABS.map((x) => <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>{t('r_' + x)}</button>)}</div>
      {!r ? <Empty text={t('loading')} /> : (() => {
        // open the matching transactions (with the report's filters and dates) in the transactions page
        const go = (filter, title, range) => nav(txLink({ ...f, ...filter }, range || { from: r.from, to: r.to }, title));
        const goPeriod = (filter, title) => (key) => go(filter, `${title} · ${periodLabel(key, r.group)}`, periodToRange(key, r.group));
        return (
        <>
          <div className="small muted">{fdate(r.from)} → {fdate(r.to)}</div>
          {tab === 'overview' && <Overview r={r} nav={nav} maps={maps} go={go} goPeriod={goPeriod} />}
          {tab === 'categories' && <CategoriesTab r={r} nav={nav} drill={drill} setDrill={setDrill} go={go} />}
          {tab === 'investments' && <InvestmentsTab r={r} nav={nav} go={go} goPeriod={goPeriod} />}
          {tab === 'debts' && <DebtsTab r={r} nav={nav} go={go} goPeriod={goPeriod} />}
          {tab === 'wallets' && <WalletsTab r={r} nav={nav} data={data} go={go} />}
          {tab === 'networth' && <NetWorthTab r={r} nav={nav} />}
          {tab === 'tags' && <TagsTab r={r} nav={nav} maps={maps} go={go} />}
          {tab === 'budgets' && <BudgetsTab r={r} nav={nav} go={go} />}
        </>
        );
      })()}
    </div>
  );
}

function Overview({ r, nav, maps, go, goPeriod }) {
  const { editTx } = useApp();
  const EXP = { type: ['expense'], living: '1' };
  const cum = []; let run = 0;
  for (const s of r.series) { run += s.net; cum.push({ period: s.period, cumulative: Math.round(run * 100) / 100 }); }
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="kpi-row">
        <div className="card stat clickable" onClick={() => go({ type: ['income'] }, t('incomes'))}><span className="label">{t('incomes')}</span><span className="value num pos">{money(r.totals.income)}</span></div>
        <div className="card stat clickable" onClick={() => go(EXP, t('expenses'))}><span className="label">{t('expenses')}</span><span className="value num neg">{money(r.totals.expense)}</span></div>
        <div className="card stat clickable" onClick={() => go({ type: ['income', 'expense'] }, t('net'))}><span className="label">{t('net')}</span><span className={`value num ${r.totals.net < 0 ? 'neg' : ''}`}>{money(r.totals.net)}</span></div>
        <div className="card stat clickable" onClick={() => go({ type: ['income', 'expense'] }, t('savings_rate'))}><span className="label">{t('savings_rate')}</span><span className="value num">{pct(r.totals.savings_rate)}</span></div>
        <div className="card stat clickable" onClick={() => go(EXP, t('daily_avg'))}><span className="label">{t('daily_avg')}</span><span className="value num">{money(r.totals.daily_expense)}</span></div>
        <div className="card stat clickable" onClick={() => go({ has_fee: '1' }, t('fees_total'))}><span className="label">{t('fees_total')}</span><span className="value num">{money(r.totals.fees)}</span></div>
        {r.totals.debt_costs > 0 && <div className="card stat clickable" onClick={() => go({ has_fee: '1', type: ['lend', 'borrow', 'repay_in', 'repay_out'] }, t('debt_costs'))}><span className="label">{t('debt_costs')}</span><span className="value num">{money(r.totals.debt_costs)}</span><span className="tiny muted">{t('not_in_expenses')}</span></div>}
        {r.totals.investment_costs > 0 && <div className="card stat clickable" onClick={() => go({ living: '0', type: ['expense', 'invest_in', 'invest_out'] }, t('investment_costs'))}><span className="label">{t('investment_costs')}</span><span className="value num">{money(r.totals.investment_costs)}</span><span className="tiny muted">{t('not_in_expenses')}</span></div>}
      </div>
      <div className="card"><div className="card-head"><h3>{t('income_vs_expense')}</h3></div>
        <BarsChart group={r.group} data={r.series} onPeriod={goPeriod({ type: ['income', 'expense'] }, t('income_vs_expense'))} series={[{ key: 'income', name: t('incomes'), color: 'var(--pos)' }, { key: 'expense', name: t('expenses'), color: 'var(--neg)' }]} height={300} /></div>
      <div className="grid g2">
        <div className="card"><div className="card-head"><h3>{t('cash_flow')} ({t('net')})</h3></div>
          <LinesChart area group={r.group} data={cum} onPeriod={goPeriod({ type: ['income', 'expense'] }, t('cash_flow'))} series={[{ key: 'cumulative', name: t('net'), color: 'var(--accent)' }]} height={240} /></div>
        <div className="card"><div className="card-head"><h3>{t('expenses')} · {t('by_category')}</h3></div>
          {r.expense_by_category.length ? <Donut data={r.expense_by_category.slice(0, 8).map((c) => ({ id: c.id, name: c.id === 'fees' ? t('fees') : c.name || t('uncategorized'), value: c.amount, color: c.color }))} onClick={(c) => c.id === 'fees' ? go({ has_fee: '1' }, t('fees')) : c.id && !isNaN(c.id) ? go({ ...EXP, category_id: [Number(c.id)] }, c.name) : go(EXP, t('expenses'))} /> : <Empty />}</div>
      </div>
      <div className="card"><div className="card-head"><h3>{t('top_expenses')}</h3></div>
        {!r.top_expenses.length ? <Empty /> : <table className="tbl"><tbody>{r.top_expenses.map((x) => (
          <tr key={x.id} className="clickable" onClick={() => editTx(x.id)}><td className="nowrap small">{fdate(x.date)}</td><td>{maps.categories[x.category_id]?.name || t('uncategorized')}<div className="tiny muted">{x.notes}</div></td><td className="small muted hide-m">{maps.wallets[x.wallet_id]?.name}</td><td className="num neg">{money(x.amount)}</td></tr>
        ))}</tbody></table>}
      </div>
      <div className="card"><div className="card-head"><h3>{t('period')}</h3></div>
        <div className="tbl-wrap"><table className="tbl">
          <thead><tr><th>{t('period')}</th><th>{t('incomes')}</th><th>{t('expenses')}</th><th>{t('net')}</th></tr></thead>
          <tbody>{r.series.filter((s) => s.income || s.expense).map((s) => <tr key={s.period} className="clickable" onClick={() => goPeriod({ type: ['income', 'expense'] }, t('period'))(s.period)}><td>{periodLabel(s.period, r.group)}</td><td className="num pos">{money(s.income)}</td><td className="num neg">{money(s.expense)}</td><td className={`num ${s.net < 0 ? 'neg' : ''}`}>{money(s.net)}</td></tr>)}</tbody>
        </table></div>
      </div>
    </div>
  );
}

function CategoriesTab({ r, nav, drill, setDrill, go }) {
  const goCat = (kind, id, name) => {
    const base = kind === 'e' ? { type: ['expense'], living: '1' } : { type: ['income'] };
    if (id === 'fees') return go({ has_fee: '1' }, t('fees'));
    go(!isNaN(id) && id !== null && id !== 'none' ? { ...base, category_id: [Number(id)] } : base, name || t('uncategorized'));
  };
  const section = (title, list, kind) => {
    const total = list.reduce((a, c) => a + c.amount, 0);
    return (
      <div className="card"><div className="card-head"><h3>{title}</h3><b className="num">{money(total)}</b></div>
        {!list.length ? <Empty /> : <>
          <Donut data={list.map((c) => ({ id: c.id, name: c.id === 'fees' ? t('fees') : c.name || t('uncategorized'), value: c.amount, color: c.color }))} onClick={(c) => setDrill(drill === kind + c.id ? null : kind + c.id)} />
          <table className="tbl" style={{ marginTop: 12 }}><tbody>{list.map((c, i) => (
            <React.Fragment key={c.id}>
              <tr className="clickable" onClick={() => setDrill(drill === kind + c.id ? null : kind + c.id)}>
                <td><span className="dot" style={{ background: colorFor(i, c.color) }} /> {c.id === 'fees' ? t('fees') : c.name || t('uncategorized')} {c.children.length > 1 ? (drill === kind + c.id ? '▾' : '▸') : ''}</td>
                <td className="num">{total ? Math.round((c.amount / total) * 100) : 0}%</td><td className="num">{money(c.amount)}</td>
                <td><button className="btn sm ghost" title={t('transactions')} onClick={(e) => { e.stopPropagation(); goCat(kind, c.id, c.name); }}>↗</button></td>
              </tr>
              {drill === kind + c.id && c.children.map((ch) => <tr key={'c' + ch.id} className="clickable" onClick={() => goCat(kind, ch.id, ch.name)}><td style={{ paddingInlineStart: 32 }} className="small">↳ {ch.name}</td><td className="num small">{c.amount ? Math.round((ch.amount / c.amount) * 100) : 0}%</td><td className="num small">{money(ch.amount)}</td><td>↗</td></tr>)}
            </React.Fragment>
          ))}</tbody></table>
        </>}
      </div>
    );
  };
  return <div className="grid g2">{section(t('expenses'), r.expense_by_category, 'e')}{section(t('incomes'), r.income_by_category, 'i')}</div>;
}

function InvestmentsTab({ r, nav, go, goPeriod }) {
  const list = r.investments;
  const keys = r.keys;
  const series = keys.map((k) => { const o = { period: k }; for (const i of list) if (i.series) o['i' + i.id] = i.series[k] || 0; return o; });
  const withSeries = list.filter((i) => i.series);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="kpi-row">
        <div className="card stat clickable" onClick={() => go({ investment_id: list.map((i) => i.id) }, t('period_profit'))}><span className="label">{t('period_profit')}</span><span className="value num pos">{money(list.reduce((a, i) => a + i.period_profit, 0))}</span></div>
        <div className="card stat clickable" onClick={() => go({ type: ['invest_in', 'invest_out'] }, t('capital'), { from: '', to: '' })}><span className="label">{t('capital')}</span><span className="value num">{money(list.reduce((a, i) => a + i.capital, 0))}</span></div>
        <div className="card stat"><span className="label">{t('current_value')}</span><span className="value num">{money(list.reduce((a, i) => a + i.current_value, 0))}</span></div>
      </div>
      {withSeries.length > 0 && <div className="card"><div className="card-head"><h3>{t('income_by_investment')}</h3></div>
        <BarsChart stacked group={r.group} data={series} onPeriod={goPeriod({ type: ['income'], investment_id: list.map((i) => i.id) }, t('income_by_investment'))} series={withSeries.map((i, idx) => ({ key: 'i' + i.id, name: i.name, color: colorFor(idx) }))} height={300} /></div>}
      <div className="card"><div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>{t('name')}</th><th>{t('period_profit')}</th><th>{t('roi')}</th><th>{t('capital')}</th><th>{t('current_value')}</th><th>{t('unrealized')}</th><th>{t('income_total')}</th></tr></thead>
        <tbody>{list.map((i) => (
          <tr key={i.id} className="clickable" onClick={() => nav('/investments/' + i.id)}>
            <td><b>{i.name}</b><div className="tiny muted">{t('i_' + i.type)}</div></td>
            <td><Money v={i.period_profit} cls={i.period_profit >= 0 ? 'pos' : 'neg'} /></td><td className="num">{pct(i.period_roi)}</td>
            <td><Money v={i.capital} /></td><td><Money v={i.current_value} /></td><td><Money v={i.unrealized} cls={i.unrealized >= 0 ? 'pos' : 'neg'} /></td><td><Money v={i.income_total} /></td>
          </tr>
        ))}</tbody>
      </table></div></div>
    </div>
  );
}

function DebtsTab({ r, nav, go, goPeriod }) {
  const DEBT = ['lend', 'borrow', 'repay_in', 'repay_out'];
  const people = r.by_person.filter((p) => Math.abs(p.balance) > 0.004 || p.count);
  const owed = people.filter((p) => p.balance > 0).sort((a, b) => b.balance - a.balance);
  const owe = people.filter((p) => p.balance < 0).sort((a, b) => a.balance - b.balance);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="kpi-row">
        <div className="card stat clickable" onClick={() => go({ type: DEBT, person_id: owed.map((p) => p.id) }, t('owes_you_total'), { from: '', to: '' })}><span className="label">{t('owes_you_total')}</span><span className="value num pos">{money(owed.reduce((a, p) => a + p.balance, 0))}</span></div>
        <div className="card stat clickable" onClick={() => go({ type: DEBT, person_id: owe.map((p) => p.id) }, t('you_owe_total'), { from: '', to: '' })}><span className="label">{t('you_owe_total')}</span><span className="value num neg">{money(-owe.reduce((a, p) => a + p.balance, 0))}</span></div>
      </div>
      <div className="card"><div className="card-head"><h3>{t('debt_flow')}</h3></div>
        <BarsChart group={r.group} data={r.series} onPeriod={goPeriod({ type: DEBT }, t('debt_flow'))} series={[{ key: 'lent', name: t('lent'), color: '#d97706' }, { key: 'repaid_in', name: t('repaid_in'), color: 'var(--pos)' }, { key: 'borrowed', name: t('borrowed'), color: '#7c3aed' }, { key: 'repaid_out', name: t('repaid_out'), color: 'var(--neg)' }]} height={280} /></div>
      <div className="grid g2">
        <div className="card"><div className="card-head"><h3>{t('aging')}</h3></div>
          <Donut data={[{ name: t('a_current'), value: r.aging.current, color: '#059669' }, { name: t('a_0_30'), value: r.aging.d0_30, color: '#d97706' }, { name: t('a_31_90'), value: r.aging.d31_90, color: '#ea580c' }, { name: t('a_90p'), value: r.aging.d90p, color: '#dc2626' }].filter((x) => x.value > 0)} /></div>
        <div className="card"><div className="card-head"><h3>{t('per_person')}</h3></div>
          {owed.length > 0 && <Donut data={owed.slice(0, 8).map((p) => ({ id: p.id, name: p.name, value: p.balance }))} onClick={(c) => c.id && nav('/people/' + c.id)} />}
        </div>
      </div>
      <div className="card"><div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>{t('name')}</th><th>{t('balance')}</th><th>{t('lent')}</th><th>{t('repaid_in')}</th><th>{t('borrowed')}</th><th>{t('repaid_out')}</th></tr></thead>
        <tbody>{[...owed, ...owe, ...people.filter((p) => Math.abs(p.balance) <= 0.004)].map((p) => (
          <tr key={p.id} className="clickable" onClick={() => nav('/people/' + p.id)}>
            <td><b>{p.name}</b></td><td><Money v={p.balance} cls={p.balance >= 0 ? 'pos' : 'neg'} /></td>
            <td className="num">{money(p.lent || 0)}</td><td className="num">{money(p.repaid_in || 0)}</td><td className="num">{money(p.borrowed || 0)}</td><td className="num">{money(p.repaid_out || 0)}</td>
          </tr>
        ))}</tbody>
      </table></div></div>
    </div>
  );
}

function WalletsTab({ r, nav, data, go }) {
  const ws = data.wallets.filter((w) => !w.archived);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="card"><div className="card-head"><h3>{t('wallet_balances')}</h3></div>
        <LinesChart group={r.group} data={r.networth.map((x) => ({ period: x.period, ...Object.fromEntries(ws.map((w) => ['w' + w.id, x.wallets[w.id]])) }))} series={ws.map((w, i) => ({ key: 'w' + w.id, name: w.name, color: colorFor(i, w.color) }))} height={300} /></div>
      <div className="card"><div className="tbl-wrap"><table className="tbl">
        <thead><tr><th>{t('name')}</th><th>{t('inflow')}</th><th>{t('outflow')}</th><th>{t('net')}</th><th>{t('balance')}</th><th>{t('count')}</th></tr></thead>
        <tbody>{r.by_wallet.map((w) => (
          <tr key={w.id} className="clickable" onClick={() => nav('/wallets/' + w.id)}>
            <td><b>{w.name}</b></td><td className="num pos">{money(w.inflow, w.currency)}</td><td className="num neg">{money(w.outflow, w.currency)}</td><td className="num">{money(w.inflow - w.outflow, w.currency)}</td><td className="num"><b>{money(w.balance, w.currency)}</b></td><td className="num">{w.count}</td>
          </tr>
        ))}</tbody>
      </table></div></div>
    </div>
  );
}

function NetWorthTab({ r, nav }) {
  const last = r.networth[r.networth.length - 1] || {};
  const first = r.networth[0] || {};
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('net_worth')}</span><span className="value num">{money(last.net_worth)}</span></div>
        <div className="card stat"><span className="label">Δ {t('period')}</span><span className={`value num ${(last.net_worth - first.net_worth) < 0 ? 'neg' : 'pos'}`}>{money((last.net_worth || 0) - (first.net_worth || 0), undefined, { plus: true })}</span></div>
        <div className="card stat clickable" onClick={() => nav('/wallets')}><span className="label">{t('cash')}</span><span className="value num">{money(last.cash)}</span></div>
        <div className="card stat clickable" onClick={() => nav('/investments')}><span className="label">{t('investments')}</span><span className="value num">{money(last.investments)}</span></div>
        <div className="card stat clickable" onClick={() => nav('/people')}><span className="label">{t('receivables')}</span><span className="value num pos">{money(last.receivables)}</span></div>
        <div className="card stat clickable" onClick={() => nav('/people')}><span className="label">{t('payables')}</span><span className="value num neg">{money(last.payables)}</span></div>
      </div>
      <div className="card"><div className="card-head"><h3>{t('net_worth')}</h3></div>
        <LinesChart area group={r.group} data={r.networth} series={[{ key: 'net_worth', name: t('net_worth'), color: 'var(--accent)' }]} height={280} /></div>
      <div className="card"><div className="card-head"><h3>{t('details')}</h3></div>
        <LinesChart group={r.group} data={r.networth} series={[{ key: 'cash', name: t('cash'), color: '#2563eb' }, { key: 'investments', name: t('investments'), color: '#7c3aed' }, { key: 'receivables', name: t('receivables'), color: '#059669' }, { key: 'payables', name: t('payables'), color: '#dc2626' }]} height={280} /></div>
    </div>
  );
}

function TagsTab({ r, nav, maps, go }) {
  const list = r.by_tag.map((x) => ({ ...x, tag: maps.tags[x.id] })).filter((x) => x.tag).sort((a, b) => b.expense + b.income - a.expense - a.income);
  if (!list.length) return <div className="card"><Empty /></div>;
  return (
    <div className="grid g2">
      <div className="card"><div className="card-head"><h3>{t('expenses')}</h3></div><Donut data={list.filter((x) => x.expense > 0).map((x) => ({ id: x.id, name: x.tag.name, value: x.expense, color: x.tag.color }))} onClick={(c) => go({ tag_id: [c.id] }, c.name)} /></div>
      <div className="card"><table className="tbl"><thead><tr><th>{t('tag')}</th><th>{t('incomes')}</th><th>{t('expenses')}</th><th>{t('count')}</th></tr></thead>
        <tbody>{list.map((x) => <tr key={x.id} className="clickable" onClick={() => go({ tag_id: [x.id] }, x.tag.name)}><td><span className="dot" style={{ background: x.tag.color || 'var(--accent)' }} /> {x.tag.name}</td><td className="num pos">{money(x.income)}</td><td className="num neg">{money(x.expense)}</td><td className="num">{x.count}</td></tr>)}</tbody></table></div>
    </div>
  );
}

function BudgetsTab({ r, nav, go }) {
  if (!r.budgets.length) return <div className="card"><Empty text={t('budgets_hint')} /></div>;
  return (
    <div className="card">
      <div className="card-head"><h3>{t('r_budgets')} · {periodLabel(r.to.slice(0, 7), 'month')}</h3></div>
      {r.budgets.map((b) => (
        <div key={b.id} className="col clickable" style={{ gap: 4, marginBottom: 14 }} onClick={() => go({ type: ['expense'], living: '1', category_id: [b.id] }, b.name, { from: r.to.slice(0, 7) + '-01', to: r.to })}>
          <div className="row between"><b>{b.name}</b><span className="num small">{money(b.spent)} / {money(b.budget)} · {b.pct}%</span></div>
          <div className={`progress ${b.pct >= 100 ? 'over' : b.pct >= 85 ? 'near' : ''}`}><div style={{ width: Math.min(100, b.pct) + '%' }} /></div>
          <div className="tiny muted">{t('remaining')}: <span className="num">{money(b.budget - b.spent)}</span></div>
        </div>
      ))}
    </div>
  );
}
