const express = require('express');
const { q, one, tx: dbtx } = require('./db');
const installments = require('./installments');
const insights = require('./insights');
const L = require('./ledger');
const reports = require('./reports');
const { findDuplicates } = require('./duplicates');
const notify = require('./notify');
const auth = require('./auth');

const r = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const bad = (res, error, extra = {}) => res.status(400).json({ error, ...extra });
const nul = (v) => (v === '' || v === undefined ? null : v);
const num = (v) => (v === '' || v === undefined || v === null ? null : Number(v));

async function audit(entity, id, action, before, after, summary = null) {
  try {
    await q('INSERT INTO audit_log (entity, entity_id, action, summary, before_json, after_json) VALUES (?,?,?,?,?,?)', [
      entity, id, action, summary, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null,
    ]);
  } catch (e) { console.error('audit', e.message); }
}

// ---------- auth ----------
r.post('/auth/login', wrap(auth.login));
r.post('/auth/logout', auth.logout);
r.get('/health', wrap(async (req, res) => { const p = await require('./prices').getRaw().catch(() => ({})); res.json({ ok: true, prices: { status: p.status || null, updated_at: p.updated_at || null } }); }));
const prayer = require('./prayer');
prayer.publicRoutes(r);
r.use(wrap(auth.requireAuth));
const applock = require('./applock');
applock.routes(r);
r.use(applock.requireUnlocked);
r.get('/auth/me', (req, res) => res.json(req.user));
r.post('/auth/password', wrap(auth.changePassword));

// ---------- settings ----------
r.get('/settings', wrap(async (req, res) => res.json(await publicSettings())));
async function publicSettings() {
  const s = await L.getSettings();
  delete s.jwt_secret; delete s.vapid; delete s.seeded; delete s.gdrive; delete s.applock;
  return s;
}
r.put('/settings', wrap(async (req, res) => {
  const allowed = ['language', 'theme', 'base_currency', 'multi_currency', 'currencies', 'codes', 'dashboard', 'duplicates', 'notifications', 'date_format', 'first_day', 'invoice_name', 'favorites', 'statement_options', 'credit_card_mode', 'subs_dismissed', 'zakat', 'features', 'prayer'];
  for (const [k, v] of Object.entries(req.body || {})) {
    if (!allowed.includes(k)) continue;
    await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [k, JSON.stringify(v)]);
  }
  await audit('settings', null, 'update', null, req.body, Object.keys(req.body || {}).join(', '));
  res.json(await publicSettings());
}));

// ---------- bootstrap ----------
r.get('/bootstrap', wrap(async (req, res) => {
  const ctx = await L.loadAll();
  const wb = L.walletBalances(ctx);
  const pb = L.personBalances(ctx);
  const inv = L.investmentStats(ctx);
  const s = ctx.settings;
  delete s.jwt_secret; delete s.vapid; delete s.seeded; delete s.gdrive; delete s.applock;
  const counts = {
    tx: {}, // per entity usage counts
  };
  const cnt = (key, id) => { if (!id) return; counts.tx[key] ||= {}; counts.tx[key][id] = (counts.tx[key][id] || 0) + 1; };
  for (const t of ctx.txs) {
    cnt('wallet', t.wallet_id); if (t.to_wallet_id) cnt('wallet', t.to_wallet_id);
    cnt('person', t.person_id); cnt('category', t.category_id); cnt('investment', t.investment_id);
    for (const sp of t.splits) if (sp.category_id && sp.category_id !== t.category_id) cnt('category', sp.category_id);
    for (const tg of t.tag_ids) cnt('tag', tg);
  }
  const unread = await one('SELECT COUNT(*) c FROM notifications WHERE read_at IS NULL');
  const dueRec = await one('SELECT COUNT(*) c FROM recurring WHERE deleted_at IS NULL AND active=1 AND DATE_SUB(next_due, INTERVAL remind_days_before DAY) <= ?', [L.today()]);
  const pendingCodes = await one("SELECT COUNT(*) c FROM codes WHERE deleted_at IS NULL AND status='pending'");
  const dups = await findDuplicates(ctx);
  res.json({
    user: req.user,
    settings: s,
    wallets: ctx.wallets.map((w) => ({ ...w, balance: wb[w.id], tx_count: counts.tx.wallet?.[w.id] || 0 })),
    people: ctx.people.map((p) => ({ ...p, balance: pb[p.id] || 0, tx_count: counts.tx.person?.[p.id] || 0 })),
    categories: ctx.categories.map((c) => ({ ...c, tx_count: counts.tx.category?.[c.id] || 0 })),
    investments: ctx.investments.map((i) => ({ ...i, ...inv[i.id], tx_count: counts.tx.investment?.[i.id] || 0 })),
    tags: ctx.tags.map((t) => ({ ...t, tx_count: counts.tx.tag?.[t.id] || 0 })),
    marketers: await q('SELECT * FROM marketers WHERE deleted_at IS NULL ORDER BY active DESC, name'),
    merchants: (() => {
      const today = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
      const mon = today.slice(0, 7);
      const pm = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
      const st = {};
      for (const t of ctx.txs) {
        if (!t.merchant_id || t.type !== 'expense') continue;
        const a = Number(t.amount) * Number(t.rate || 1);
        const x = st[t.merchant_id] || (st[t.merchant_id] = { total: 0, count: 0, month_spend: 0, prev_month_spend: 0, last_date: null });
        x.total += a; x.count++;
        const m = String(t.date).slice(0, 7);
        if (m === mon) x.month_spend += a; else if (m === pm) x.prev_month_spend += a;
        if (!x.last_date || t.date > x.last_date) x.last_date = t.date;
      }
      const r2 = (v) => Math.round(v * 100) / 100;
      return (ctx.merchants || []).map((m) => { const x = st[m.id] || {}; return { ...m, total: r2(x.total || 0), tx_count: x.count || 0, month_spend: r2(x.month_spend || 0), prev_month_spend: r2(x.prev_month_spend || 0), last_date: x.last_date || null }; });
    })(),
    cards: L.cardStats(ctx),
    payment_methods: await q('SELECT * FROM payment_methods WHERE deleted_at IS NULL ORDER BY sort, id'),
    savings: (() => { const ss = L.savingsStats(ctx); return ctx.savings.map((x) => ({ ...x, ...ss[x.id] })); })(),
    prices: require('./prices').derived(ctx.settings),
    badges: { notifications: unread.c, recurring: dueRec.c, codes: pendingCodes.c, duplicates: dups.length },
    today: L.today(),
  });
}));

// ---------- generic CRUD ----------
const ENTITIES = {
  wallets: ['name', 'type', 'currency', 'opening_balance', 'color', 'low_balance', 'archived', 'notes', 'sort', 'credit_limit', 'statement_day', 'due_day', 'min_pay_pct', 'remind_days', 'bonus_per', 'bonus_value', 'fx_fee_pct', 'spend_limit', 'late_fee', 'interest_pct', 'bonus_expiry_months'],
  merchants: ['name', 'kind', 'category_id', 'color', 'notes'],
  people: ['name', 'kind', 'phone', 'email', 'notes', 'invoice_from', 'installment_provider'],
  categories: ['name', 'kind', 'parent_id', 'color', 'monthly_budget', 'notes'],
  tags: ['name', 'color'],
  investments: ['name', 'type', 'currency', 'start_date', 'status', 'notes', 'area_m2', 'price_per_m2', 'contract_price', 'unit_info'],
  savings: ['name', 'kind', 'currency', 'karat', 'rate_pct', 'maturity_date', 'payout', 'start_date', 'payout_wallet_id', 'payout_auto', 'payout_target', 'color', 'notes', 'archived'],
  goals: ['name', 'target', 'saved', 'wallet_id', 'savings_id', 'deadline', 'notes'],
  marketers: ['name', 'phone', 'active', 'notes', 'invoice_from'],
  payment_methods: ['name', 'active', 'sort'],
  recurring: ['name', 'type', 'amount', 'wallet_id', 'category_id', 'person_id', 'investment_id', 'frequency', 'every_n', 'next_due', 'remind_days_before', 'notify', 'active', 'notes'],
};
const NUMERIC = ['spend_limit', 'late_fee', 'interest_pct', 'bonus_expiry_months', 'credit_limit', 'statement_day', 'due_day', 'min_pay_pct', 'remind_days', 'bonus_per', 'bonus_value', 'fx_fee_pct', 'area_m2', 'price_per_m2', 'contract_price', 'opening_balance', 'low_balance', 'monthly_budget', 'target', 'saved', 'amount', 'parent_id', 'wallet_id', 'category_id', 'person_id', 'investment_id', 'every_n', 'remind_days_before', 'sort', 'karat', 'rate_pct', 'payout_wallet_id', 'savings_id'];
const BOOL = ['archived', 'notify', 'active', 'payout_auto'];

function pick(entity, body) {
  const out = {};
  for (const f of ENTITIES[entity]) {
    if (!(f in body)) continue;
    let v = body[f];
    if (BOOL.includes(f)) v = v ? 1 : 0;
    else if (NUMERIC.includes(f)) v = num(v);
    else v = nul(v);
    out[f] = v;
  }
  return out;
}

for (const entity of Object.keys(ENTITIES)) {
  r.get(`/${entity}`, wrap(async (req, res) => res.json(await q(`SELECT * FROM ${entity} WHERE deleted_at IS NULL ORDER BY id`))));
  r.get(`/${entity}/:id`, wrap(async (req, res) => {
    const row = await one(`SELECT * FROM ${entity} WHERE id=?`, [req.params.id]);
    if (!row) return res.status(404).json({ error: 'not_found' });
    res.json(row);
  }));
  r.post(`/${entity}`, wrap(async (req, res) => {
    const data = pick(entity, req.body || {});
    if (!data.name) return bad(res, 'name_required');
    if (entity === 'recurring' && !data.next_due) return bad(res, 'next_due_required');
    if (entity === 'goals' && !(data.target > 0)) return bad(res, 'target_required');
    const keys = Object.keys(data);
    const result = await q(`INSERT INTO ${entity} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => data[k]));
    const row = await one(`SELECT * FROM ${entity} WHERE id=?`, [result.insertId]);
    await audit(entity, row.id, 'create', null, row, row.name);
    if (entity === 'savings') await runPayouts().catch(() => {});
    res.json(row);
  }));
  r.put(`/${entity}/:id`, wrap(async (req, res) => {
    const before = await one(`SELECT * FROM ${entity} WHERE id=?`, [req.params.id]);
    if (!before) return res.status(404).json({ error: 'not_found' });
    const data = pick(entity, req.body || {});
    if (entity === 'categories' && data.parent_id) {
      if (Number(data.parent_id) === Number(req.params.id)) return bad(res, 'invalid_parent');
      const ctx = await L.loadAll();
      if (L.categoryTree(ctx, req.params.id).has(Number(data.parent_id))) return bad(res, 'invalid_parent');
    }
    // switching automatic returns on (or changing how often) starts counting from today, no back-fill
    // switching automatic returns on, or changing how they are paid, recalculates them from the start date
    const ch = (k) => k in data && String(data[k] ?? '') !== String(before[k] ?? '');
    if (entity === 'savings' && ((Number(data.payout_auto) && !before.payout_auto) || (Number(data.payout_auto ?? before.payout_auto) && (ch('payout') || ch('start_date') || ch('payout_target') || ch('payout_wallet_id'))))) {
      data.last_payout = null;
      await q("UPDATE transactions SET deleted_at=NOW(), client_uid=NULL WHERE deleted_at IS NULL AND savings_id=? AND client_uid LIKE ?", [req.params.id, `pay-${Number(req.params.id)}-%`]);
    }
    const keys = Object.keys(data);
    if (keys.length) await q(`UPDATE ${entity} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, [...keys.map((k) => data[k]), req.params.id]);
    const row = await one(`SELECT * FROM ${entity} WHERE id=?`, [req.params.id]);
    await audit(entity, row.id, 'update', before, row, row.name);
    if (entity === 'savings') await runPayouts().catch((e) => console.error('payouts', e.message));
    res.json(row);
  }));
  r.delete(`/${entity}/:id`, wrap(async (req, res) => {
    const before = await one(`SELECT * FROM ${entity} WHERE id=?`, [req.params.id]);
    if (!before) return res.status(404).json({ error: 'not_found' });
    await q(`UPDATE ${entity} SET deleted_at=NOW() WHERE id=?`, [req.params.id]);
    await audit(entity, before.id, 'delete', before, null, before.name);
    res.json({ ok: true });
  }));
}

// ---------- investment valuations ----------
r.get('/investments/:id/valuations', wrap(async (req, res) => res.json(await q('SELECT * FROM investment_valuations WHERE investment_id=? ORDER BY date DESC, id DESC', [req.params.id]))));
r.post('/investments/:id/valuations', wrap(async (req, res) => {
  const { date, notes } = req.body || {};
  let { value } = req.body || {};
  const unit = req.body?.unit_price !== undefined && req.body.unit_price !== '' ? Number(req.body.unit_price) : null;
  if (unit !== null) { // real estate: price per metre × area
    const inv = await one('SELECT area_m2 FROM investments WHERE id=?', [req.params.id]);
    value = Number(inv?.area_m2 || 0) * unit;
    const later = await one('SELECT id FROM investment_valuations WHERE investment_id=? AND unit_price IS NOT NULL AND date>?', [req.params.id, date]);
    if (!later) await q('UPDATE investments SET price_per_m2=? WHERE id=?', [unit, req.params.id]);
  }
  if (!date || value === undefined || value === '') return bad(res, 'value_required');
  const result = await q('INSERT INTO investment_valuations (investment_id,date,value,notes,unit_price) VALUES (?,?,?,?,?)', [req.params.id, date, Number(value), nul(notes), unit]);
  await audit('investment_valuations', result.insertId, 'create', null, req.body, `investment ${req.params.id}`);
  res.json({ ok: true, id: result.insertId });
}));
// payment plan (instalments) of an investment, e.g. a flat bought in instalments
r.get('/investments/:id/installments', wrap(async (req, res) => res.json(await q('SELECT * FROM investment_installments WHERE investment_id=? ORDER BY due_date, id', [req.params.id]))));
r.put('/investments/:id/installments', wrap(async (req, res) => {
  const list = Array.isArray(req.body?.items) ? req.body.items : [];
  const rows = list.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x.due_date || '')) && Number(x.amount) > 0).slice(0, 2000);
  const before = await q('SELECT * FROM investment_installments WHERE investment_id=?', [req.params.id]);
  await dbtx(async (cq) => {
    await cq('DELETE FROM investment_installments WHERE investment_id=?', [req.params.id]);
    for (const x of rows) await cq('INSERT INTO investment_installments (investment_id,due_date,amount,label) VALUES (?,?,?,?)', [req.params.id, x.due_date, Number(x.amount), x.label ? String(x.label).slice(0, 120) : null]);
  });
  await audit('investment_installments', Number(req.params.id), 'update', before, rows, `${rows.length} instalments`);
  res.json(await q('SELECT * FROM investment_installments WHERE investment_id=? ORDER BY due_date, id', [req.params.id]));
}));
// Save a payment plan, record the instalments already due as paid (from a wallet),
// and add the coming instalments to the recurring list so they get reminders.
r.post('/investments/:id/plan', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const inv = await one('SELECT * FROM investments WHERE id=? AND deleted_at IS NULL', [id]);
  if (!inv) return res.status(404).json({ error: 'not_found' });
  const b = req.body || {};
  const items = (Array.isArray(b.items) ? b.items : []).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(String(x.due_date || '')) && Number(x.amount) > 0).slice(0, 3000)
    .sort((a, c) => (a.due_date < c.due_date ? -1 : a.due_date > c.due_date ? 1 : 0));
  await dbtx(async (cq) => {
    await cq('DELETE FROM investment_installments WHERE investment_id=?', [id]);
    for (const x of items) await cq('INSERT INTO investment_installments (investment_id,due_date,amount,label) VALUES (?,?,?,?)', [id, x.due_date, Number(x.amount), x.label ? String(x.label).slice(0, 120) : null]);
  });
  const settings = await L.getSettings();
  const today = L.today();
  let made = 0;
  if (b.backfill_wallet_id) {
    const r0 = await one("SELECT COALESCE(SUM(CASE WHEN type='invest_in' THEN amount*rate WHEN type='invest_out' THEN -amount*rate ELSE 0 END),0) paid FROM transactions WHERE deleted_at IS NULL AND investment_id=?", [id]);
    let paid = Number(r0?.paid || 0), cum = 0;
    for (let i = 0; i < items.length; i++) {
      const x = items[i];
      cum += Number(x.amount);
      if (x.due_date > today) break;
      const open = Math.round(Math.min(Number(x.amount), cum - paid) * 100) / 100;
      if (open <= 0.004) continue;
      const v = await validateTx({ type: 'invest_in', date: x.due_date, time: '10:00', amount: open, wallet_id: Number(b.backfill_wallet_id), investment_id: id, notes: `${x.label || ''} · ${inv.name}`.replace(/^ · /, '') }, settings);
      if (v.error) return bad(res, v.error, v);
      await dbtx(async (cq) => { const nid = await saveTx(cq, null, v); await cq('UPDATE transactions SET client_uid=? WHERE id=?', [`plan-${id}-${x.due_date}-${i}`, nid]); });
      paid += open; made++;
    }
  }
  let recs = 0;
  if (Array.isArray(b.recurring)) {
    await q("UPDATE recurring SET deleted_at=NOW() WHERE deleted_at IS NULL AND investment_id=? AND notes='auto-plan'", [id]);
    for (const x of b.recurring) {
      if (!(Number(x.amount) > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(x.next_due || ''))) continue;
      await q("INSERT INTO recurring (name,type,amount,wallet_id,investment_id,frequency,every_n,next_due,remind_days_before,notify,active,notes) VALUES (?,?,?,?,?,?,?,?,?,1,1,'auto-plan')",
        [String(x.name || inv.name).slice(0, 150), 'invest_in', Number(x.amount), b.wallet_id || b.backfill_wallet_id || null, id, x.frequency === 'yearly' ? 'yearly' : 'monthly', Math.max(1, Number(x.every_n) || 1), x.next_due, 3]);
      recs++;
    }
  }
  await audit('investment_installments', id, 'update', null, { items: items.length, made, recs }, `plan ${items.length}`);
  await closeFinishedPlans([id]);
  res.json({ ok: true, installments: items.length, backfilled: made, recurring: recs });
}));
// When a plan is fully paid (e.g. after an early payment) stop its reminders.
async function closeFinishedPlans(invIds) {
  for (const id of new Set(invIds.filter(Boolean).map(Number))) {
    const plan = await one('SELECT COALESCE(SUM(amount),0) total, COUNT(*) n FROM investment_installments WHERE investment_id=?', [id]);
    if (!plan || !Number(plan.n)) continue;
    const r0 = await one("SELECT COALESCE(SUM(CASE WHEN type='invest_in' THEN amount*rate WHEN type='invest_out' THEN -amount*rate ELSE 0 END),0) paid FROM transactions WHERE deleted_at IS NULL AND investment_id=?", [id]);
    const done = Number(r0.paid) >= Number(plan.total) - 0.005;
    if (done) await q("UPDATE recurring SET active=0 WHERE deleted_at IS NULL AND investment_id=? AND type='invest_in' AND notes='auto-plan' AND active=1", [id]);
  }
}
r.delete('/valuations/:id', wrap(async (req, res) => {
  const before = await one('SELECT * FROM investment_valuations WHERE id=?', [req.params.id]);
  await q('DELETE FROM investment_valuations WHERE id=?', [req.params.id]);
  await audit('investment_valuations', Number(req.params.id), 'delete', before, null);
  res.json({ ok: true });
}));

// ---------- transactions ----------
r.get('/transactions', wrap(async (req, res) => {
  const ctx = await L.loadAll();
  const items = L.filterTxs(ctx, req.query);
  let income = 0, expense = 0, inflow = 0, outflow = 0;
  const walletFilter = req.query.wallet_id ? String(req.query.wallet_id).split(',').map(Number) : null;
  for (const t of items) {
    const e = L.effects(t);
    income += e.income.reduce((a, x) => a + x.amount, 0);
    expense += e.expense.reduce((a, x) => a + x.amount, 0);
    for (const [wid, v] of Object.entries(e.wallets)) {
      if (walletFilter && !walletFilter.includes(Number(wid))) continue;
      const w = ctx.wallets.find((x) => x.id === Number(wid));
      const rate = w ? L.rateOf(ctx.settings, w.currency) : 1;
      if (v > 0) inflow += v * rate; else outflow += -v * rate;
    }
  }
  const limit = Math.min(Number(req.query.limit || 100), 5000);
  const offset = Number(req.query.offset || 0);
  res.json({
    total: items.length,
    sums: { income: L.r2(income), expense: L.r2(expense), net: L.r2(income - expense), inflow: L.r2(inflow), outflow: L.r2(outflow), amount: L.r2(items.reduce((a, t) => a + L.n(t.amount) * L.n(t.rate), 0)) },
    items: items.slice(offset, offset + limit),
  });
}));

r.get('/transactions/:id', wrap(async (req, res) => {
  const t = await one('SELECT * FROM transactions WHERE id=?', [req.params.id]);
  if (!t) return res.status(404).json({ error: 'not_found' });
  t.splits = await q('SELECT * FROM transaction_splits WHERE transaction_id=? ORDER BY id', [t.id]);
  t.tag_ids = (await q('SELECT tag_id FROM transaction_tags WHERE transaction_id=?', [t.id])).map((x) => x.tag_id);
  t.attachment_list = await q('SELECT id, name, mime, size, created_at FROM attachments WHERE transaction_id=?', [t.id]);
  t.history = await q("SELECT id, action, created_at, before_json, after_json FROM audit_log WHERE entity='transactions' AND entity_id=? ORDER BY id DESC", [t.id]);
  res.json(t);
}));

async function validateTx(body, settings) {
  const t = {};
  t.type = body.type;
  if (!L.TYPES.includes(t.type)) return { error: 'invalid_type' };
  t.date = body.date || L.today();
  t.time = /^\d{2}:\d{2}/.test(body.time || '') ? String(body.time).slice(0, 5) : (body.date && body.date !== L.today() ? null : L.nowTime());
  t.amount = Number(body.amount);
  if (!(t.amount > 0)) return { error: 'amount_required' };
  t.wallet_id = num(body.wallet_id);
  t.to_wallet_id = t.type === 'transfer' ? num(body.to_wallet_id) : null;
  t.to_amount = t.type === 'transfer' ? num(body.to_amount) : null;
  t.person_id = num(body.person_id);
  t.category_id = ['expense', 'income'].includes(t.type) ? num(body.category_id) : null;
  t.investment_id = L.SAVE_TYPES.includes(t.type) ? null : num(body.investment_id);
  t.savings_id = L.SAVE_TYPES.includes(t.type) || t.type === 'income' ? num(body.savings_id) : null;
  t.quantity = L.SAVE_TYPES.includes(t.type) && body.quantity !== '' && body.quantity !== null && body.quantity !== undefined ? Number(body.quantity) : null;
  if (L.SAVE_TYPES.includes(t.type) && !t.savings_id) return { error: 'savings_required' };
  t.income_target = t.type === 'income' ? (body.income_target || 'wallet') : null;
  t.fee = Number(body.fee || 0);
  t.fee_mode = t.fee ? (L.PERSON_TYPES.includes(t.type) ? (body.fee_mode || 'debt') : 'wallet') : null;
  t.funding_wallet_id = L.SEND_TYPES.includes(t.type) ? num(body.funding_wallet_id) : null;
  t.funding_fee = t.funding_wallet_id ? Number(body.funding_fee || 0) : 0;
  t.reference_no = nul(body.reference_no);
  t.notes = nul(body.notes);
  t.due_date = ['lend', 'borrow'].includes(t.type) ? nul(body.due_date) : null;
  t.recurring_id = num(body.recurring_id);
  t.code_id = num(body.code_id);
  t.merchant_id = ['expense', 'income'].includes(t.type) ? num(body.merchant_id) : null;
  t.no_bonus = body.no_bonus ? 1 : 0;
  t.card_months = t.type === 'expense' && Number(body.card_months) > 1 ? Math.min(60, Math.round(Number(body.card_months))) : null;
  t.is_cashback = t.type === 'income' && body.is_cashback ? 1 : 0;
  t.warranty_until = t.type === 'expense' && /^\d{4}-\d{2}-\d{2}/.test(String(body.warranty_until || '')) ? String(body.warranty_until).slice(0, 10) : null;
  t.warranty_item = t.warranty_until ? String(body.warranty_item || '').trim().slice(0, 120) || null : null;
  t.payment_method_id = L.SEND_TYPES.includes(t.type) ? num(body.payment_method_id) : null;

  const needsWallet = !(t.type === 'income' && t.income_target !== 'wallet');
  if (needsWallet && !t.wallet_id) return { error: 'wallet_required' };
  if (t.type === 'transfer' && (!t.to_wallet_id || t.to_wallet_id === t.wallet_id)) return { error: 'to_wallet_required' };
  if (L.PERSON_TYPES.includes(t.type) && !t.person_id) return { error: 'person_required' };
  if (['invest_in', 'invest_out'].includes(t.type) && !t.investment_id) return { error: 'investment_required' };
  if (t.type === 'income' && t.income_target === 'capital' && !t.investment_id) return { error: 'investment_required' };
  if (t.type === 'income' && t.income_target === 'receivable' && !t.person_id) return { error: 'person_required' };
  if (t.type === 'income' && t.income_target === 'savings' && !t.savings_id) return { error: 'savings_required' };
  if (t.funding_wallet_id === t.wallet_id) t.funding_wallet_id = null;

  // currency follows the main wallet (or investment for capital income)
  let currency = settings.base_currency || 'EGP';
  if (t.wallet_id) {
    const w = await one('SELECT currency FROM wallets WHERE id=?', [t.wallet_id]);
    if (!w) return { error: 'wallet_required' };
    currency = w.currency;
  } else if (t.investment_id) {
    const i = await one('SELECT currency FROM investments WHERE id=?', [t.investment_id]);
    if (i) currency = i.currency;
  }
  t.currency = currency;
  t.rate = body.rate ? Number(body.rate) : L.rateOf(settings, currency);

  const splits = Array.isArray(body.splits) ? body.splits.filter((s) => Number(s.amount) > 0) : [];
  t.is_split = splits.length && ['expense', 'income', 'lend', 'borrow', 'repay_in', 'repay_out'].includes(t.type) ? 1 : 0;
  if (t.is_split) {
    const sum = splits.reduce((a, s) => a + Number(s.amount), 0);
    if (Math.abs(sum - t.amount) > 0.009) return { error: 'split_sum_mismatch', sum };
  }
  const tagIds = Array.isArray(body.tag_ids) ? body.tag_ids.map(Number).filter(Boolean) : [];
  return { t, splits: t.is_split ? splits : [], tagIds };
}

const TX_FIELDS = ['type', 'date', 'amount', 'currency', 'rate', 'wallet_id', 'to_wallet_id', 'to_amount', 'funding_wallet_id', 'funding_fee', 'person_id', 'category_id', 'investment_id', 'income_target', 'fee', 'fee_mode', 'reference_no', 'notes', 'due_date', 'recurring_id', 'code_id', 'is_split', 'payment_method_id', 'time', 'savings_id', 'quantity', 'merchant_id', 'no_bonus', 'card_months', 'is_cashback', 'warranty_until', 'warranty_item'];

async function saveTx(cq, id, v) {
  const { t, splits, tagIds } = v;
  if (id) {
    await cq(`UPDATE transactions SET ${TX_FIELDS.map((f) => `${f}=?`).join(',')} WHERE id=?`, [...TX_FIELDS.map((f) => t[f]), id]);
  } else {
    const res = await cq(`INSERT INTO transactions (${TX_FIELDS.join(',')}) VALUES (${TX_FIELDS.map(() => '?').join(',')})`, TX_FIELDS.map((f) => t[f]));
    id = res.insertId;
  }
  await cq('DELETE FROM transaction_splits WHERE transaction_id=?', [id]);
  for (const s of splits) await cq('INSERT INTO transaction_splits (transaction_id,label,category_id,wallet_id,amount) VALUES (?,?,?,?,?)', [id, nul(s.label), num(s.category_id), num(s.wallet_id), Number(s.amount)]);
  await cq('DELETE FROM transaction_tags WHERE transaction_id=?', [id]);
  for (const tg of [...new Set(tagIds)]) await cq('INSERT INTO transaction_tags (transaction_id,tag_id) VALUES (?,?)', [id, tg]);
  return id;
}

async function fullTx(id) {
  const t = await one('SELECT * FROM transactions WHERE id=?', [id]);
  if (!t) return null;
  t.splits = await q('SELECT * FROM transaction_splits WHERE transaction_id=?', [id]);
  t.tag_ids = (await q('SELECT tag_id FROM transaction_tags WHERE transaction_id=?', [id])).map((x) => x.tag_id);
  return t;
}

async function attachUploads(cq, txId, list) {
  for (const a of Array.isArray(list) ? list : []) {
    if (!a || !a.data) continue;
    const b64 = String(a.data).replace(/^data:[^;]+;base64,/, '');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 12 * 1024 * 1024) continue;
    await cq('INSERT INTO attachments (transaction_id,name,mime,size,data) VALUES (?,?,?,?,?)', [txId, a.name || 'file', a.mime || 'application/octet-stream', buf.length, buf]);
  }
}

r.post('/transactions', wrap(async (req, res) => {
  // offline queue: the same transaction can arrive twice if the first answer was lost
  const cuid = req.body?.client_uid ? String(req.body.client_uid).slice(0, 40) : null;
  if (cuid) { const ex = await one('SELECT id FROM transactions WHERE client_uid=?', [cuid]); if (ex) return res.json(await fullTx(ex.id)); }
  const settings = await L.getSettings();
  const v = await validateTx(req.body || {}, settings);
  if (v.error) return bad(res, v.error, v);
  const id = await dbtx(async (cq) => {
    const newId = await saveTx(cq, null, v);
    if (cuid) await cq('UPDATE transactions SET client_uid=? WHERE id=?', [cuid, newId]);
    await attachUploads(cq, newId, req.body.uploads);
    if (v.t.recurring_id && req.body.advance_recurring !== false) {
      const rec = (await cq('SELECT * FROM recurring WHERE id=?', [v.t.recurring_id]))[0];
      if (rec) await cq('UPDATE recurring SET next_due=? WHERE id=?', [L.addPeriod(rec.next_due, rec.frequency, rec.every_n), rec.id]);
    }
    return newId;
  });
  const row = await fullTx(id);
  await audit('transactions', id, 'create', null, row, `${row.type} ${row.amount}`);
  await syncPayouts([row]);
  res.json(row);
}));

r.put('/transactions/:id', wrap(async (req, res) => {
  const before = await fullTx(req.params.id);
  if (!before) return res.status(404).json({ error: 'not_found' });
  const settings = await L.getSettings();
  const body = { ...req.body };
  if (!body.rate && body.currency === before.currency) body.rate = before.rate;
  const v = await validateTx(body, settings);
  if (v.error) return bad(res, v.error, v);
  if (!req.body.rate && v.t.currency === before.currency) v.t.rate = before.rate;
  await dbtx(async (cq) => {
    await saveTx(cq, Number(req.params.id), v);
    await attachUploads(cq, Number(req.params.id), req.body.uploads);
  });
  const row = await fullTx(req.params.id);
  await audit('transactions', row.id, 'update', before, row, `${row.type} ${row.amount}`);
  await syncPayouts([before, row]);
  res.json(row);
}));

async function deleteTx(id) {
  const before = await fullTx(id);
  if (!before || before.deleted_at) return false;
  await q('UPDATE transactions SET deleted_at=NOW() WHERE id=?', [id]);
  // a code whose payment is deleted goes back to pending
  if (before.code_id) {
    const code = await one('SELECT * FROM codes WHERE id=?', [before.code_id]);
    if (code && code.transaction_id === before.id) {
      await q("UPDATE codes SET status='pending', paid_at=NULL, transaction_id=NULL WHERE id=?", [code.id]);
      if (code.commission_tx_id) await q('UPDATE transactions SET deleted_at=NOW() WHERE id=?', [code.commission_tx_id]);
      await q('UPDATE codes SET commission_tx_id=NULL WHERE id=?', [code.id]);
    }
  }
  await audit('transactions', before.id, 'delete', before, null, `${before.type} ${before.amount}`);
  return true;
}
r.delete('/transactions/:id', wrap(async (req, res) => {
  const gone = await fullTx(req.params.id);
  if (!(await deleteTx(req.params.id))) return res.status(404).json({ error: 'not_found' });
  await syncPayouts([gone]);
  res.json({ ok: true });
}));

// ---------- bulk actions on several selected transactions ----------
const BULK_FIELDS = ['wallet_id', 'category_id', 'date', 'payment_method_id', 'person_id', 'merchant_id'];
r.post('/transactions/bulk', wrap(async (req, res) => {
  const ids = [...new Set((req.body?.ids || []).map(Number).filter(Boolean))].slice(0, 1000);
  const action = req.body?.action;
  if (!ids.length) return bad(res, 'nothing_selected');
  if (action === 'delete') {
    let n = 0;
    for (const id of ids) if (await deleteTx(id)) n++;
    await syncPayouts(await q('SELECT * FROM transactions WHERE id IN (?)', [ids]));
    return res.json({ ok: true, done: n, ids });
  }
  if (action !== 'update') return bad(res, 'invalid_action');
  const patch = req.body.patch || {};
  const settings = await L.getSettings();
  let done = 0; const failed = [];
  for (const id of ids) {
    const before = await fullTx(id);
    if (!before || before.deleted_at) continue;
    const body = { ...before, splits: before.splits, tag_ids: before.tag_ids };
    for (const k of BULK_FIELDS) {
      if (!(k in patch) || patch[k] === undefined) continue;
      if (k === 'category_id' && !['income', 'expense'].includes(before.type)) continue;
      if (k === 'person_id' && !L.PERSON_TYPES.includes(before.type)) continue;
      if (k === 'wallet_id' && before.type === 'income' && before.income_target && before.income_target !== 'wallet') continue;
      body[k] = patch[k];
    }
    if (Array.isArray(patch.add_tag_ids)) body.tag_ids = [...new Set([...(before.tag_ids || []), ...patch.add_tag_ids.map(Number)])];
    if (Array.isArray(patch.remove_tag_ids)) body.tag_ids = (body.tag_ids || []).filter((x) => !patch.remove_tag_ids.map(Number).includes(x));
    if (body.time) body.time = String(body.time).slice(0, 5);
    const v = await validateTx(body, settings);
    if (v.error) { failed.push({ id, error: v.error }); continue; }
    v.t.rate = before.rate;
    await dbtx((cq) => saveTx(cq, id, v));
    await audit('transactions', id, 'update', before, await fullTx(id), 'bulk');
    done++;
  }
  await syncPayouts(await q('SELECT * FROM transactions WHERE id IN (?)', [ids]));
  res.json({ ok: true, done, failed });
}));

// ---------- attachments ----------
r.post('/attachments', wrap(async (req, res) => {
  const { transaction_id } = req.body || {};
  if (!transaction_id) return bad(res, 'transaction_required');
  await dbtx((cq) => attachUploads(cq, Number(transaction_id), [req.body]));
  res.json({ ok: true });
}));
r.get('/attachments/:id', wrap(async (req, res) => {
  const a = await one('SELECT * FROM attachments WHERE id=?', [req.params.id]);
  if (!a) return res.status(404).end();
  res.setHeader('Content-Type', a.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(a.name || 'file')}"`);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.end(a.data);
}));
r.delete('/attachments/:id', wrap(async (req, res) => {
  const a = await one('SELECT id, transaction_id, name FROM attachments WHERE id=?', [req.params.id]);
  await q('DELETE FROM attachments WHERE id=?', [req.params.id]);
  if (a) await audit('attachments', a.id, 'delete', a, null, a.name);
  res.json({ ok: true });
}));

// ---------- recurring ----------
r.post('/recurring/:id/skip', wrap(async (req, res) => {
  const rec = await one('SELECT * FROM recurring WHERE id=?', [req.params.id]);
  if (!rec) return res.status(404).json({ error: 'not_found' });
  const next = L.addPeriod(rec.next_due, rec.frequency, rec.every_n);
  await q('UPDATE recurring SET next_due=? WHERE id=?', [next, rec.id]);
  await audit('recurring', rec.id, 'skip', { next_due: rec.next_due }, { next_due: next }, rec.name);
  res.json({ ok: true, next_due: next });
}));

// ---------- codes ----------
r.get('/codes', wrap(async (req, res) => {
  const rows = await q('SELECT * FROM codes WHERE deleted_at IS NULL ORDER BY status=\'pending\' DESC, created_at DESC, id DESC');
  res.json(rows);
}));
r.post('/codes', wrap(async (req, res) => {
  const settings = await L.getSettings();
  const list = Array.isArray(req.body.codes) ? req.body.codes : [req.body];
  const created = [];
  for (const c of list) {
    const code = String(c.code || '').trim();
    if (!code) continue;
    const amount = num(c.amount) ?? Number(settings.codes?.default_amount || 0);
    if (!(amount > 0)) return bad(res, 'amount_required');
    const result = await q('INSERT INTO codes (code, amount, commission_pct, notes, marketer_id, expires_at) VALUES (?,?,?,?,?,?)', [code, amount, num(c.commission_pct), nul(c.notes), num(c.marketer_id ?? req.body.marketer_id), nul(c.expires_at ?? req.body.expires_at)]);
    created.push(result.insertId);
    await audit('codes', result.insertId, 'create', null, { code, amount }, code);
  }
  res.json({ ok: true, created });
}));
r.put('/codes/:id', wrap(async (req, res) => {
  const before = await one('SELECT * FROM codes WHERE id=?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'not_found' });
  const { code, amount, commission_pct, notes, status, marketer_id, expires_at } = req.body || {};
  const allowedStatus = ['pending', 'cancelled'];
  const nextStatus = ['paid', 'expired'].includes(before.status) ? before.status : (allowedStatus.includes(status) ? status : before.status);
  await q('UPDATE codes SET code=?, amount=?, commission_pct=?, notes=?, status=?, marketer_id=?, expires_at=? WHERE id=?', [
    code ?? before.code, num(amount) ?? before.amount, commission_pct === undefined ? before.commission_pct : num(commission_pct), notes === undefined ? before.notes : nul(notes),
    nextStatus, marketer_id === undefined ? before.marketer_id : num(marketer_id), expires_at === undefined ? before.expires_at : nul(expires_at), before.id,
  ]);
  const row = await one('SELECT * FROM codes WHERE id=?', [before.id]);
  await audit('codes', row.id, 'update', before, row, row.code);
  res.json(row);
}));
r.delete('/codes/:id', wrap(async (req, res) => {
  const before = await one('SELECT * FROM codes WHERE id=?', [req.params.id]);
  if (!before) return res.status(404).json({ error: 'not_found' });
  await q('UPDATE codes SET deleted_at=NOW() WHERE id=?', [before.id]);
  // a deleted code takes its payment and commission with it (they go to the trash too)
  const txIds = [before.transaction_id, before.commission_tx_id].filter(Boolean);
  if (txIds.length) await q('UPDATE transactions SET deleted_at=NOW() WHERE id IN (?) AND deleted_at IS NULL', [txIds]);
  await audit('codes', before.id, 'delete', before, null, before.code);
  res.json({ ok: true });
}));
r.post('/codes/:id/expire', wrap(async (req, res) => {
  const code = await one('SELECT * FROM codes WHERE id=? AND deleted_at IS NULL', [req.params.id]);
  if (!code) return res.status(404).json({ error: 'not_found' });
  if (code.status !== 'pending') return bad(res, 'only_pending_can_expire');
  const date = (req.body && req.body.date) || L.today();
  await q("UPDATE codes SET status='expired', expired_at=? WHERE id=?", [date, code.id]);
  await audit('codes', code.id, 'expire', code, { expired_at: date }, code.code);
  res.json({ ok: true });
}));
r.post('/codes/:id/unexpire', wrap(async (req, res) => {
  const code = await one('SELECT * FROM codes WHERE id=?', [req.params.id]);
  if (!code) return res.status(404).json({ error: 'not_found' });
  const rep = await one('SELECT id FROM codes WHERE replaces_id=? AND deleted_at IS NULL', [code.id]);
  if (rep) return bad(res, 'has_replacement');
  await q("UPDATE codes SET status='pending', expired_at=NULL WHERE id=? AND status='expired'", [code.id]);
  await audit('codes', code.id, 'unexpire', code, null, code.code);
  res.json({ ok: true });
}));
r.post('/codes/:id/replace', wrap(async (req, res) => {
  const orig = await one('SELECT * FROM codes WHERE id=? AND deleted_at IS NULL', [req.params.id]);
  if (!orig) return res.status(404).json({ error: 'not_found' });
  if (orig.status !== 'expired') return bad(res, 'only_expired_can_be_replaced');
  const existing = await one('SELECT id FROM codes WHERE replaces_id=? AND deleted_at IS NULL', [orig.id]);
  if (existing) return bad(res, 'has_replacement');
  const b = req.body || {};
  const codeNo = String(b.code || '').trim();
  if (!codeNo) return bad(res, 'code_required');
  const result = await q('INSERT INTO codes (code, amount, commission_pct, notes, marketer_id, expires_at, replaces_id) VALUES (?,?,?,?,?,?,?)', [
    codeNo, num(b.amount) ?? orig.amount, orig.commission_pct, nul(b.notes), orig.marketer_id, nul(b.expires_at), orig.id,
  ]);
  await audit('codes', result.insertId, 'create', null, { code: codeNo, replaces: orig.code }, codeNo);
  res.json({ ok: true, id: result.insertId });
}));
r.post('/codes/:id/pay', wrap(async (req, res) => {
  const code = await one('SELECT * FROM codes WHERE id=? AND deleted_at IS NULL', [req.params.id]);
  if (!code) return res.status(404).json({ error: 'not_found' });
  if (code.status === 'paid') return bad(res, 'already_paid');
  const settings = await L.getSettings();
  const cs = settings.codes || {};
  if (!cs.company_person_id) return bad(res, 'codes_company_missing');
  const b = req.body || {};
  const pct = b.commission_pct !== undefined && b.commission_pct !== '' ? Number(b.commission_pct) : (code.commission_pct !== null ? Number(code.commission_pct) : Number(cs.commission_pct ?? 10));
  const payBody = {
    type: 'lend', date: b.date, amount: code.amount, wallet_id: b.wallet_id, person_id: cs.company_person_id,
    funding_wallet_id: b.funding_wallet_id, funding_fee: b.funding_fee, fee: b.fee, fee_mode: b.fee_mode || 'debt',
    reference_no: code.code, notes: b.notes || null, code_id: code.id, tag_ids: b.tag_ids, investment_id: null,
  };
  const v = await validateTx(payBody, settings);
  if (v.error) return bad(res, v.error);
  const marketer = code.marketer_id ? await one('SELECT name FROM marketers WHERE id=?', [code.marketer_id]) : null;
  const orig = code.replaces_id ? await one('SELECT code FROM codes WHERE id=?', [code.replaces_id]) : null;
  const extra = [marketer ? (settings.language === 'en' ? `Marketer: ${marketer.name}` : `الماركتير: ${marketer.name}`) : null, orig ? (settings.language === 'en' ? `Replaces ${orig.code}` : `بديل لـ ${orig.code}`) : null].filter(Boolean).join(' · ');
  if (extra) v.t.notes = [v.t.notes, extra].filter(Boolean).join(' · ');
  const commission = Math.round(Number(code.amount) * pct) / 100;
  const result = await dbtx(async (cq) => {
    const payId = await saveTx(cq, null, v);
    await attachUploads(cq, payId, b.uploads);
    let comId = null;
    if (commission > 0) {
      const cv = await validateTx({
        type: 'income', date: v.t.date, amount: commission, income_target: 'receivable', person_id: cs.company_person_id,
        investment_id: cs.investment_id, category_id: cs.income_category_id, reference_no: code.code, code_id: code.id,
        notes: `${pct}%`, rate: v.t.rate,
      }, settings);
      if (cv.error) throw Object.assign(new Error(cv.error), { status: 400 });
      cv.t.currency = v.t.currency;
      comId = await saveTx(cq, null, cv);
    }
    await cq("UPDATE codes SET status='paid', paid_at=?, transaction_id=?, commission_tx_id=?, commission_pct=? WHERE id=?", [v.t.date, payId, comId, pct, code.id]);
    return { payId, comId };
  });
  await audit('codes', code.id, 'pay', code, { ...result, commission }, code.code);
  res.json({ ok: true, ...result, commission });
}));
r.post('/codes/:id/unpay', wrap(async (req, res) => {
  const code = await one('SELECT * FROM codes WHERE id=?', [req.params.id]);
  if (!code) return res.status(404).json({ error: 'not_found' });
  await q('UPDATE transactions SET deleted_at=NOW() WHERE id IN (?)', [[code.transaction_id || 0, code.commission_tx_id || 0]]);
  await q("UPDATE codes SET status='pending', paid_at=NULL, transaction_id=NULL, commission_tx_id=NULL WHERE id=?", [code.id]);
  await audit('codes', code.id, 'unpay', code, null, code.code);
  res.json({ ok: true });
}));

// ---------- duplicates ----------
r.get('/duplicates', wrap(async (req, res) => res.json(await findDuplicates(await L.loadAll()))));
r.post('/duplicates/review', wrap(async (req, res) => {
  const { key, decision } = req.body || {};
  if (!key) return bad(res, 'key_required');
  await q('INSERT INTO duplicate_reviews (pair_key, decision) VALUES (?,?) ON DUPLICATE KEY UPDATE decision=VALUES(decision)', [key, decision || 'not_duplicate']);
  res.json({ ok: true });
}));

r.get('/people/:id/balance-before', wrap(async (req, res) => {
  const ctx = await L.loadAll();
  const { date = L.today(), time = null, exclude = null } = req.query;
  res.json({ balance: L.personBalanceBefore(ctx, Number(req.params.id), date, time ? String(time).slice(0, 5) : null, exclude ? Number(exclude) : null) });
}));

// ---------- dashboard & reports ----------
r.get('/dashboard', wrap(async (req, res) => {
  const ctx = await L.loadAll();
  const today = L.today();
  const month = today.slice(0, 7);
  const cfg = ctx.settings.dashboard || {};
  const nw = L.netWorth(ctx, { config: { ...cfg, wallets: cfg.wallets === 'all' ? null : cfg.wallets } });
  const rep = reports.build(ctx, { from: month + '-01', to: today, group: 'day' });
  const sixAgo = new Date(today + 'T00:00:00Z'); sixAgo.setUTCMonth(sixAgo.getUTCMonth() - 5); sixAgo.setUTCDate(1);
  const trend = reports.build(ctx, { from: sixAgo.toISOString().slice(0, 10), to: today, group: 'month' });
  const recurring = await q('SELECT * FROM recurring WHERE deleted_at IS NULL AND active=1 AND DATE_SUB(next_due, INTERVAL remind_days_before DAY) <= ? ORDER BY next_due', [today]);
  const goals = await q('SELECT * FROM goals WHERE deleted_at IS NULL ORDER BY deadline IS NULL, deadline');
  const wb = L.walletBalances(ctx);
  const ssv = L.savingsStats(ctx);
  for (const g of goals) { if (g.savings_id && ssv[g.savings_id]) g.saved = ssv[g.savings_id].value; else if (g.wallet_id) g.saved = wb[g.wallet_id] ?? g.saved; }
  const upcomingDebts = ctx.txs.filter((t) => t.due_date && ['lend', 'borrow'].includes(t.type) && t.due_date <= L.addPeriod(today, 'daily', 14)).slice(0, 10);
  res.json({
    networth: nw,
    month: rep.totals,
    month_series: rep.series,
    expense_by_category: rep.expense_by_category.slice(0, 8),
    trend: trend.series,
    networth_trend: trend.networth.map((x) => ({ period: x.period, net_worth: x.net_worth })),
    budgets: rep.budgets,
    recent: ctx.txs.slice(0, 8),
    recurring,
    goals,
    upcoming_debts: upcomingDebts,
    investments: rep.investments.filter((i) => i.status !== 'closed').slice(0, 6),
    unusual: (() => { try { const n = ctx.settings.notifications || {}; return insights.unusual(ctx, { pct: Number(n.unusual_pct) || 50 }).slice(0, 5); } catch (e) { return []; } })(),
    forecast: await (async () => { try { const f = insights.forecast(ctx, await q('SELECT * FROM recurring WHERE deleted_at IS NULL AND active=1'), { days: 30 }); delete f.series; f.events = f.events.slice(0, 6); return f; } catch (e) { return null; } })(),
  });
}));

r.get('/forecast', wrap(async (req, res) => {
  const ctx = await L.loadAll();
  const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
  res.json(insights.forecast(ctx, await q('SELECT * FROM recurring WHERE deleted_at IS NULL AND active=1'), { days }));
}));
r.get('/zakat', wrap(async (req, res) => res.json(insights.zakat(await L.loadAll()))));
r.get('/insights/unusual', wrap(async (req, res) => { const ctx = await L.loadAll(); res.json(insights.unusual(ctx, { pct: Number(req.query.pct) || Number(ctx.settings.notifications?.unusual_pct) || 50 })); }));

r.get('/reports', wrap(async (req, res) => res.json(reports.build(await L.loadAll(), req.query))));

// ---------- notifications ----------
r.get('/notifications', wrap(async (req, res) => {
  await notify.runChecks().catch((e) => console.error(e));
  res.json(await q('SELECT * FROM notifications ORDER BY id DESC LIMIT 200'));
}));
r.post('/notifications/check', wrap(async (req, res) => res.json({ created: await notify.runChecks({ force: true }) })));
r.post('/notifications/read-all', wrap(async (req, res) => { await q('UPDATE notifications SET read_at=NOW() WHERE read_at IS NULL'); res.json({ ok: true }); }));
r.post('/notifications/:id/read', wrap(async (req, res) => { await q('UPDATE notifications SET read_at=NOW() WHERE id=?', [req.params.id]); res.json({ ok: true }); }));
r.delete('/notifications', wrap(async (req, res) => { await q('DELETE FROM notifications WHERE read_at IS NOT NULL'); res.json({ ok: true }); }));
r.get('/push/key', wrap(async (req, res) => res.json({ key: (await notify.getVapid()).publicKey })));
r.post('/push/subscribe', wrap(async (req, res) => {
  const sub = req.body;
  if (!sub || !sub.endpoint) return bad(res, 'invalid_subscription');
  await q('DELETE FROM push_subscriptions WHERE endpoint=?', [sub.endpoint]);
  await q('INSERT INTO push_subscriptions (endpoint, data) VALUES (?,?)', [sub.endpoint, JSON.stringify(sub)]);
  res.json({ ok: true });
}));
r.post('/push/unsubscribe', wrap(async (req, res) => { await q('DELETE FROM push_subscriptions WHERE endpoint=?', [req.body?.endpoint || '']); res.json({ ok: true }); }));
r.post('/push/test', wrap(async (req, res) => {
  const s = await L.getSettings();
  await notify.sendPush(s.language === 'en' ? { title: "Wolny's Wallet", body: 'Notifications are working ✅', url: '/' } : { title: 'محفظة ولني', body: 'الإشعارات شغالة ✅', url: '/' });
  res.json({ ok: true });
}));

// ---------- prayer & fasting ----------
prayer.routes(r);

// ---------- trash ----------
const TRASH = { transactions: "CONCAT(type, ' ', amount)", wallets: 'name', people: 'name', categories: 'name', tags: 'name', investments: 'name', goals: 'name', recurring: 'name', codes: 'code', marketers: 'name', payment_methods: 'name', savings: 'name', merchants: 'name' };
r.get('/trash', wrap(async (req, res) => {
  const out = [];
  for (const [entity, label] of Object.entries(TRASH)) {
    const extra = entity === 'transactions' ? ', date, notes, type, amount, currency' : '';
    const rows = await q(`SELECT id, ${label} AS label, deleted_at ${extra} FROM ${entity} WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 500`);
    for (const row of rows) out.push({ entity, ...row });
  }
  out.sort((a, b) => (a.deleted_at < b.deleted_at ? 1 : -1));
  res.json(out);
}));
r.post('/trash/restore', wrap(async (req, res) => {
  const { entity, id, ids } = req.body || {};
  if (Array.isArray(ids)) { // several at once (undo of a bulk delete)
    if (entity !== 'transactions') return bad(res, 'invalid_entity');
    const list = ids.map(Number).filter(Boolean);
    if (list.length) { await q('UPDATE transactions SET deleted_at=NULL WHERE id IN (?)', [list]); await syncPayouts(await q('SELECT * FROM transactions WHERE id IN (?)', [list])); }
    await audit('transactions', null, 'restore', null, null, `${list.length} transactions`);
    return res.json({ ok: true });
  }
  if (!TRASH[entity]) return bad(res, 'invalid_entity');
  await q(`UPDATE ${entity} SET deleted_at=NULL WHERE id=?`, [id]);
  if (entity === 'codes') {
    const c = await one('SELECT transaction_id, commission_tx_id FROM codes WHERE id=?', [id]);
    const txIds = [c?.transaction_id, c?.commission_tx_id].filter(Boolean);
    if (txIds.length) await q('UPDATE transactions SET deleted_at=NULL WHERE id IN (?)', [txIds]);
  }
  if (entity === 'transactions') {
    // restoring a code payment brings its code back as paid
    const t = await one('SELECT id, code_id FROM transactions WHERE id=?', [id]);
    if (t?.code_id) await q('UPDATE codes SET deleted_at=NULL WHERE id=? AND (transaction_id=? OR commission_tx_id=?)', [t.code_id, t.id, t.id]);
  }
  await audit(entity, Number(id), 'restore', null, null);
  if (entity === 'transactions') await syncPayouts(await q('SELECT * FROM transactions WHERE id=?', [id]));
  if (entity === 'savings') await runPayouts().catch(() => {});
  res.json({ ok: true });
}));
async function purge(entity, id) {
  if (entity === 'transactions') {
    await q('DELETE FROM transaction_splits WHERE transaction_id=?', [id]);
    await q('DELETE FROM transaction_tags WHERE transaction_id=?', [id]);
    await q('DELETE FROM attachments WHERE transaction_id=?', [id]);
  }
  if (entity === 'tags') await q('DELETE FROM transaction_tags WHERE tag_id=?', [id]);
  if (entity === 'investments') { await q('DELETE FROM investment_valuations WHERE investment_id=?', [id]); await q('DELETE FROM investment_installments WHERE investment_id=?', [id]); }
  await q(`DELETE FROM ${entity} WHERE id=? AND deleted_at IS NOT NULL`, [id]);
}
r.delete('/trash/:entity/:id', wrap(async (req, res) => {
  if (!TRASH[req.params.entity]) return bad(res, 'invalid_entity');
  await purge(req.params.entity, Number(req.params.id));
  await audit(req.params.entity, Number(req.params.id), 'purge', null, null);
  res.json({ ok: true });
}));
r.delete('/trash', wrap(async (req, res) => {
  for (const entity of Object.keys(TRASH)) {
    const rows = await q(`SELECT id FROM ${entity} WHERE deleted_at IS NOT NULL`);
    for (const row of rows) await purge(entity, row.id);
  }
  await audit('trash', null, 'empty', null, null);
  res.json({ ok: true });
}));

// ---------- audit ----------
r.get('/audit', wrap(async (req, res) => {
  const where = []; const params = [];
  if (req.query.entity) { where.push('entity=?'); params.push(req.query.entity); }
  if (req.query.entity_id) { where.push('entity_id=?'); params.push(req.query.entity_id); }
  if (req.query.action) { where.push('action=?'); params.push(req.query.action); }
  if (req.query.from) { where.push('created_at>=?'); params.push(req.query.from); }
  if (req.query.to) { where.push('created_at<=?'); params.push(req.query.to + ' 23:59:59'); }
  const limit = Math.min(Number(req.query.limit || 200), 1000);
  res.json(await q(`SELECT * FROM audit_log ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${limit}`, params));
}));

// ---------- market prices ----------
const prices = require('./prices');
r.get('/prices', wrap(async (req, res) => res.json(prices.derived(await L.getSettings()))));
r.post('/prices/refresh', wrap(async (req, res) => { await prices.refresh(); res.json(prices.derived(await L.getSettings())); }));
r.put('/prices', wrap(async (req, res) => { await prices.update(req.body || {}); await audit('settings', null, 'update', null, req.body, 'prices'); res.json(prices.derived(await L.getSettings())); }));

// ---------- Google Drive backup ----------
const gdrive = require('./gdrive');
r.get('/gdrive', wrap(async (req, res) => res.json({ ...gdrive.publicStatus(await gdrive.getCfg()), redirect_uri: gdrive.redirectUri(req) })));
r.put('/gdrive', wrap(async (req, res) => {
  const cfg = await gdrive.getCfg();
  const b = req.body || {};
  if (typeof b.client_id === 'string' && b.client_id.trim() !== (cfg.client_id || '')) { cfg.client_id = b.client_id.trim(); cfg.refresh_token = null; cfg.email = null; }
  if (typeof b.client_secret === 'string' && b.client_secret.trim()) cfg.client_secret = b.client_secret.trim();
  if (b.enabled !== undefined) cfg.enabled = !!b.enabled;
  if (b.hour !== undefined) cfg.hour = Math.min(23, Math.max(0, Number(b.hour) || 0));
  if (b.keep !== undefined) cfg.keep = Math.min(365, Math.max(1, Number(b.keep) || 30));
  if (b.report_enabled !== undefined) cfg.report_enabled = !!b.report_enabled;
  if (b.report_hour !== undefined) cfg.report_hour = Math.min(23, Math.max(0, Number(b.report_hour) || 0));
  if (b.report_keep !== undefined) cfg.report_keep = Math.min(365, Math.max(1, Number(b.report_keep) || 30));
  await gdrive.saveCfg(cfg);
  await audit('settings', null, 'update', null, null, 'google drive backup');
  res.json({ ...gdrive.publicStatus(cfg), redirect_uri: gdrive.redirectUri(req) });
}));
r.get('/gdrive/connect', wrap(async (req, res) => res.redirect(await gdrive.authUrl(req))));
r.get('/gdrive/callback', wrap(async (req, res) => {
  if (req.query.error) return res.redirect('/settings/backup?gdrive=' + encodeURIComponent(String(req.query.error)));
  try { await gdrive.handleCallback(String(req.query.code || ''), String(req.query.state || '')); res.redirect('/settings/backup?gdrive=ok'); } catch (e) { res.redirect('/settings/backup?gdrive=' + encodeURIComponent(e.message)); }
}));
r.post('/gdrive/run', wrap(async (req, res) => res.json(await gdrive.runBackup(buildBackup))));
r.post('/gdrive/report', wrap(async (req, res) => res.json(await gdrive.runReport())));
// the same daily report, downloaded straight away
r.get('/report/daily.pdf', wrap(async (req, res) => {
  const pdf = await require('./report').buildReportPdf(await L.loadAll());
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="wolnys-wallet-report-${L.today()}.pdf"`);
  res.send(pdf);
}));
r.post('/gdrive/disconnect', wrap(async (req, res) => {
  const cfg = await gdrive.getCfg();
  Object.assign(cfg, { refresh_token: null, email: null, enabled: false, folder_id: null });
  await gdrive.saveCfg(cfg);
  res.json(gdrive.publicStatus(cfg));
}));

// ---------- backup ----------
const BACKUP_TABLES = ['settings', 'wallets', 'categories', 'tags', 'people', 'investments', 'investment_valuations', 'investment_installments', 'transactions', 'transaction_splits', 'transaction_tags', 'recurring', 'codes', 'marketers', 'merchants', 'payment_methods', 'savings', 'goals', 'installment_plans', 'duplicate_reviews', 'prayer_log', 'fasting_log'];
const SECRET_KEYS = ['jwt_secret', 'vapid', 'gdrive', 'applock'];
async function buildBackup({ attachments = false } = {}) {
  const data = { app: 'wolnys-wallet', version: 1, created_at: new Date().toISOString(), tables: {} };
  for (const t of BACKUP_TABLES) {
    let rows = await q(`SELECT * FROM ${t}`);
    if (t === 'settings') rows = rows.filter((x) => !SECRET_KEYS.includes(x.k));
    data.tables[t] = rows;
  }
  if (attachments) {
    const atts = await q('SELECT * FROM attachments');
    data.tables.attachments = atts.map((a) => ({ ...a, data: a.data ? Buffer.from(a.data).toString('base64') : null }));
  }
  await q("INSERT INTO settings (k,v) VALUES ('last_backup',?) ON DUPLICATE KEY UPDATE v=VALUES(v)", [JSON.stringify(new Date().toISOString())]);
  return data;
}
r.buildBackup = buildBackup;

// ---------- automatic returns for savings vaults (certificates, money funds like Thndr) ----------
const P = require('./payouts');
// Recalculate every automatic return from the deposits themselves and make the stored return
// transactions match: missing ones are added, changed ones updated, stale ones removed.
// So any deposit added, edited or deleted (even back-dated) fixes its returns on the next run.
async function runPayouts(onlyId) {
  const vaults = await q("SELECT * FROM savings WHERE deleted_at IS NULL AND archived=0 AND payout_auto=1 AND payout IS NOT NULL AND rate_pct > 0" + (onlyId ? ' AND id=' + Number(onlyId) : ''));
  if (!vaults.length) return 0;
  const today = L.today();
  const settings = await L.getSettings();
  const en = settings.language === 'en';
  const cats = await q("SELECT id, name, kind FROM categories WHERE deleted_at IS NULL AND kind <> 'expense'");
  const cat = cats.find((c) => /عائد|interest|return/i.test(c.name));
  const ctx = await L.loadAll();
  let made = 0;
  for (const sv of vaults) {
    const tv = P.toVault(sv);
    const groups = P.groupEvents(sv, P.schedule(sv, P.flowsOf(sv, ctx.txs), today));
    const existing = await q("SELECT id, client_uid, date, amount, income_target, wallet_id FROM transactions WHERE deleted_at IS NULL AND savings_id=? AND client_uid LIKE ?", [sv.id, `pay-${sv.id}-%`]);
    const byUid = new Map(existing.map((x) => [x.client_uid, x]));
    const keep = new Set();
    for (const g of groups) {
      keep.add(g.uid);
      const label = sv.payout === 'daily'
        ? (en ? ` (${g.count} days, ${g.from} → ${g.date})` : ` (${g.count} يوم من ${g.from} لحد ${g.date})`)
        : '';
      const body = { type: 'income', date: g.date, time: '09:00', amount: g.amount, income_target: tv ? 'savings' : 'wallet', savings_id: sv.id, wallet_id: tv ? null : sv.payout_wallet_id, category_id: cat?.id || null, notes: (en ? 'Return · ' : 'عائد · ') + sv.name + label };
      const cur = byUid.get(g.uid);
      if (cur && String(cur.date).slice(0, 10) === g.date && Math.abs(Number(cur.amount) - g.amount) < 0.005 && cur.income_target === body.income_target && (tv || Number(cur.wallet_id) === Number(sv.payout_wallet_id))) continue;
      const v = await validateTx(body, settings);
      if (v.error) { console.error('payout', sv.id, v.error); continue; }
      await dbtx(async (cq) => {
        const id = await saveTx(cq, cur ? cur.id : null, v);
        await cq('UPDATE transactions SET client_uid=? WHERE id=?', [g.uid, cur ? cur.id : id]);
      });
      made++;
    }
    const stale = existing.filter((x) => !keep.has(x.client_uid)).map((x) => x.id);
    if (stale.length) { await q('UPDATE transactions SET deleted_at=NOW(), client_uid=NULL WHERE id IN (?)', [stale]); made += stale.length; }
    const lastDone = groups.length ? groups[groups.length - 1].date : null;
    if (lastDone !== (sv.last_payout ? String(sv.last_payout).slice(0, 10) : null)) await q('UPDATE savings SET last_payout=? WHERE id=?', [lastDone, sv.id]);
  }
  if (made) await audit('savings', null, 'payout', null, null, `${made} returns`);
  return made;
}
r.runPayouts = runPayouts;

// Wipe a vault's automatic returns so they are recalculated from the start.
async function resetPayouts(svId) {
  await q("UPDATE transactions SET deleted_at=NOW(), client_uid=NULL WHERE deleted_at IS NULL AND savings_id=? AND client_uid LIKE ?", [svId, `pay-${Number(svId)}-%`]);
  await q('UPDATE savings SET last_payout=NULL WHERE id=?', [svId]);
}
r.resetPayouts = resetPayouts;
// A deposit/withdrawal dated in the past changes every return after it: recalculate, then catch up now.
async function syncPayouts(rows) {
  try { await installments.closeFinished(); } catch (e) { console.error('installments', e.message); }
  try { await closeFinishedPlans((rows || []).filter((t) => t && t.investment_id).map((t) => t.investment_id)); } catch (e) { console.error('plans', e.message); }
  try {
    if (!(rows || []).some((t) => t && t.savings_id && !String(t.client_uid || '').startsWith('pay-'))) return;
    await runPayouts();
  } catch (e) { console.error('syncPayouts', e.message); }
}
// Next automatic payout of a vault (all its deposits together).
r.get('/savings/:id/next', wrap(async (req, res) => {
  const sv = await one('SELECT * FROM savings WHERE id=? AND deleted_at IS NULL', [req.params.id]);
  if (!sv || !sv.payout || !(Number(sv.rate_pct) > 0)) return res.json({ next: null });
  const ctx = await L.loadAll();
  const today = L.today();
  const end = new Date(Date.parse(today) + 400 * 86400000).toISOString().slice(0, 10);
  const ev = P.schedule(sv, P.flowsOf(sv, ctx.txs), end).find((e) => e.date > today);
  res.json({ next: ev ? { date: ev.date, amount: Math.round(ev.amount * 100) / 100 } : null });
}));
// What a deposit will earn, shown in the form before saving.
r.post('/savings/:id/preview', wrap(async (req, res) => {
  const sv = await one('SELECT * FROM savings WHERE id=? AND deleted_at IS NULL', [req.params.id]);
  if (!sv) return res.status(404).json({ error: 'not_found' });
  const b = req.body || {};
  const amount = Number(b.amount) * Number(b.rate || 1);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : L.today();
  if (!(amount > 0) || !sv.payout || !(Number(sv.rate_pct) > 0)) return res.json({ ok: false, auto: !!sv.payout_auto });
  res.json({ ok: true, auto: !!sv.payout_auto, payout: sv.payout, rate_pct: Number(sv.rate_pct), date, ...P.preview(sv, { amount, date }, L.today()) });
}));
// bank statement matching: tick a transaction once you've seen it on the bank's statement
r.post('/transactions/reconcile', wrap(async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Boolean);
  if (!ids.length) return res.json({ ok: true });
  await q('UPDATE transactions SET reconciled=? WHERE id IN (?)', [req.body.value === false ? 0 : 1, ids]);
  res.json({ ok: true });
}));
// merchants that charge about the same amount every month and aren't in the recurring list yet
installments.routes(r, { wrap, q, one, dbtx, validateTx, saveTx, audit, bad, L });
r.get('/subscriptions/suggest', wrap(async (req, res) => {
  const ctx = await L.loadAll();
  const today = L.today();
  const since = new Date(Date.parse(today) - 120 * 86400000).toISOString().slice(0, 10);
  const recs = await q('SELECT name, amount FROM recurring WHERE deleted_at IS NULL');
  const dismissed = (ctx.settings.subs_dismissed || []).map(Number);
  const out = [];
  for (const m of ctx.merchants || []) {
    if (dismissed.includes(m.id)) continue;
    const ex = ctx.txs.filter((t) => t.merchant_id === m.id && t.type === 'expense' && t.date >= since && !t.card_months);
    const months = new Map();
    for (const t of ex) { const k = t.date.slice(0, 7); if (!months.has(k)) months.set(k, t); }
    if (months.size < 3) continue;
    const list = [...months.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    const amts = list.map((t) => Number(t.amount));
    const avg = amts.reduce((a, b) => a + b, 0) / amts.length;
    if (amts.some((a) => Math.abs(a - avg) > avg * 0.1)) continue;
    if (recs.some((r) => r.name.includes(m.name) || Math.abs(Number(r.amount) - avg) < 0.01 && r.name.includes(m.name))) continue;
    const last = list[list.length - 1];
    const day = Number(last.date.slice(8, 10));
    const [y, mo] = today.split('-').map(Number);
    let next = `${y}-${String(mo).padStart(2, '0')}-${String(Math.min(day, 28)).padStart(2, '0')}`;
    if (next <= today) { const d = new Date(Date.UTC(y, mo, Math.min(day, 28))); next = d.toISOString().slice(0, 10); }
    out.push({ merchant_id: m.id, name: m.name, amount: Math.round(avg * 100) / 100, months: months.size, wallet_id: last.wallet_id, category_id: last.category_id, next_due: next });
  }
  res.json(out);
}));
r.post('/savings/payouts/run', wrap(async (req, res) => res.json({ made: await runPayouts() })));
r.get('/backup', wrap(async (req, res) => {
  const data = await buildBackup({ attachments: req.query.attachments === '1' });
  res.setHeader('Content-Disposition', `attachment; filename="wolnys-wallet-backup-${L.today()}.json"`);
  res.json(data);
}));
r.post('/restore', express.json({ limit: '200mb' }), wrap(async (req, res) => {
  const data = req.body;
  if (!data || data.app !== 'wolnys-wallet' || !data.tables) return bad(res, 'invalid_backup');
  await dbtx(async (cq) => {
    const tables = [...BACKUP_TABLES, ...(data.tables.attachments ? ['attachments'] : [])];
    for (const t of tables) {
      if (!data.tables[t]) continue;
      if (t === 'settings') await cq("DELETE FROM settings WHERE k NOT IN ('jwt_secret','vapid','gdrive','applock','lock')");
      else await cq(`DELETE FROM ${t}`);
      for (const row of data.tables[t]) {
        if (t === 'settings' && ['jwt_secret', 'vapid', 'gdrive', 'applock', 'lock'].includes(row.k)) continue;
        const rowData = { ...row };
        if (t === 'attachments' && rowData.data) rowData.data = Buffer.from(rowData.data, 'base64');
        const keys = Object.keys(rowData);
        await cq(`INSERT INTO ${t} (${keys.map((k) => '`' + k + '`').join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => rowData[k]));
      }
    }
  });
  await audit('backup', null, 'restore', null, null, data.created_at);
  res.json({ ok: true });
}));

module.exports = r;
