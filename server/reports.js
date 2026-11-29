const L = require('./ledger');
const { n, r2 } = L;

function periodKey(date, group) {
  if (group === 'day') return date;
  if (group === 'year') return date.slice(0, 4);
  if (group === 'week') {
    const d = new Date(date + 'T00:00:00Z');
    const day = (d.getUTCDay() + 1) % 7; // week starts Saturday
    d.setUTCDate(d.getUTCDate() - day);
    return d.toISOString().slice(0, 10);
  }
  return date.slice(0, 7);
}

function periodsBetween(from, to, group) {
  const out = [];
  let d = new Date(from + 'T00:00:00Z');
  const end = new Date(to + 'T00:00:00Z');
  let guard = 0;
  while (d <= end && guard++ < 800) {
    const k = periodKey(d.toISOString().slice(0, 10), group);
    if (!out.includes(k)) out.push(k);
    if (group === 'day') d.setUTCDate(d.getUTCDate() + 1);
    else if (group === 'week') d.setUTCDate(d.getUTCDate() + 7);
    else if (group === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1);
    else { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); }
  }
  return out;
}

function periodEnd(key, group) {
  if (group === 'day') return key;
  if (group === 'year') return key + '-12-31';
  if (group === 'week') { const d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10); }
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function build(ctx, f) {
  const to = f.to || L.today();
  const firstTx = ctx.txs.length ? ctx.txs[ctx.txs.length - 1].date : to;
  const from = f.from || firstTx.slice(0, 8) + '01';
  let group = f.group;
  if (!group) {
    const days = (new Date(to) - new Date(from)) / 86400000;
    group = days <= 45 ? 'day' : days <= 400 ? 'month' : days <= 1500 ? 'month' : 'year';
  }
  const keys = periodsBetween(from, to, group);
  const txs = L.filterTxs(ctx, { ...f, from, to });
  const cats = Object.fromEntries(ctx.categories.map((c) => [c.id, c]));
  const s = ctx.settings;

  const series = Object.fromEntries(keys.map((k) => [k, { period: k, income: 0, expense: 0, net: 0, lent: 0, borrowed: 0, repaid_in: 0, repaid_out: 0, invested: 0, withdrawn: 0 }]));
  const expByCat = {}, incByCat = {}, expTx = {}, incTx = {};
  const byTag = {};
  const byWallet = {};
  const byPerson = {};
  const invIncomeSeries = {};
  let income = 0, expense = 0, fees = 0, debtCosts = 0, invCosts = 0;
  const top = [];

  for (const t of txs) {
    const e = L.effects(t);
    const k = periodKey(t.date, group);
    const row = series[k];
    const inc = e.income.reduce((a, x) => a + x.amount, 0);
    const ex = e.expense.reduce((a, x) => a + x.amount, 0);
    income += inc; expense += ex;
    fees += e.expense.filter((x) => x.fee).reduce((a, x) => a + x.amount, 0);
    for (const x of e.other) { if (x.kind === 'debt') debtCosts += x.amount; else invCosts += x.amount; }
    if (row) { row.income += inc; row.expense += ex; }
    const base = n(t.amount) * n(t.rate);
    if (row) {
      if (t.type === 'lend') row.lent += base;
      if (t.type === 'borrow') row.borrowed += base;
      if (t.type === 'repay_in') row.repaid_in += base;
      if (t.type === 'repay_out') row.repaid_out += base;
      if (t.type === 'invest_in') row.invested += base;
      if (t.type === 'invest_out') row.withdrawn += base;
    }
    for (const x of e.expense) { const id = x.fee ? 'fees' : (x.category_id || 'none'); expByCat[id] = (expByCat[id] || 0) + x.amount; (expTx[id] ||= new Set()).add(t.id); }
    for (const x of e.income) { const id = x.category_id || 'none'; incByCat[id] = (incByCat[id] || 0) + x.amount; (incTx[id] ||= new Set()).add(t.id); }
    for (const tg of t.tag_ids) {
      byTag[tg] ||= { income: 0, expense: 0, count: 0 };
      byTag[tg].income += inc; byTag[tg].expense += ex; byTag[tg].count++;
    }
    for (const [wid, v] of Object.entries(e.wallets)) {
      byWallet[wid] ||= { inflow: 0, outflow: 0, count: 0 };
      if (v > 0) byWallet[wid].inflow += v; else byWallet[wid].outflow += -v;
      byWallet[wid].count++;
    }
    if (t.person_id) {
      byPerson[t.person_id] ||= { lent: 0, borrowed: 0, repaid_in: 0, repaid_out: 0, receivable_income: 0, count: 0, change: 0 };
      const p = byPerson[t.person_id];
      p.count++; p.change += e.person;
      if (t.type === 'lend') p.lent += base;
      if (t.type === 'borrow') p.borrowed += base;
      if (t.type === 'repay_in') p.repaid_in += base;
      if (t.type === 'repay_out') p.repaid_out += base;
      if (t.type === 'income' && t.income_target === 'receivable') p.receivable_income += base;
    }
    if (t.type === 'income' && t.investment_id) {
      invIncomeSeries[t.investment_id] ||= Object.fromEntries(keys.map((kk) => [kk, 0]));
      if (k in invIncomeSeries[t.investment_id]) invIncomeSeries[t.investment_id][k] += base;
    }
    if (t.type === 'expense' && e.expense.length) top.push({ id: t.id, date: t.date, amount: r2(base), category_id: t.category_id, notes: t.notes, wallet_id: t.wallet_id });
  }
  for (const r of Object.values(series)) { r.net = r.income - r.expense; for (const kk of Object.keys(r)) if (typeof r[kk] === 'number') r[kk] = r2(r[kk]); }

  const rollup = (map, txMap) => {
    const out = [];
    const parents = {};
    const sets = {};
    for (const [id, amount] of Object.entries(map)) {
      const c = cats[id];
      const parentId = c ? (c.parent_id || c.id) : id;
      const count = txMap[id]?.size || 0;
      parents[parentId] ||= { id: parentId, name: cats[parentId]?.name || null, color: cats[parentId]?.color || null, amount: 0, children: [] };
      parents[parentId].amount += amount;
      sets[parentId] ||= new Set();
      for (const tid of txMap[id] || []) sets[parentId].add(tid);
      if (c && c.parent_id) parents[parentId].children.push({ id: c.id, name: c.name, amount: r2(amount), count });
      else if (c) parents[parentId].children.push({ id: c.id, name: c.name + ' (عام)', amount: r2(amount), count, self: true });
    }
    for (const p of Object.values(parents)) { p.amount = r2(p.amount); p.count = sets[p.id]?.size || 0; out.push(p); }
    return out.sort((a, b) => b.amount - a.amount);
  };

  // budgets (for the month containing "to")
  const month = to.slice(0, 7);
  const monthTx = L.filterTxs(ctx, { from: month + '-01', to: periodEnd(month, 'month') });
  const monthExp = {};
  for (const t of monthTx) for (const x of L.effects(t).expense) if (x.category_id) monthExp[x.category_id] = (monthExp[x.category_id] || 0) + x.amount;
  const budgets = ctx.categories.filter((c) => n(c.monthly_budget) > 0).map((c) => {
    let spent = 0;
    for (const id of L.categoryTree(ctx, c.id)) spent += monthExp[id] || 0;
    return { id: c.id, name: c.name, budget: n(c.monthly_budget), spent: r2(spent), pct: r2((spent / n(c.monthly_budget)) * 100) };
  });

  // net worth & wallet balances at each period end (cap points)
  let nwKeys = keys;
  if (nwKeys.length > 60) nwKeys = nwKeys.filter((_, i) => i % Math.ceil(nwKeys.length / 60) === 0).concat(keys[keys.length - 1]);
  const networth = nwKeys.map((k) => {
    const end = periodEnd(k, group) > to ? to : periodEnd(k, group);
    const nw = L.netWorth(ctx, { asOf: end });
    const wb = L.walletBalances(ctx, { asOf: end });
    const wallets = {};
    for (const w of ctx.wallets) wallets[w.id] = r2(wb[w.id] * L.rateOf(s, w.currency));
    return { period: k, date: end, ...nw, wallets };
  });

  const invStats = L.investmentStats(ctx, { from, to });
  const pBal = L.personBalances(ctx, { asOf: to });
  const wBal = L.walletBalances(ctx, { asOf: to });

  // debt aging: open lend/borrow by due date
  const aging = { current: 0, d0_30: 0, d31_90: 0, d90p: 0 };
  const todayStr = L.today();
  for (const t of ctx.txs) {
    if (t.type !== 'lend' || !t.due_date) continue;
    if ((pBal[t.person_id] || 0) <= 0) continue;
    const late = (new Date(todayStr) - new Date(t.due_date)) / 86400000;
    const v = n(t.amount) * n(t.rate);
    if (late <= 0) aging.current += v; else if (late <= 30) aging.d0_30 += v; else if (late <= 90) aging.d31_90 += v; else aging.d90p += v;
  }

  const days = Math.max(1, Math.round((new Date(to) - new Date(from)) / 86400000) + 1);
  return {
    from, to, group, keys,
    totals: {
      income: r2(income), expense: r2(expense), net: r2(income - expense), fees: r2(fees), count: txs.length,
      savings_rate: income > 0 ? r2(((income - expense) / income) * 100) : null,
      daily_expense: r2(expense / days),
      debt_costs: r2(debtCosts), investment_costs: r2(invCosts),
    },
    series: Object.values(series),
    expense_by_category: rollup(expByCat, expTx),
    income_by_category: rollup(incByCat, incTx),
    by_tag: Object.entries(byTag).map(([id, v]) => ({ id: Number(id), income: r2(v.income), expense: r2(v.expense), count: v.count })),
    by_wallet: ctx.wallets.map((w) => ({ id: w.id, name: w.name, currency: w.currency, balance: wBal[w.id], inflow: r2(byWallet[w.id]?.inflow || 0), outflow: r2(byWallet[w.id]?.outflow || 0), count: byWallet[w.id]?.count || 0 })),
    by_person: ctx.people.map((p) => ({ id: p.id, name: p.name, balance: pBal[p.id] || 0, ...Object.fromEntries(Object.entries(byPerson[p.id] || {}).map(([kk, v]) => [kk, r2(v)])) })),
    investments: ctx.investments.map((i) => ({ id: i.id, name: i.name, type: i.type, status: i.status, ...invStats[i.id], series: invIncomeSeries[i.id] || null })),
    networth,
    budgets,
    aging: Object.fromEntries(Object.entries(aging).map(([kk, v]) => [kk, r2(v)])),
    top_expenses: top.sort((a, b) => b.amount - a.amount).slice(0, 10),
  };
}

module.exports = { build, periodKey };
