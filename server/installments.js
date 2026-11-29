// Installment purchases: from an installment company (Sympl, valU...) or on one of your credit cards.
//  company: price → expense, interest + fees → expense, what you still owe → a debt (borrow) to the company,
//           and a monthly recurring payment ("lend" to the company) that closes itself when the debt is paid.
//  card:    the purchase goes on the card with card_months = N (the whole amount is held from the limit and
//           billed 1/N per statement), so no separate recurring is made (it is paid with the card).
const { q, one } = require('./db');

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

function calc(b) {
  const price = r2(b.price), down = Math.min(price, r2(b.down_payment)), months = Math.max(1, Math.min(120, Math.round(Number(b.months) || 1)));
  const financed = r2(price - down);
  const pct = Number(b.interest_pct) || 0;
  const mode = ['total', 'annual', 'monthly'].includes(b.interest_mode) ? b.interest_mode : 'annual';
  let interest = mode === 'total' ? (financed * pct) / 100 : mode === 'monthly' ? (financed * pct * months) / 100 : (financed * pct * months) / 1200;
  const fee = r2(b.admin_fee);
  const feeMode = b.fee_mode === 'financed' ? 'financed' : 'upfront';
  let installment = r2((financed + interest + (feeMode === 'financed' ? fee : 0)) / months);
  if (Number(b.installment) > 0) { installment = r2(b.installment); interest = Math.max(0, installment * months - financed - (feeMode === 'financed' ? fee : 0)); }
  interest = r2(interest);
  const total_debt = r2(financed + interest + (feeMode === 'financed' ? fee : 0));
  return { price, down, months, financed, interest_pct: pct, interest_mode: mode, interest, fee, fee_mode: feeMode, installment, total_debt, total_cost: r2(price + interest + fee) };
}

const addMonths = (d, k, day) => {
  const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number);
  const want = day || dd;
  const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + k, Math.min(want, last))).toISOString().slice(0, 10);
};
const schedule = (p) => Array.from({ length: p.months }, (_, k) => ({ n: k + 1, due: addMonths(p.first_due, k), amount: k === p.months - 1 ? r2(Number(p.total_debt) - Number(p.installment) * (p.months - 1)) : Number(p.installment) }));

async function feeCategory(lang) {
  const c = await one("SELECT id FROM categories WHERE deleted_at IS NULL AND (name LIKE '%فوايد%' OR name LIKE '%فوائد%' OR name LIKE '%interest%') ORDER BY id LIMIT 1");
  if (c) return c.id;
  const name = lang === 'en' ? 'Installment interest & fees' : 'فوايد ومصاريف تقسيط';
  const r = await q("INSERT INTO categories (name, kind) VALUES (?, 'expense')", [name]);
  return r.insertId;
}

async function ensureProviders() {
  const s = await one("SELECT v FROM settings WHERE k='inst_seeded'");
  if (s) return;
  const ex = await one('SELECT id FROM people WHERE deleted_at IS NULL AND installment_provider=1 LIMIT 1');
  if (!ex) {
    const p = await one("SELECT id FROM people WHERE deleted_at IS NULL AND LOWER(name)='sympl' LIMIT 1");
    if (p) await q('UPDATE people SET installment_provider=1 WHERE id=?', [p.id]);
    else await q("INSERT INTO people (name, kind, installment_provider, notes) VALUES ('Sympl', 'company', 1, 'شركة تقسيط')");
  }
  await q("INSERT INTO settings (k, v) VALUES ('inst_seeded', '1') ON DUPLICATE KEY UPDATE v='1'");
}

// how much of each plan is paid so far
async function progress(plans, L) {
  if (!plans.length) return {};
  const ctx = await L.loadAll();
  const today = L.today();
  const out = {};
  for (const p of plans) {
    let paid = 0, count = 0, next = null;
    const sch = schedule(p);
    if (p.source === 'card') {
      const card = ctx.wallets.find((w) => w.id === p.card_wallet_id);
      const sd = Number(card?.statement_day) || null;
      // one installment is billed on each statement after the purchase (or each month when no statement day)
      for (let k = 1; k <= p.months; k++) {
        const bill = sd ? addMonths(String(p.start_date).slice(0, 8) + '01', k - (Number(String(p.start_date).slice(8, 10)) < sd ? 1 : 0), sd) : addMonths(p.start_date, k);
        if (bill <= today) { count++; paid += sch[k - 1].amount; } else { next = bill; break; }
      }
    } else {
      const pays = ctx.txs.filter((t) => (p.recurring_id && t.recurring_id === p.recurring_id) || (t.installment_id === p.id && ['lend', 'repay_out'].includes(t.type)) || (t.installment_id === p.id && t.type === 'income' && t.income_target === 'receivable'));
      paid = pays.reduce((a, t) => a + Number(t.amount) * Number(t.rate || 1), 0);
      count = Math.min(p.months, Math.floor((paid + 0.5) / Math.max(1, Number(p.installment))));
      const rec = p.recurring_id ? await one('SELECT next_due, active FROM recurring WHERE id=?', [p.recurring_id]) : null;
      next = paid < Number(p.total_debt) - 0.5 ? (rec?.active ? String(rec.next_due).slice(0, 10) : sch[count]?.due || null) : null;
    }
    paid = r2(Math.min(paid, Number(p.total_debt)));
    out[p.id] = { paid, remaining: r2(Number(p.total_debt) - paid), paid_count: count, next_due: next, pct: Number(p.total_debt) ? Math.round((paid / Number(p.total_debt)) * 100) : 100, overdue: !!(next && next < today) };
  }
  return out;
}

// stop the monthly reminder once a company plan is fully paid
async function closeFinished() {
  const plans = await q("SELECT * FROM installment_plans WHERE deleted_at IS NULL AND status='active' AND source='company'");
  if (!plans.length) return;
  const L = require('./ledger');
  const pr = await progress(plans, L);
  for (const p of plans) {
    if (pr[p.id].remaining <= 0.5) {
      await q("UPDATE installment_plans SET status='done' WHERE id=?", [p.id]);
      if (p.recurring_id) await q('UPDATE recurring SET active=0 WHERE id=?', [p.recurring_id]);
    }
  }
}

function routes(r, { wrap, q: qq, one: oo, dbtx, validateTx, saveTx, audit, bad, L }) {
  void qq; void oo;
  const mk = async (body, settings, extra = {}) => {
    const v = await validateTx(body, settings);
    if (v.error) throw Object.assign(new Error(v.error), { code: v.error });
    return dbtx(async (cq) => {
      const id = await saveTx(cq, null, v);
      await cq('UPDATE transactions SET installment_id=?, client_uid=? WHERE id=?', [extra.plan, extra.uid || null, id]);
      return id;
    });
  };

  r.get('/installments', wrap(async (req, res) => {
    await ensureProviders();
    const plans = await q('SELECT * FROM installment_plans WHERE deleted_at IS NULL ORDER BY status, start_date DESC, id DESC');
    const pr = await progress(plans, L);
    const providers = await q('SELECT * FROM people WHERE deleted_at IS NULL AND installment_provider=1 ORDER BY name');
    const pb = L.personBalances(await L.loadAll());
    res.json({
      plans: plans.map((p) => ({ ...p, ...pr[p.id], schedule: schedule(p) })),
      providers: providers.map((p) => ({ ...p, balance: r2(pb[p.id] || 0) })),
    });
  }));

  r.post('/installments/preview', wrap(async (req, res) => res.json(calc(req.body || {}))));

  r.post('/installments', wrap(async (req, res) => {
    const b = req.body || {};
    const c = calc(b);
    const source = b.source === 'card' ? 'card' : 'company';
    const name = String(b.name || '').trim().slice(0, 150);
    if (!name) return bad(res, 'name_required');
    if (!(c.price > 0)) return bad(res, 'amount_required');
    const start = /^\d{4}-\d{2}-\d{2}$/.test(b.start_date || '') ? b.start_date : L.today();
    const payDay = Math.max(1, Math.min(31, Number(b.pay_day) || Number(start.slice(8, 10))));
    let first = /^\d{4}-\d{2}-\d{2}$/.test(b.first_due || '') ? b.first_due : addMonths(start, 1, payDay);
    const walletId = Number(b.wallet_id) || null;
    const cardId = source === 'card' ? Number(b.card_wallet_id) || null : null;
    const personId = source === 'company' ? Number(b.person_id) || null : null;
    if (source === 'card' && !cardId) return bad(res, 'card_required');
    if (source === 'company' && !personId) return bad(res, 'person_required');
    if (source === 'company' && !walletId) return bad(res, 'wallet_required');
    if ((c.down > 0 || (c.fee > 0 && c.fee_mode === 'upfront' && source === 'company')) && !walletId) return bad(res, 'wallet_required');
    const settings = await L.getSettings();
    const lang = settings.language === 'en' ? 'en' : 'ar';
    const ins = await q(`INSERT INTO installment_plans (name, source, person_id, card_wallet_id, wallet_id, category_id, merchant_id, price, down_payment, interest_pct, interest_mode, interest_amount, admin_fee, fee_mode, months, installment, total_debt, start_date, first_due, notes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [name, source, personId, cardId, walletId, Number(b.category_id) || null, Number(b.merchant_id) || null, c.price, c.down, c.interest_pct, c.interest_mode, c.interest, c.fee, c.fee_mode, c.months, c.installment, c.total_debt, start, first, b.notes ? String(b.notes).slice(0, 1000) : null]);
    const id = ins.insertId;
    const lbl = (x) => `${x} · ${name}`;
    const T = lang === 'en' ? { inst: 'Installments', fees: 'Interest & fees', down: 'Down payment', debt: 'Installment debt', pay: 'Installment' } : { inst: 'تقسيط', fees: 'فوايد ومصاريف تقسيط', down: 'مقدم', debt: 'مديونية تقسيط', pay: 'قسط' };
    try {
      const feeCat = c.interest + c.fee > 0 ? await feeCategory(lang) : null;
      const base = { date: start, time: '12:00', category_id: Number(b.category_id) || null, merchant_id: Number(b.merchant_id) || null };
      if (source === 'company') {
        await mk({ ...base, type: 'expense', amount: c.price, wallet_id: walletId, notes: lbl(T.inst) }, settings, { plan: id, uid: `inst-${id}-price` });
        if (c.interest + c.fee > 0) await mk({ ...base, type: 'expense', amount: r2(c.interest + c.fee), wallet_id: walletId, category_id: feeCat, merchant_id: null, notes: lbl(T.fees) }, settings, { plan: id, uid: `inst-${id}-fees` });
        if (c.total_debt > 0) await mk({ type: 'borrow', date: start, time: '12:00', amount: c.total_debt, wallet_id: walletId, person_id: personId, notes: lbl(T.debt) }, settings, { plan: id, uid: `inst-${id}-debt` });
        const pname = (await one('SELECT name FROM people WHERE id=?', [personId]))?.name || '';
        if (c.total_debt > 0) {
          const rr = await q("INSERT INTO recurring (name,type,amount,wallet_id,person_id,frequency,every_n,next_due,remind_days_before,notify,active,notes) VALUES (?,?,?,?,?,'monthly',1,?,?,1,1,'auto-inst')",
            [`${T.pay} · ${name}${pname ? ' · ' + pname : ''}`.slice(0, 150), 'lend', c.installment, walletId, personId, first, Math.max(0, Number(b.remind_days) || 3)]);
          await q('UPDATE installment_plans SET recurring_id=? WHERE id=?', [rr.insertId, id]);
          // installments already due (plan recorded late): pay them from the wallet if asked
          if (b.backfill) {
            const sch = schedule({ ...c, first_due: first, total_debt: c.total_debt, installment: c.installment, months: c.months });
            let nd = first;
            for (const x of sch) {
              if (x.due > L.today()) break;
              await mk({ type: 'lend', date: x.due, time: '12:00', amount: x.amount, wallet_id: walletId, person_id: personId, recurring_id: rr.insertId, notes: `${T.pay} ${x.n}/${c.months} · ${name}` }, settings, { plan: id, uid: `inst-${id}-p${x.n}` });
              nd = addMonths(first, x.n);
            }
            await q('UPDATE recurring SET next_due=? WHERE id=?', [nd, rr.insertId]);
          }
        }
      } else {
        if (c.down > 0) await mk({ ...base, type: 'expense', amount: c.down, wallet_id: walletId, notes: lbl(T.down) }, settings, { plan: id, uid: `inst-${id}-down` });
        if (c.financed > 0) await mk({ ...base, type: 'expense', amount: c.financed, wallet_id: cardId, card_months: c.months > 1 ? c.months : null, no_bonus: b.no_bonus ? 1 : 0, notes: lbl(T.inst) }, settings, { plan: id, uid: `inst-${id}-price` });
        const financedCost = r2(c.interest + (c.fee_mode === 'financed' ? c.fee : 0));
        if (financedCost > 0) await mk({ ...base, type: 'expense', amount: financedCost, wallet_id: cardId, category_id: feeCat, merchant_id: null, card_months: c.months > 1 ? c.months : null, no_bonus: 1, notes: lbl(T.fees) }, settings, { plan: id, uid: `inst-${id}-fees` });
        if (c.fee > 0 && c.fee_mode === 'upfront') await mk({ ...base, type: 'expense', amount: c.fee, wallet_id: cardId, category_id: feeCat, merchant_id: null, no_bonus: 1, notes: lbl(T.fees) }, settings, { plan: id, uid: `inst-${id}-adm` });
      }
    } catch (e) {
      // undo a half-made plan
      await q('UPDATE transactions SET deleted_at=NOW(), client_uid=NULL WHERE installment_id=?', [id]);
      await q("UPDATE recurring SET deleted_at=NOW() WHERE notes='auto-inst' AND id=(SELECT recurring_id FROM installment_plans WHERE id=?)", [id]);
      await q('DELETE FROM installment_plans WHERE id=?', [id]);
      return bad(res, e.code || e.message);
    }
    await audit('installment_plans', id, 'create', null, { name, source, ...c }, `${name} ${c.months}×${c.installment}`);
    await closeFinished();
    res.json(await one('SELECT * FROM installment_plans WHERE id=?', [id]));
  }));

  // early payoff (company plans): pay what's left, optionally with a discount the company gives
  r.post('/installments/:id/payoff', wrap(async (req, res) => {
    const p = await one('SELECT * FROM installment_plans WHERE id=? AND deleted_at IS NULL', [req.params.id]);
    if (!p || p.source !== 'company') return bad(res, 'not_found');
    const pr = (await progress([p], L))[p.id];
    const b = req.body || {};
    const discount = Math.min(pr.remaining, r2(b.discount));
    const amount = r2(b.amount || pr.remaining - discount);
    const settings = await L.getSettings();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : L.today();
    const en = settings.language === 'en';
    if (amount > 0) await mk({ type: 'lend', date, amount, wallet_id: Number(b.wallet_id) || p.wallet_id, person_id: p.person_id, notes: `${en ? 'Early payoff' : 'سداد معجل'} · ${p.name}` }, settings, { plan: p.id, uid: `inst-${p.id}-payoff-${Date.now()}` });
    if (discount > 0) await mk({ type: 'income', income_target: 'receivable', date, amount: discount, person_id: p.person_id, notes: `${en ? 'Early payoff discount' : 'خصم سداد معجل'} · ${p.name}` }, settings, { plan: p.id, uid: `inst-${p.id}-disc-${Date.now()}` });
    await closeFinished();
    res.json({ ok: true });
  }));

  r.put('/installments/:id', wrap(async (req, res) => {
    const p = await one('SELECT * FROM installment_plans WHERE id=? AND deleted_at IS NULL', [req.params.id]);
    if (!p) return bad(res, 'not_found');
    const b = req.body || {};
    await q('UPDATE installment_plans SET name=?, notes=? WHERE id=?', [String(b.name || p.name).slice(0, 150), b.notes ?? p.notes, p.id]);
    if (p.recurring_id && b.next_due && /^\d{4}-\d{2}-\d{2}$/.test(b.next_due)) await q('UPDATE recurring SET next_due=? WHERE id=?', [b.next_due, p.recurring_id]);
    res.json({ ok: true });
  }));

  // delete a plan and everything it made (purchase, fees, debt, reminder and its payments)
  r.delete('/installments/:id', wrap(async (req, res) => {
    const p = await one('SELECT * FROM installment_plans WHERE id=? AND deleted_at IS NULL', [req.params.id]);
    if (!p) return bad(res, 'not_found');
    await q('UPDATE transactions SET deleted_at=NOW(), client_uid=NULL WHERE deleted_at IS NULL AND (installment_id=? OR (? IS NOT NULL AND recurring_id=?))', [p.id, p.recurring_id, p.recurring_id]);
    if (p.recurring_id) await q('UPDATE recurring SET deleted_at=NOW() WHERE id=?', [p.recurring_id]);
    await q('UPDATE installment_plans SET deleted_at=NOW() WHERE id=?', [p.id]);
    await audit('installment_plans', p.id, 'delete', p, null, p.name);
    res.json({ ok: true });
  }));
}

module.exports = { calc, schedule, routes, closeFinished, progress, addMonths };
