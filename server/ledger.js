// Core accounting logic. Everything balances from transactions; nothing is stored redundantly.
const { q } = require('./db');

const SEND_TYPES = ['expense', 'transfer', 'lend', 'repay_out', 'invest_in', 'save_in'];
const RECEIVE_TYPES = ['income', 'borrow', 'repay_in', 'invest_out', 'save_out'];
const PERSON_TYPES = ['lend', 'borrow', 'repay_in', 'repay_out'];
const TYPES = ['expense', 'income', 'transfer', 'lend', 'borrow', 'repay_in', 'repay_out', 'invest_in', 'invest_out', 'save_in', 'save_out'];
const SAVE_TYPES = ['save_in', 'save_out'];

const n = (v) => Number(v || 0);
const r2 = (v) => Math.round(n(v) * 100) / 100;

async function getSettings() {
  const rows = await q('SELECT k, v FROM settings');
  const s = {};
  for (const r of rows) { try { s[r.k] = JSON.parse(r.v); } catch { s[r.k] = r.v; } }
  return s;
}

function rateOf(settings, code) {
  if (!code || code === settings.base_currency) return 1;
  const c = (settings.currencies || []).find((x) => x.code === code);
  return c ? n(c.rate) || 1 : 1;
}

async function loadAll({ includeDeleted = false } = {}) {
  const del = includeDeleted ? '' : 'WHERE deleted_at IS NULL';
  const [settings, wallets, people, categories, investments, tags, txs, splits, ttags, atts, vals, savings, installments, merchants] = await Promise.all([
    getSettings(),
    q(`SELECT * FROM wallets ${del} ORDER BY sort, id`),
    q(`SELECT * FROM people ${del} ORDER BY name`),
    q(`SELECT * FROM categories ${del} ORDER BY parent_id IS NOT NULL, name`),
    q(`SELECT * FROM investments ${del} ORDER BY name`),
    q(`SELECT * FROM tags ${del} ORDER BY name`),
    q(`SELECT * FROM transactions ${del} ORDER BY date DESC, time DESC, id DESC`),
    q('SELECT * FROM transaction_splits ORDER BY id'),
    q('SELECT * FROM transaction_tags'),
    q('SELECT transaction_id, COUNT(*) c FROM attachments GROUP BY transaction_id'),
    q('SELECT * FROM investment_valuations ORDER BY date, id'),
    q(`SELECT * FROM savings ${del} ORDER BY archived, id`),
    q('SELECT * FROM investment_installments ORDER BY due_date, id').catch(() => []),
    q(`SELECT * FROM merchants ${del} ORDER BY name`).catch(() => []),
  ]);
  const splitMap = {};
  for (const s of splits) (splitMap[s.transaction_id] ||= []).push(s);
  const tagMap = {};
  for (const t of ttags) (tagMap[t.transaction_id] ||= []).push(t.tag_id);
  const attMap = {};
  for (const a of atts) attMap[a.transaction_id] = a.c;
  for (const t of txs) {
    t.splits = t.is_split ? splitMap[t.id] || [] : [];
    t.tag_ids = tagMap[t.id] || [];
    t.attachments = attMap[t.id] || 0;
  }
  annotatePersonBalances(txs);
  return { settings, wallets, people, categories, investments, tags, txs, valuations: vals, savings, installments, merchants };
}

// Effects of one transaction.
// wallets: native currency deltas per wallet id. person/capital: base-currency deltas.
// income/expense: base-currency report items.
function effects(t) {
  const e = { wallets: {}, person: 0, capital: 0, savings: 0, income: [], expense: [], other: [] };
  const rate = n(t.rate) || 1;
  const amt = n(t.amount);
  const fee = n(t.fee);
  const addW = (id, v) => { if (!id) return; e.wallets[id] = (e.wallets[id] || 0) + v; };
  const sign = SEND_TYPES.includes(t.type) ? -1 : 1;

  // Main money movement (with optional split across wallets)
  let walletMoves = true;
  if (t.type === 'income' && t.income_target && t.income_target !== 'wallet') walletMoves = false;

  if (walletMoves) {
    if (t.splits && t.splits.length) {
      for (const s of t.splits) addW(s.wallet_id || t.wallet_id, sign * n(s.amount));
    } else {
      addW(t.wallet_id, sign * amt);
    }
  }
  // Fees always come out of the main wallet
  if (fee) {
    addW(t.wallet_id, -fee);
    if (PERSON_TYPES.includes(t.type) && t.fee_mode !== 'wallet') {
      e.person += fee * rate; // fee charged to the person
    } else {
      costTo(e, t, { category_id: null, fee: true, amount: fee * rate });
    }
  }
  if (t.type === 'transfer') addW(t.to_wallet_id, t.to_amount != null && t.to_amount !== '' ? n(t.to_amount) : amt);

  // Embedded transfer: money for the main wallet's outflow comes from the funding wallet
  if (t.funding_wallet_id && t.funding_wallet_id !== t.wallet_id) {
    const mainOut = -(e.wallets[t.wallet_id] || 0);
    if (mainOut > 0) {
      addW(t.wallet_id, mainOut);
      addW(t.funding_wallet_id, -mainOut);
    }
    if (n(t.funding_fee)) {
      addW(t.funding_wallet_id, -n(t.funding_fee));
      costTo(e, t, { category_id: null, fee: true, amount: n(t.funding_fee) * rate });
    }
  }

  switch (t.type) {
    case 'lend': e.person += amt * rate; break;
    case 'repay_out': e.person += amt * rate; break;
    case 'borrow': e.person -= amt * rate; break;
    case 'repay_in': e.person -= amt * rate; break;
    case 'invest_in': e.capital += amt * rate; break;
    case 'invest_out': e.capital -= amt * rate; break;
    case 'save_in': e.savings += amt * rate; break;
    case 'save_out': e.savings -= amt * rate; break;
    case 'income':
      if (t.income_target === 'capital') e.capital += amt * rate;
      if (t.income_target === 'receivable') e.person += amt * rate;
      if (t.income_target === 'savings') e.savings += amt * rate;
      if (t.splits && t.splits.length) for (const s of t.splits) e.income.push({ category_id: s.category_id || t.category_id, amount: n(s.amount) * rate });
      else e.income.push({ category_id: t.category_id, amount: amt * rate });
      break;
    case 'expense':
      if (t.splits && t.splits.length) for (const s of t.splits) costTo(e, t, { category_id: s.category_id || t.category_id, amount: n(s.amount) * rate });
      else costTo(e, t, { category_id: t.category_id, amount: amt * rate });
      break;
  }
  return e;
}

// Living expenses vs. money that belongs to debts or investments.
// Debts (lend/borrow/repay + their fees), investments (invest_in/out, expenses linked to an
// investment, codes) are never counted as spending: they go to e.other instead of e.expense.
function costKind(t) {
  if (PERSON_TYPES.includes(t.type)) return 'debt';
  if (SAVE_TYPES.includes(t.type)) return 'saving';
  if (t.type === 'invest_in' || t.type === 'invest_out' || t.investment_id || t.code_id) return 'investment';
  return null;
}
function costTo(e, t, entry) {
  const kind = costKind(t);
  if (kind) e.other.push({ ...entry, kind });
  else e.expense.push(entry);
}

function walletBalances(ctx, { asOf = null } = {}) {
  const bal = {};
  for (const w of ctx.wallets) bal[w.id] = n(w.opening_balance);
  for (const t of ctx.txs) {
    if (asOf && t.date > asOf) continue;
    const e = effects(t);
    for (const [id, v] of Object.entries(e.wallets)) if (id in bal) bal[id] += v;
  }
  for (const k of Object.keys(bal)) bal[k] = r2(bal[k]);
  return bal;
}

// chronological key: date, then time (untimed first), then id
const chrono = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : a.id - b.id);

// Each debt transaction gets the person's balance right after it (later transactions don't change it).
function annotatePersonBalances(txs) {
  const run = {};
  for (const t of txs.filter((x) => x.person_id && !x.deleted_at).sort(chrono)) {
    const p = effects(t).person;
    t.person_balance_before = r2(run[t.person_id] || 0);
    run[t.person_id] = (run[t.person_id] || 0) + p;
    t.person_balance_after = r2(run[t.person_id]);
  }
}

// Balance with a person from transactions strictly before a moment (date + optional time).
function personBalanceBefore(ctx, personId, date, time = null, excludeId = null) {
  let bal = 0;
  const key = { date, time: time || '99:99', id: Infinity };
  for (const t of ctx.txs) {
    if (t.person_id !== personId || t.id === excludeId) continue;
    if (chrono(t, key) >= 0) continue;
    bal += effects(t).person;
  }
  return r2(bal);
}

function personBalances(ctx, { asOf = null } = {}) {
  const bal = {};
  for (const p of ctx.people) bal[p.id] = 0;
  for (const t of ctx.txs) {
    if (!t.person_id || (asOf && t.date > asOf)) continue;
    const e = effects(t);
    if (e.person) bal[t.person_id] = (bal[t.person_id] || 0) + e.person;
  }
  for (const k of Object.keys(bal)) bal[k] = r2(bal[k]);
  return bal;
}

function latestValuation(ctx, invId, asOf = null) {
  let v = null;
  for (const x of ctx.valuations) if (x.investment_id === invId && (!asOf || x.date <= asOf)) v = x;
  return v;
}

function investmentStats(ctx, { from = null, to = null } = {}) {
  const out = {};
  for (const i of ctx.investments) out[i.id] = { capital: 0, contributed: 0, withdrawn: 0, reinvested: 0, income_total: 0, expense_total: 0, period_income: 0, period_expense: 0, capital_at_from: 0 };
  for (const t of ctx.txs) {
    if (!t.investment_id || !out[t.investment_id]) continue;
    if (to && t.date > to) continue;
    const s = out[t.investment_id];
    const e = effects(t);
    const inPeriod = (!from || t.date >= from);
    s.capital += e.capital;
    if (from && t.date < from) s.capital_at_from += e.capital;
    if (t.type === 'invest_in') s.contributed += n(t.amount) * n(t.rate);
    if (t.type === 'invest_out') s.withdrawn += n(t.amount) * n(t.rate);
    if (t.type === 'income') {
      const inc = n(t.amount) * n(t.rate);
      s.income_total += inc;
      if (t.income_target === 'capital') s.reinvested += inc;
      if (inPeriod) s.period_income += inc;
    }
    if (t.type === 'expense') {
      const ex = n(t.amount) * n(t.rate);
      s.expense_total += ex;
      if (inPeriod) s.period_expense += ex;
    }
  }
  for (const i of ctx.investments) {
    const s = out[i.id];
    const v = latestValuation(ctx, i.id, to);
    // capital added or withdrawn after the last valuation moves the current value with it
    let after = 0;
    if (v) for (const t of ctx.txs) if (t.investment_id === i.id && t.date > v.date && (!to || t.date <= to)) after += effects(t).capital;
    s.current_value = v ? n(v.value) * rateOf(ctx.settings, i.currency) + after : s.capital;
    s.valuation_date = v ? v.date : null;
    // real estate: value = area × price per metre (entered by hand), minus the instalments still to pay
    if (i.type === 'real_estate' && n(i.area_m2) > 0) {
      const hist = (ctx.valuations || []).filter((x) => x.investment_id === i.id && x.unit_price != null && (!to || x.date <= to));
      const unit = to && hist.length ? n(hist[hist.length - 1].unit_price) : n(i.price_per_m2) || (hist.length ? n(hist[hist.length - 1].unit_price) : 0);
      const plan = (ctx.installments || []).filter((x) => x.investment_id === i.id);
      const planTotal = plan.length ? plan.reduce((a, x) => a + n(x.amount), 0) : n(i.contract_price);
      const paid = s.contributed - s.withdrawn;
      s.unit_price = unit;
      s.market_value = n(i.area_m2) * unit;
      s.plan_total = planTotal;
      s.paid = paid;
      s.remaining = Math.max(0, planTotal - paid);
      s.paid_pct = planTotal > 0 ? Math.min(100, (paid / planTotal) * 100) : null;
      let cum = 0;
      const today = new Date().toISOString().slice(0, 10);
      s.next_installment = null; s.overdue = 0;
      for (const x of plan) {
        cum += n(x.amount);
        if (cum - paid > 0.005) {
          const left = Math.min(n(x.amount), cum - paid);
          if (String(x.due_date).slice(0, 10) < today) s.overdue += left;
          else if (!s.next_installment) s.next_installment = { date: String(x.due_date).slice(0, 10), amount: left, label: x.label };
        }
      }
      if (unit > 0) { s.current_value = s.market_value - s.remaining; s.valuation_date = hist.length ? hist[hist.length - 1].date : s.valuation_date; }
    }
    s.unrealized = s.current_value - s.capital;
    s.profit_total = s.income_total - s.expense_total;
    s.period_profit = s.period_income - s.period_expense;
    const base = from ? (s.capital_at_from || s.capital) : s.contributed || s.capital;
    s.period_roi = base > 0 ? (s.period_profit / base) * 100 : null;
    s.total_roi = (s.contributed > 0) ? ((s.profit_total + s.unrealized - s.reinvested) / s.contributed) * 100 : null;
    for (const k of Object.keys(s)) if (typeof s[k] === 'number') s[k] = Math.round(s[k] * 100) / 100;
  }
  return out;
}

// Price of one unit of a savings vault in base currency (gram for metals, 1 unit of currency, 1 for cash/certificates).
function unitPrice(ctx, s) {
  const P = require('./prices').derived(ctx.settings);
  if (s.kind === 'gold') return P['gold' + (s.karat || 21)] || 0;
  if (s.kind === 'silver') return P.silver || 0;
  if (s.kind === 'fx') return rateOf(ctx.settings, s.currency);
  return 1;
}
function savingsStats(ctx, { asOf = null } = {}) {
  const out = {};
  for (const s of ctx.savings || []) out[s.id] = { quantity: 0, cost: 0, deposited: 0, withdrawn: 0, returns: 0, count: 0 };
  const sorted = ctx.txs.filter((t) => t.savings_id && (SAVE_TYPES.includes(t.type) || t.type === 'income') && (!asOf || t.date <= asOf)).sort(chrono);
  for (const t of sorted) {
    const st = out[t.savings_id];
    if (!st) continue;
    const money = n(t.amount) * (n(t.rate) || 1);
    const sv = (ctx.savings || []).find((x) => x.id === t.savings_id);
    const qty = sv && ['cash', 'certificate'].includes(sv.kind) ? n(t.amount) : n(t.quantity);
    st.count++;
    if (t.type === 'income' && t.income_target !== 'savings') { st.returns += money; continue; } // return paid out to a wallet
    if (t.type === 'income') { st.quantity += sv && ['cash', 'certificate'].includes(sv.kind) ? money : n(t.quantity) || 0; st.returns += money; continue; } // return added to the vault: profit, not cost
    if (t.type === 'save_in') { st.quantity += qty; st.cost += money + n(t.fee) * (n(t.rate) || 1); st.deposited += money; }
    else {
      const share = st.quantity > 0 ? Math.min(1, qty / st.quantity) : 0;
      st.cost -= st.cost * share; st.quantity -= qty; st.withdrawn += money;
    }
  }
  for (const s of ctx.savings || []) {
    const st = out[s.id];
    st.unit_price = r2(unitPrice(ctx, s));
    st.value = r2(st.quantity * st.unit_price);
    st.quantity = Math.round(st.quantity * 10000) / 10000;
    st.cost = r2(st.cost);
    st.returns = r2(st.returns);
    st.avg_cost = st.quantity > 0 ? r2(st.cost / st.quantity) : 0;
    st.pl = r2(st.value - st.cost);
    st.pl_pct = st.cost > 0 ? r2((st.pl / st.cost) * 100) : null;
  }
  return out;
}

function netWorth(ctx, { asOf = null, config = null } = {}) {
  const wb = walletBalances(ctx, { asOf });
  const pb = personBalances(ctx, { asOf });
  const inv = investmentStats(ctx, { to: asOf });
  const s = ctx.settings;
  let cash = 0;
  const walletIds = config && Array.isArray(config.wallets) ? config.wallets.map(Number) : null;
  // credit cards: settings.credit_card_mode = debt (what you used is a debt) | negative (reduces your cash)
  // | available (the available limit counts as cash) | ignore (only shown on the card page)
  const ccMode = s.credit_card_mode || 'debt';
  let cardDebt = 0;
  for (const w of ctx.wallets) {
    if (walletIds && !walletIds.includes(w.id)) continue;
    const b = wb[w.id] * rateOf(s, w.currency);
    if (isCard(w)) {
      if (ccMode === 'negative') cash += b;
      else if (ccMode === 'available') cash += Math.max(0, n(w.credit_limit) * rateOf(s, w.currency) + b);
      else if (ccMode === 'debt') { if (b < 0) cardDebt += -b; else cash += b; }
      continue;
    }
    cash += b;
  }
  let receivables = 0, payables = cardDebt;
  for (const v of Object.values(pb)) { if (v > 0) receivables += v; else payables += -v; }
  let investments = 0;
  for (const i of ctx.investments) if (i.status !== 'closed') investments += inv[i.id].current_value;
  let savings = 0;
  const ss = savingsStats(ctx, { asOf });
  for (const s of ctx.savings || []) savings += ss[s.id].value;
  const full = cash + investments + savings + receivables - payables;
  let headline = cash;
  if (config) {
    if (config.include_investments) headline += investments;
    if (config.include_savings) headline += savings;
    if (config.include_receivables) headline += receivables;
    if (config.include_payables) headline -= payables;
  }
  return { cash: r2(cash), investments: r2(investments), savings: r2(savings), receivables: r2(receivables), payables: r2(payables), net_worth: r2(full), headline: r2(headline) };
}

// Descendant ids of a category, including itself
function categoryTree(ctx, id) {
  const ids = new Set([Number(id)]);
  let added = true;
  while (added) {
    added = false;
    for (const c of ctx.categories) if (c.parent_id && ids.has(c.parent_id) && !ids.has(c.id)) { ids.add(c.id); added = true; }
  }
  return ids;
}

const arr = (v) => (v === undefined || v === null || v === '' ? [] : (Array.isArray(v) ? v : String(v).split(',')).filter((x) => x !== '').map((x) => (isNaN(x) ? x : Number(x))));

function filterTxs(ctx, f = {}) {
  const wallets = Object.fromEntries(ctx.wallets.map((w) => [w.id, w]));
  const people = Object.fromEntries(ctx.people.map((p) => [p.id, p]));
  const merchants = Object.fromEntries((ctx.merchants || []).map((m) => [m.id, m]));
  const cats = Object.fromEntries(ctx.categories.map((c) => [c.id, c]));
  const invs = Object.fromEntries(ctx.investments.map((i) => [i.id, i]));
  const tags = Object.fromEntries(ctx.tags.map((t) => [t.id, t]));
  const types = arr(f.type);
  const walletIds = arr(f.wallet_id);
  const personIds = arr(f.person_id);
  const merchantIds = arr(f.merchant_id);
  const pmIds = arr(f.payment_method_id);
  const saveIds = arr(f.savings_id);
  const idList = arr(f.ids);
  const invIds = arr(f.investment_id);
  const tagIds = arr(f.tag_id);
  let catIds = null;
  if (arr(f.category_id).length) {
    catIds = new Set();
    for (const c of arr(f.category_id)) for (const x of categoryTree(ctx, c)) catIds.add(x);
  }
  const currencies = arr(f.currency);
  const qtext = (f.q || '').toString().trim().toLowerCase();
  const qnum = qtext && !isNaN(qtext.replace(/,/g, '')) ? Number(qtext.replace(/,/g, '')) : null;
  const min = f.amount_min !== undefined && f.amount_min !== '' ? Number(f.amount_min) : null;
  const max = f.amount_max !== undefined && f.amount_max !== '' ? Number(f.amount_max) : null;

  return ctx.txs.filter((t) => {
    if (idList.length && !idList.includes(t.id)) return false;
    if (types.length && !types.includes(t.type)) return false;
    if (f.from && t.date < f.from) return false;
    if (f.to && t.date > f.to) return false;
    if (walletIds.length) {
      const ws = [t.wallet_id, t.to_wallet_id, t.funding_wallet_id, ...t.splits.map((s) => s.wallet_id)];
      if (!ws.some((w) => walletIds.includes(w))) return false;
    }
    if (personIds.length && !personIds.includes(t.person_id)) return false;
    if (merchantIds.length && !merchantIds.includes(t.merchant_id)) return false;
    if (f.has_warranty === '1' && !t.warranty_until) return false;
    if (pmIds.length && !pmIds.includes(t.payment_method_id)) return false;
    if (saveIds.length && !saveIds.includes(t.savings_id)) return false;
    if (invIds.length && !invIds.includes(t.investment_id)) return false;
    if (catIds) {
      const cs = [t.category_id, ...t.splits.map((s) => s.category_id)];
      if (!cs.some((c) => catIds.has(c))) return false;
    }
    if (tagIds.length) {
      if (f.tag_mode === 'all') { if (!tagIds.every((x) => t.tag_ids.includes(x))) return false; }
      else if (!tagIds.some((x) => t.tag_ids.includes(x))) return false;
    }
    if (currencies.length && !currencies.includes(t.currency)) return false;
    if (min !== null && n(t.amount) < min) return false;
    if (max !== null && n(t.amount) > max) return false;
    if (f.has_attachments === '1' && !t.attachments) return false;
    if (f.has_attachments === '0' && t.attachments) return false;
    if (f.has_reference === '1' && !t.reference_no) return false;
    if (f.has_reference === '0' && t.reference_no) return false;
    if (f.has_fee === '1' && !n(t.fee) && !n(t.funding_fee)) return false;
    if (f.living === '1' && costKind(t)) return false;
    if (f.living === '0' && !costKind(t)) return false;
    if (f.is_split === '1' && !t.is_split) return false;
    if (f.is_split === '0' && t.is_split) return false;
    if (f.income_target && t.income_target !== f.income_target) return false;
    if (f.recurring === '1' && !t.recurring_id) return false;
    if (f.code === '1' && !t.code_id) return false;
    if (f.funded === '1' && !t.funding_wallet_id) return false;
    if (f.due === 'overdue' && !(t.due_date && t.due_date < today())) return false;
    if (f.due === 'has' && !t.due_date) return false;
    if (qtext) {
      const hay = [
        t.notes, t.reference_no,
        wallets[t.wallet_id]?.name, wallets[t.to_wallet_id]?.name, wallets[t.funding_wallet_id]?.name,
        people[t.person_id]?.name, merchants[t.merchant_id]?.name, cats[t.category_id]?.name, cats[cats[t.category_id]?.parent_id]?.name, invs[t.investment_id]?.name,
        ...t.tag_ids.map((x) => tags[x]?.name),
        ...t.splits.flatMap((s) => [s.label, cats[s.category_id]?.name, wallets[s.wallet_id]?.name]),
      ].filter(Boolean).join(' ').toLowerCase();
      const amountHit = qnum !== null && (n(t.amount) === qnum || t.splits.some((s) => n(s.amount) === qnum) || n(t.fee) === qnum);
      if (!amountHit && !hay.includes(qtext)) return false;
    }
    return true;
  }).sort((a, b) => {
    const dir = f.order === 'asc' ? 1 : -1;
    if (f.sort === 'amount') return dir * (n(a.amount) * n(a.rate) - n(b.amount) * n(b.rate)) || b.id - a.id;
    if (a.date !== b.date) return dir * (a.date < b.date ? -1 : 1);
    const ta = a.time || '', tb = b.time || '';
    if (ta !== tb) return dir * (ta < tb ? -1 : 1);
    return dir * (a.id - b.id);
  });
}

function nowTime() {
  // Cairo local time HH:MM
  return new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(11, 16);
}
function today() {
  // Cairo local date
  const d = new Date(Date.now() + 2 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

function addPeriod(dateStr, freq, every = 1) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const e = Number(every) || 1;
  if (freq === 'daily') d.setUTCDate(d.getUTCDate() + e);
  else if (freq === 'weekly') d.setUTCDate(d.getUTCDate() + 7 * e);
  else if (freq === 'yearly') d.setUTCFullYear(d.getUTCFullYear() + e);
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + e);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}

// ---------- credit cards ----------
const isCard = (w) => w && w.type === 'credit_card';
const ymd = (y, m, d) => { const dt = new Date(Date.UTC(y, m - 1, 1)); const yy = dt.getUTCFullYear(), mm = dt.getUTCMonth() + 1; const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate(); return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };
const shiftMonth = (date, k, day) => { const [y, m] = date.split('-').map(Number); return ymd(y, m + k, day); };
// Bonus earned by one expense: every full `bonus_per` spent gives `bonus_value`.
function bonusOf(w, t) {
  if (!isCard(w) || t.type !== 'expense' || t.wallet_id !== w.id || t.no_bonus || !(n(w.bonus_per) > 0) || !(n(w.bonus_value) > 0)) return 0;
  return Math.floor(n(t.amount) / n(w.bonus_per)) * n(w.bonus_value);
}
function cardStats(ctx, { asOf = null } = {}) {
  const today = asOf || ctx.today || new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
  const out = {};
  const cards = ctx.wallets.filter(isCard);
  if (!cards.length) return out;
  const bal = (id, d) => { let b = n(ctx.wallets.find((w) => w.id === id).opening_balance); for (const t of ctx.txs) { if (d && t.date > d) continue; const v = effects(t).wallets[id]; if (v) b += v; } return b; };
  for (const w of cards) {
    const mine = ctx.txs.filter((t) => t.wallet_id === w.id || t.to_wallet_id === w.id || t.funding_wallet_id === w.id || (t.splits || []).some((x) => x.wallet_id === w.id));
    const balance = bal(w.id, today);
    const used = Math.max(0, -balance);
    const limit = n(w.credit_limit);
    const earned = mine.reduce((a, t) => a + bonusOf(w, t), 0);
    const redeemed = mine.filter((t) => t.type === 'income' && t.is_cashback && t.wallet_id === w.id).reduce((a, t) => a + n(t.amount), 0);
    // bonus expiry: points older than N months that weren't redeemed (oldest redeemed first) are gone
    let expired = 0, expiring = 0, expiringDate = null;
    const exp = Number(w.bonus_expiry_months);
    if (exp > 0) {
      const lots = mine.filter((t) => bonusOf(w, t) > 0).map((t) => ({ date: t.date, v: bonusOf(w, t) })).sort((a, b) => (a.date < b.date ? -1 : 1));
      let red = redeemed;
      const [yy, mm, d0] = today.split('-').map(Number);
      const cut = ymd(yy, mm - exp, d0), soon = ymd(yy, mm - exp + 1, d0);
      for (const l of lots) {
        const use = Math.min(red, l.v); red -= use; const left = l.v - use;
        if (left <= 0) continue;
        if (l.date <= cut) expired += left;
        else if (l.date <= soon) { expiring += left; if (!expiringDate) expiringDate = shiftMonth(l.date, exp, Number(l.date.slice(8, 10))); }
      }
    }
    const monthSpend = mine.filter((t) => t.type === 'expense' && t.wallet_id === w.id && t.date.slice(0, 7) === today.slice(0, 7)).reduce((a, t) => a + n(t.amount), 0);
    const s = { id: w.id, limit, used: r2(used), available: limit ? r2(limit - used) : null, bonus_earned: r2(earned), bonus_redeemed: r2(redeemed), bonus_expired: r2(expired), bonus_balance: r2(earned - redeemed - expired), bonus_expiring: r2(expiring), bonus_expiring_date: expiringDate,
      month_spend: r2(monthSpend), spend_limit: n(w.spend_limit) || null, spend_pct: n(w.spend_limit) > 0 ? Math.round((monthSpend / n(w.spend_limit)) * 100) : null };
    const sd = Number(w.statement_day), dd = Number(w.due_day);
    if (sd >= 1 && dd >= 1) {
      const [ty, tm, tdd] = today.split('-').map(Number);
      let stmt = ymd(ty, tm, sd);
      if (stmt > today) stmt = shiftMonth(stmt, -1, sd);
      const dueOf = (st) => (dd > sd ? shiftMonth(st, 0, dd) : shiftMonth(st, 1, dd));
      // instalment purchases are billed 1/N per statement; the rest is not due yet
      const stmtsBetween = (a, b) => { let k = 0; for (let d = ymd(Number(a.slice(0, 4)), Number(a.slice(5, 7)), sd); d <= b && k < 120; d = shiftMonth(d, 1, sd)) if (d > a) k++; return k; };
      const unbilled = (d) => mine.filter((t) => t.type === 'expense' && t.wallet_id === w.id && t.card_months > 1 && t.date <= d)
        .reduce((a, t) => a + n(t.amount) * (1 - Math.min(t.card_months, stmtsBetween(t.date, d)) / t.card_months), 0);
      const stmtBal = Math.max(0, -bal(w.id, stmt) - unbilled(stmt));
      const credits = mine.filter((t) => t.date > stmt && t.date <= today).reduce((a, t) => { const v = effects(t).wallets[w.id] || 0; return v > 0 ? a + v : a; }, 0);
      const due = Math.max(0, stmtBal - credits);
      const dueDate = dueOf(stmt);
      Object.assign(s, {
        statement_date: stmt, due_date: dueDate, next_statement: shiftMonth(stmt, 1, sd), next_due_date: dueOf(shiftMonth(stmt, 1, sd)),
        statement_balance: r2(stmtBal), paid_since: r2(credits), due: r2(due),
        min_due: r2(Math.min(due, Math.max(0, stmtBal * n(w.min_pay_pct || 0) / 100))),
        overdue: due > 0.005 && dueDate < today, unbilled: r2(unbilled(today)),
        late_cost: due > 0.005 ? r2(n(w.late_fee) + (due * n(w.interest_pct)) / 100) : 0,
        cycle_spend: r2(Math.max(0, used - due - unbilled(today))),
      });
      void tdd;
    }
    out[w.id] = s;
  }
  return out;
}

module.exports = { isCard, bonusOf, cardStats, SAVE_TYPES, savingsStats, unitPrice, TYPES, SEND_TYPES, RECEIVE_TYPES, PERSON_TYPES, getSettings, rateOf, loadAll, effects, walletBalances, personBalances, investmentStats, netWorth, filterTxs, categoryTree, today, nowTime, personBalanceBefore, chrono, addPeriod, n, r2 };
