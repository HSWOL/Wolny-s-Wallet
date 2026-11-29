// Bank-style returns for savings vaults (certificates, money funds).
// Every deposit is its own "lot" with its own schedule counted from the deposit date:
//  - daily: each day a lot was in the vault pays balance × rate / 365 the next day
//  - monthly / quarterly / semiannual / yearly: a lot pays balance × rate / periods-per-year
//    only when a full period since its deposit date has passed (like a bank certificate).
// When returns go back into the vault they compound (the lot grows); paid to a wallet they don't.
// Withdrawals take money from the newest lots first.
const PAY_STEP = { daily: [1, 'd'], monthly: [1, 'm'], quarterly: [3, 'm'], semiannual: [6, 'm'], yearly: [12, 'm'] };
const PAY_PER_YEAR = { daily: 365, monthly: 12, quarterly: 4, semiannual: 2, yearly: 1 };
const DAY = 86400000;

function payDate(start, k, step) {
  const [y, m, d] = String(start).slice(0, 10).split('-').map(Number);
  if (step[1] === 'd') return new Date(Date.UTC(y, m - 1, d + k)).toISOString().slice(0, 10);
  const mm = m - 1 + k * step[0];
  const last = new Date(Date.UTC(y, mm + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, mm, Math.min(d, last))).toISOString().slice(0, 10);
}
const addDays = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const toVault = (sv) => sv.payout_target !== 'wallet' || !sv.payout_wallet_id;

// flows: [{date, amount (base currency, + in / − out), id}] → events: [{date, amount, lots: [{from, days}]}] up to `end`
function schedule(sv, flows, end) {
  const step = PAY_STEP[sv.payout];
  const rate = Number(sv.rate_pct) / 100;
  if (!step || !(rate > 0) || !flows.length) return [];
  const per = PAY_PER_YEAR[sv.payout];
  const mat = sv.maturity_date ? String(sv.maturity_date).slice(0, 10) : null;
  const stop = mat && mat < end ? mat : end;
  const compound = toVault(sv);
  const list = flows.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id || 0) - (b.id || 0)));
  const lots = [];
  const events = [];
  let fi = 0;
  for (let d = list[0].date, guard = 0; d <= stop && guard < 40000; d = addDays(d, 1), guard++) {
    // returns due today, on balances as they stood at the end of yesterday
    let paid = 0;
    for (const lot of lots) {
      if (lot.bal <= 0.0001) continue;
      let due = false;
      if (step[1] === 'd') due = lot.start < d;
      else if (payDate(lot.start, lot.k + 1, step) === d) { due = true; lot.k++; }
      if (!due) continue;
      const amt = (lot.bal * rate) / per;
      paid += amt;
      if (compound) lot.bal += amt;
    }
    if (paid > 0) events.push({ date: d, amount: paid });
    // money in / out today
    while (fi < list.length && list[fi].date === d) {
      const f = list[fi++];
      if (f.amount > 0) lots.push({ start: d, bal: f.amount, k: 0 });
      else {
        let take = -f.amount;
        for (let i = lots.length - 1; i >= 0 && take > 0.0001; i--) { const x = Math.min(take, lots[i].bal); lots[i].bal -= x; take -= x; }
      }
    }
  }
  return events;
}

// Deposits and withdrawals of a vault, from loaded ledger transactions.
function flowsOf(sv, txs, { exclude } = {}) {
  return txs
    .filter((t) => t.savings_id === sv.id && (t.type === 'save_in' || t.type === 'save_out') && t.id !== exclude && !String(t.client_uid || '').startsWith('pay-'))
    .map((t) => ({ id: t.id, date: String(t.date).slice(0, 10), amount: (t.type === 'save_in' ? 1 : -1) * Number(t.amount) * Number(t.rate || 1) }));
}

// Turn events into the transactions that should exist: daily returns are one transaction per month
// (dated on its last day so far), periodic returns one per payout date.
function groupEvents(sv, events) {
  const out = [];
  if (sv.payout === 'daily') {
    const by = new Map();
    for (const e of events) {
      const key = e.date.slice(0, 7);
      const g = by.get(key) || { uid: `pay-${sv.id}-m${key}`, from: addDays(e.date, -1), date: e.date, amount: 0, count: 0 };
      g.amount += e.amount; g.count++; g.date = e.date;
      by.set(key, g);
    }
    out.push(...by.values());
  } else {
    for (const e of events) out.push({ uid: `pay-${sv.id}-${e.date}`, date: e.date, amount: e.amount, count: 1 });
  }
  for (const g of out) g.amount = Math.round(g.amount * 100) / 100;
  return out.filter((g) => g.amount > 0);
}

// What a new (or edited) deposit will earn: returns up to today, and the next payout after today.
function preview(sv, { amount, date }, today) {
  const flows = [{ id: 0, date, amount }];
  const step = PAY_STEP[sv.payout];
  if (!step) return null;
  const far = step[1] === 'd' ? addDays(today, 1) : payDate(date, Math.floor(daysBetween(date, today) / (step[0] * 28)) + 2, step);
  const ev = schedule(sv, flows, far > today ? far : addDays(today, 1));
  const past = ev.filter((e) => e.date <= today);
  const next = ev.find((e) => e.date > today) || null;
  const mat = sv.maturity_date ? String(sv.maturity_date).slice(0, 10) : null;
  return {
    days: Math.max(0, daysBetween(date, today)),
    earned: Math.round(past.reduce((a, e) => a + e.amount, 0) * 100) / 100,
    payouts: past.length,
    next: next && (!mat || next.date <= mat) ? { date: next.date, amount: Math.round(next.amount * 100) / 100 } : null,
    daily: Math.round(((amount * Number(sv.rate_pct)) / 100 / 365) * 100) / 100,
    compound: toVault(sv),
  };
}

module.exports = { PAY_STEP, PAY_PER_YEAR, payDate, schedule, flowsOf, groupEvents, preview, toVault };
