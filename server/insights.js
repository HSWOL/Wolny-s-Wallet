// Cash-flow forecast, unusual spending and zakat.
const L = require('./ledger');

const n = (v) => Number(v) || 0;
const r2 = (v) => Math.round(v * 100) / 100;
const DAY = 86400000;
const addDays = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * DAY).toISOString().slice(0, 10);

// ---------- forecast ----------
// Start from the cash in wallets (not credit cards) and walk forward day by day with what's known:
// recurring items, credit card dues, and debts with a due date.
function forecast(ctx, recurring, { days = 90, today = L.today() } = {}) {
  const s = ctx.settings;
  const wb = L.walletBalances(ctx);
  const cardIds = new Set(ctx.wallets.filter(L.isCard).map((w) => w.id));
  let start = 0;
  for (const w of ctx.wallets) if (!cardIds.has(w.id) && !w.archived) start += n(wb[w.id]) * L.rateOf(s, w.currency);
  const end = addDays(today, days);
  const events = [];
  const IN = ['income', 'borrow', 'repay_in', 'invest_out', 'save_out'];
  for (const r of recurring) {
    if (!r.active || !r.next_due) continue;
    if (r.wallet_id && cardIds.has(r.wallet_id)) continue; // card spending reaches cash through the card due
    let d = String(r.next_due).slice(0, 10);
    if (d < today) d = today; // overdue: assume it is paid now
    const sign = IN.includes(r.type) ? 1 : -1;
    const cur = (r.wallet_id && ctx.wallets.find((w) => w.id === r.wallet_id)?.currency) || s.base_currency;
    const amt = n(r.amount) * L.rateOf(s, cur);
    let first = String(r.next_due).slice(0, 10);
    for (let i = 0; i < 400 && d <= end; i++) {
      events.push({ date: d, amount: sign * amt, label: r.name, kind: 'recurring', id: r.id });
      first = L.addPeriod(first, r.frequency, r.every_n || 1);
      d = first < today ? today : first;
    }
  }
  const cards = L.cardStats(ctx);
  for (const w of ctx.wallets.filter(L.isCard)) {
    const c = cards[w.id];
    if (!c || !(c.due > 0) || !c.due_date) continue;
    const d = c.due_date < today ? today : c.due_date;
    if (d <= end) events.push({ date: d, amount: -c.due * L.rateOf(s, w.currency), label: w.name, kind: 'card', id: w.id });
  }
  const pb = L.personBalances(ctx);
  const people = Object.fromEntries(ctx.people.map((p) => [p.id, p]));
  for (const [pid, bal] of Object.entries(pb)) {
    if (Math.abs(bal) < 0.01) continue;
    const dues = ctx.txs.filter((t) => t.person_id === Number(pid) && t.due_date && t.due_date >= today && t.due_date <= end && (bal > 0 ? t.type === 'lend' : t.type === 'borrow'))
      .sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
    let left = Math.abs(bal);
    for (const t of dues) {
      if (left <= 0.01) break;
      const a = Math.min(left, n(t.amount) * n(t.rate || 1));
      left -= a;
      events.push({ date: t.due_date, amount: bal > 0 ? a : -a, label: people[pid]?.name || '', kind: bal > 0 ? 'debt_in' : 'debt_out', id: Number(pid) });
    }
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.amount - b.amount));
  const series = [];
  let bal = start, low = { date: today, balance: start }, ei = 0, inflow = 0, outflow = 0;
  for (let d = today; d <= end; d = addDays(d, 1)) {
    while (ei < events.length && events[ei].date === d) { const e = events[ei++]; bal += e.amount; if (e.amount > 0) inflow += e.amount; else outflow -= e.amount; }
    series.push({ period: d, balance: r2(bal) });
    if (bal < low.balance) low = { date: d, balance: bal };
  }
  const at = (k) => series[Math.min(series.length - 1, k)]?.balance ?? start;
  return {
    start: r2(start), end: r2(bal), inflow: r2(inflow), outflow: r2(outflow), days,
    low: { date: low.date, balance: r2(low.balance) }, d30: at(30), d60: at(60), d90: at(90),
    series, events: events.map((e) => ({ ...e, amount: r2(e.amount) })),
  };
}

// ---------- unusual spending ----------
// This month's spend per category / merchant vs. the average of the 3 months before it.
function unusual(ctx, { pct = 50, min = 300, today = L.today() } = {}) {
  const s = ctx.settings;
  const mon = today.slice(0, 7);
  const [y, m] = mon.split('-').map(Number);
  const prev = [1, 2, 3].map((k) => new Date(Date.UTC(y, m - 1 - k, 1)).toISOString().slice(0, 7));
  const cat = {}, mer = {};
  const add = (map, id, month, a) => { if (!id) return; const x = map[id] || (map[id] = {}); x[month] = (x[month] || 0) + a; };
  for (const t of ctx.txs) {
    if (t.type !== 'expense') continue;
    const mm = String(t.date).slice(0, 7);
    if (mm !== mon && !prev.includes(mm)) continue;
    const rate = n(t.rate || 1);
    if (t.splits && t.splits.length) for (const sp of t.splits) add(cat, sp.category_id || t.category_id, mm, n(sp.amount) * rate);
    else add(cat, t.category_id, mm, n(t.amount) * rate);
    add(mer, t.merchant_id, mm, n(t.amount) * rate);
  }
  const names = { category: Object.fromEntries(ctx.categories.map((c) => [c.id, c.name])), merchant: Object.fromEntries((ctx.merchants || []).map((c) => [c.id, c.name])) };
  const out = [];
  for (const [kind, map] of [['category', cat], ['merchant', mer]]) {
    for (const [id, x] of Object.entries(map)) {
      const cur = x[mon] || 0;
      const avg = prev.reduce((a, k) => a + (x[k] || 0), 0) / 3;
      if (!(avg > 0) || cur - avg < min || cur < avg * (1 + pct / 100)) continue;
      out.push({ kind, id: Number(id), name: names[kind][id] || '?', month: mon, spent: r2(cur), avg: r2(avg), pct: Math.round(((cur - avg) / avg) * 100) });
    }
  }
  void s;
  return out.sort((a, b) => b.pct - a.pct);
}

// ---------- zakat ----------
const HIJRI = (() => { try { return new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC' }); } catch { return null; } })();
function hijri(d) {
  if (!HIJRI) return null;
  const p = Object.fromEntries(HIJRI.formatToParts(new Date(d + 'T00:00:00Z')).map((x) => [x.type, x.value]));
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day) };
}
// next gregorian date (from `from`, inclusive) whose hijri month/day is m/d (day clamped to 29 for short months)
function nextHijri(from, m, d) {
  if (!HIJRI || !m || !d) return null;
  let prevDate = null;
  for (let i = 0; i < 400; i++) {
    const g = addDays(from, i);
    const h = hijri(g);
    if (h.m === m && (h.d === d || (d === 30 && h.d === 29 && hijri(addDays(g, 1)).m !== m))) return g;
    prevDate = g;
  }
  void prevDate;
  return null;
}

function zakat(ctx, { today = L.today() } = {}) {
  const s = ctx.settings;
  const z = { include_receivables: true, include_investments: false, deduct_payables: true, basis: 'gold', ...(s.zakat || {}) };
  const prices = require('./prices').derived(s);
  const wb = L.walletBalances(ctx);
  let cash = 0;
  for (const w of ctx.wallets) if (!L.isCard(w)) cash += Math.max(0, n(wb[w.id]) * L.rateOf(s, w.currency));
  const nw = L.netWorth(ctx);
  const ss = L.savingsStats(ctx);
  const savings = (ctx.savings || []).reduce((a, x) => a + n(ss[x.id]?.value), 0);
  const items = [
    { key: 'cash', amount: r2(cash), on: true },
    { key: 'savings', amount: r2(savings), on: true },
    { key: 'receivables', amount: nw.receivables, on: !!z.include_receivables },
    { key: 'investments', amount: nw.investments, on: !!z.include_investments },
    { key: 'payables', amount: -nw.payables, on: !!z.deduct_payables },
  ];
  const base = r2(items.filter((x) => x.on).reduce((a, x) => a + x.amount, 0));
  const gram = z.basis === 'silver' ? prices.silver || prices.silver999 || null : prices.gold24;
  const grams = z.basis === 'silver' ? 595 : 85;
  const nisab = gram ? r2(gram * grams) : null;
  const due = nisab !== null && base >= nisab ? r2(base * 0.025) : 0;
  const h = hijri(today);
  const next = nextHijri(today, Number(z.hijri_month), Number(z.hijri_day));
  // what was already paid since the last anniversary (a hijri year ≈ 354 days)
  const lastAnn = next ? addDays(next, -354) : addDays(today, -354);
  const catId = Number(z.category_id) || (ctx.categories.find((c) => /زكا|zakat/i.test(c.name))?.id ?? null);
  const paidTx = catId ? ctx.txs.filter((t) => t.type === 'expense' && (t.category_id === catId || (t.splits || []).some((x) => x.category_id === catId))) : [];
  const paid = r2(paidTx.filter((t) => t.date > lastAnn).reduce((a, t) => a + n(t.amount) * n(t.rate || 1), 0));
  return {
    settings: z, items, base, nisab, nisab_grams: grams, gram_price: gram, due, paid, remaining: r2(Math.max(0, due - paid)),
    hijri_today: h, next_date: next, days_left: next ? Math.round((Date.parse(next) - Date.parse(today)) / DAY) : null,
    category_id: catId, history: paidTx.slice(0, 30).map((t) => ({ id: t.id, date: t.date, amount: r2(n(t.amount) * n(t.rate || 1)), notes: t.notes })),
  };
}

module.exports = { forecast, unusual, zakat, hijri, nextHijri };
