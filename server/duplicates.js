const L = require('./ledger');
const { q } = require('./db');

const OUT = ['expense', 'lend', 'repay_out', 'invest_in'];
const IN = ['income', 'borrow', 'repay_in', 'invest_out'];

async function findDuplicates(ctx) {
  const windowDays = Number(ctx.settings.duplicates?.window_days ?? 3);
  const reviewed = new Set((await q('SELECT pair_key FROM duplicate_reviews')).map((r) => r.pair_key));
  const cand = ctx.txs.filter((t) => OUT.includes(t.type) || IN.includes(t.type)).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  const pairs = [];
  for (let i = 0; i < cand.length; i++) {
    const a = cand[i];
    const da = new Date(a.date).getTime();
    for (let j = i + 1; j < cand.length; j++) {
      const b = cand[j];
      const db = new Date(b.date).getTime();
      if ((db - da) / 86400000 > windowDays) break;
      const sameDir = (OUT.includes(a.type) && OUT.includes(b.type)) || (IN.includes(a.type) && IN.includes(b.type));
      if (!sameDir) continue;
      if (Math.abs(L.n(a.amount) * L.n(a.rate) - L.n(b.amount) * L.n(b.rate)) > 0.009) continue;
      if (a.code_id && b.code_id) continue; // codes are expected to share amounts
      const key = `${Math.min(a.id, b.id)}-${Math.max(a.id, b.id)}`;
      if (reviewed.has(key)) continue;
      pairs.push({ key, a, b, same_wallet: a.wallet_id === b.wallet_id, days_apart: Math.round((db - da) / 86400000) });
    }
  }
  return pairs.reverse();
}

module.exports = { findDuplicates };
