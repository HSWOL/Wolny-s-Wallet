const webpush = require('web-push');
const { q, one } = require('./db');
const L = require('./ledger');
const { findDuplicates } = require('./duplicates');

let vapid = null;
async function getVapid() {
  if (vapid) return vapid;
  if (process.env.VAPID_PUBLIC && process.env.VAPID_PRIVATE) {
    vapid = { publicKey: process.env.VAPID_PUBLIC, privateKey: process.env.VAPID_PRIVATE };
  } else {
    const row = await one("SELECT v FROM settings WHERE k='vapid'");
    if (row) vapid = JSON.parse(row.v);
    else {
      vapid = webpush.generateVAPIDKeys();
      await q("INSERT INTO settings (k,v) VALUES ('vapid',?)", [JSON.stringify(vapid)]);
    }
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', vapid.publicKey, vapid.privateKey);
  return vapid;
}

async function sendPush(payload, opts = {}) {
  await getVapid();
  const subs = await q('SELECT * FROM push_subscriptions');
  for (const s of subs) {
    try {
      await webpush.sendNotification(JSON.parse(s.data), JSON.stringify(payload), opts);
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) await q('DELETE FROM push_subscriptions WHERE id=?', [s.id]);
    }
  }
}

const T = {
  ar: {
    rec_soon: (n, d) => [`استحقاق قريب: ${n}`, `ميعاد الاستحقاق ${d}. أكد الدفع لما تدفع.`],
    rec_today: (n) => [`النهارده ميعاد: ${n}`, 'اتدفع ولا لسه؟ افتح البند وأكد الدفع.'],
    rec_over: (n, d) => [`متأخر: ${n}`, `كان مستحق ${d} ولسه متأكدش الدفع.`],
    debt_in: (p, a, d) => [`تحصيل دين من ${p}`, `${a} مستحق ${d}.`],
    debt_in_over: (p, a, d) => [`دين متأخر عند ${p}`, `${a} كان مستحق ${d} ولسه متحصلش.`],
    debt_out: (p, a, d) => [`سداد دين لـ ${p}`, `${a} مستحق عليك ${d}.`],
    low: (w, b) => [`رصيد منخفض: ${w}`, `الرصيد الحالي ${b}.`],
    budget_warn: (c, p) => [`قربت تخلص ميزانية ${c}`, `صرفت ${p}% من ميزانية الشهر.`],
    budget_over: (c, p) => [`عديت ميزانية ${c}`, `صرفت ${p}% من ميزانية الشهر.`],
    dup: (c) => ['معاملات مشتبه في تكرارها', `فيه ${c} حالة محتاجة مراجعة.`],
    card_due: (w, a, d, m) => [`سداد ${w}`, `مستحق ${a} لحد ${d}${m ? ` (الحد الأدنى ${m})` : ''}.`],
    card_over: (w, a, l) => [`فات ميعاد سداد ${w}`, `لسه عليك ${a}${l ? `، والتأخير هيكلفك حوالي ${l}` : ''}.`],
    card_limit_warn: (w, p) => [`قربت توصل حد صرف ${w}`, `صرفت ${p}% من الحد الشهري.`],
    card_limit_over: (w, p) => [`عديت حد صرف ${w}`, `صرفت ${p}% من الحد الشهري.`],
    card_bonus: (w, a, d) => [`بونص ${w} هيخلص`, `${a} بونص هيتلغي يوم ${d}، حوّله للكارت قبلها.`],
    unusual: (nm, p, a, avg) => [`صرف أعلى من المعتاد: ${nm}`, `صرفت ${a} الشهر ده، أعلى من متوسطك (${avg}) بـ ${p}%.`],
    zakat_soon: (d, a) => [`ميعاد الزكاة قرب`, `ميعاد زكاتك ${d}. المستحق تقريبًا ${a}.`],
    zakat_today: (a) => [`النهارده ميعاد الزكاة`, `المستحق تقريبًا ${a}. سجّلها لما تدفعها.`],
    warranty: (nm, d) => [`ضمان ${nm} هيخلص`, `الضمان ينتهي ${d}.`],
    codes: (c, d) => ['أكواد معلقة', `${c} كود لسه متدفعش من أكتر من ${d} يوم.`],
    code_exp: (c, d) => [`كود قرب ينتهي: ${c}`, `تاريخ الانتهاء ${d} ولسه متدفعش.`],
    code_expired: (c, d) => [`كود عدى تاريخه: ${c}`, `انتهى ${d}. علّمه منتهي وضيف بديل له.`],
    weekly: (i, e) => ['ملخص الأسبوع', `الدخل ${i} • المصروف ${e}`],
    monthly: (m, i, e, n, top, rate) => [`ملخص شهر ${m}`, `الدخل ${i} • المصروف ${e} • الصافي ${n}${rate !== null ? ` • ادخرت ${rate}%` : ''}${top ? `\nأكتر بنود: ${top}` : ''}`],
    cert_mature: (n, d) => [`شهادة قربت تستحق: ${n}`, `تاريخ الاستحقاق ${d}. قرر هتجددها ولا تسحبها.`],
    cert_payout: (n, a) => [`عائد شهادة مستحق: ${n}`, `حوالي ${a}. افتحه وأكد استلامه كدخل.`],
    backup: () => ['وقت النسخة الاحتياطية', 'نزّل نسخة احتياطية من الإعدادات عشان بياناتك تفضل في أمان.'],
    goal: (g, d) => [`هدف ادخار قرب ميعاده: ${g}`, `آخر ميعاد ${d}.`],
  },
  en: {
    rec_soon: (n, d) => [`Due soon: ${n}`, `Due on ${d}. Confirm the payment when you pay.`],
    rec_today: (n) => [`Due today: ${n}`, 'Paid yet? Open it and confirm the payment.'],
    rec_over: (n, d) => [`Overdue: ${n}`, `Was due ${d} and is not confirmed yet.`],
    debt_in: (p, a, d) => [`Collect from ${p}`, `${a} due ${d}.`],
    debt_in_over: (p, a, d) => [`Overdue debt: ${p}`, `${a} was due ${d} and is not collected.`],
    debt_out: (p, a, d) => [`Pay back ${p}`, `${a} due ${d}.`],
    low: (w, b) => [`Low balance: ${w}`, `Current balance ${b}.`],
    budget_warn: (c, p) => [`Budget almost used: ${c}`, `You spent ${p}% of this month's budget.`],
    budget_over: (c, p) => [`Budget exceeded: ${c}`, `You spent ${p}% of this month's budget.`],
    card_due: (w, a, d, m) => [`Pay ${w}`, `${a} due by ${d}${m ? ` (minimum ${m})` : ''}.`],
    card_over: (w, a, l) => [`${w} payment is late`, `${a} still due${l ? `; the delay costs about ${l}` : ''}.`],
    card_limit_warn: (w, p) => [`${w} near its spend limit`, `You spent ${p}% of the monthly limit.`],
    card_limit_over: (w, p) => [`${w} spend limit passed`, `You spent ${p}% of the monthly limit.`],
    card_bonus: (w, a, d) => [`${w} bonus expiring`, `${a} of bonus expires on ${d}; move it to the card first.`],
    unusual: (nm, p, a, avg) => [`Unusual spending: ${nm}`, `You spent ${a} this month, ${p}% above your average (${avg}).`],
    zakat_soon: (d, a) => ['Zakat is coming up', `Your zakat date is ${d}. About ${a} is due.`],
    zakat_today: (a) => ['Zakat is due today', `About ${a} is due. Record it once paid.`],
    warranty: (nm, d) => [`${nm} warranty ending`, `The warranty ends on ${d}.`],
    dup: (c) => ['Suspected duplicates', `${c} case(s) need review.`],
    codes: (c, d) => ['Pending codes', `${c} code(s) unpaid for more than ${d} days.`],
    code_exp: (c, d) => [`Code expiring soon: ${c}`, `Expires ${d} and is still unpaid.`],
    code_expired: (c, d) => [`Code past its date: ${c}`, `Expired ${d}. Mark it expired and add a replacement.`],
    weekly: (i, e) => ['Weekly summary', `Income ${i} • Expenses ${e}`],
    monthly: (m, i, e, n, top, rate) => [`Summary for ${m}`, `Income ${i} • Expenses ${e} • Net ${n}${rate !== null ? ` • Saved ${rate}%` : ''}${top ? `\nTop: ${top}` : ''}`],
    cert_mature: (n, d) => [`Certificate maturing: ${n}`, `Matures ${d}. Decide to renew or withdraw.`],
    cert_payout: (n, a) => [`Certificate return due: ${n}`, `About ${a}. Open it and confirm it as income.`],
    backup: () => ['Time for a backup', 'Download a backup from Settings to keep your data safe.'],
    goal: (g, d) => [`Savings goal deadline near: ${g}`, `Deadline ${d}.`],
  },
};

function fmt(v, cur) { return `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${cur}`; }

// The payout day of a certificate (same day of month as its start date), if today is one.
function certPayoutDue(sv, today) {
  const step = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 }[sv.payout];
  if (!step || !sv.start_date) return null;
  const st = String(sv.start_date).slice(0, 10);
  if (today <= st || (sv.maturity_date && today > String(sv.maturity_date).slice(0, 10))) return null;
  const [sy, sm, sd] = st.split('-').map(Number); const [y, m, d] = today.split('-').map(Number);
  const months = (y - sy) * 12 + (m - sm);
  if (months <= 0 || months % step) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d === Math.min(sd, last) ? today : null;
}

let lastRun = 0;
async function runChecks({ force = false } = {}) {
  if (!force && Date.now() - lastRun < 10 * 60 * 1000) return 0;
  lastRun = Date.now();
  const ctx = await L.loadAll();
  const s = ctx.settings;
  const cfg = s.notifications || {};
  const lang = s.language === 'en' ? 'en' : 'ar';
  const t = T[lang];
  const base = s.base_currency || 'EGP';
  const today = L.today();
  const hour = new Date(Date.now() + 2 * 3600 * 1000).getUTCHours();
  const qs = Number(cfg.quiet_start ?? 23), qe = Number(cfg.quiet_end ?? 8);
  const quiet = qs !== qe && (qs < qe ? hour >= qs && hour < qe : hour >= qs || hour < qe);
  if (quiet && !force) return 0;
  const bucket = Math.floor(Date.now() / (Math.max(1, Number(cfg.repeat_hours || 24)) * 3600 * 1000));
  const created = [];
  const add = async (type, [title, body], link, key) => {
    try {
      const r = await q('INSERT IGNORE INTO notifications (type,title,body,link,dedupe_key) VALUES (?,?,?,?,?)', [type, title, body, link, key]);
      if (r.affectedRows) created.push({ title, body, link });
    } catch (e) { console.error('notify', e.message); }
  };
  const days = (a, b) => Math.round((new Date(a) - new Date(b)) / 86400000);

  if (cfg.recurring_due !== false || cfg.recurring_overdue !== false) {
    const recs = await q('SELECT * FROM recurring WHERE deleted_at IS NULL AND active=1 AND notify=1');
    for (const r of recs) {
      const left = days(r.next_due, today);
      if (left < 0 && cfg.recurring_overdue !== false) await add('recurring', t.rec_over(r.name, r.next_due), `/recurring`, `rec-over-${r.id}-${r.next_due}-${bucket}`);
      else if (left === 0 && cfg.recurring_due !== false) await add('recurring', t.rec_today(r.name), `/recurring`, `rec-today-${r.id}-${r.next_due}-${bucket}`);
      else if (left > 0 && left <= Number(r.remind_days_before) && cfg.recurring_due !== false) await add('recurring', t.rec_soon(r.name, r.next_due), `/recurring`, `rec-soon-${r.id}-${r.next_due}`);
    }
  }
  if (cfg.debt_due !== false) {
    const pb = L.personBalances(ctx);
    const people = Object.fromEntries(ctx.people.map((p) => [p.id, p]));
    for (const tx of ctx.txs) {
      if (!tx.due_date || !tx.person_id || !people[tx.person_id]) continue;
      const left = days(tx.due_date, today);
      const p = people[tx.person_id];
      const amount = fmt(tx.amount, tx.currency);
      if (tx.type === 'lend' && pb[tx.person_id] > 0) {
        if (left < 0) await add('debt', t.debt_in_over(p.name, amount, tx.due_date), `/people/${p.id}`, `debt-over-${tx.id}-${bucket}`);
        else if (left <= Number(cfg.debt_due_days_before ?? 2)) await add('debt', t.debt_in(p.name, amount, tx.due_date), `/people/${p.id}`, `debt-in-${tx.id}-${left === 0 ? 'today' : 'soon'}`);
      }
      if (tx.type === 'borrow' && pb[tx.person_id] < 0 && left <= Number(cfg.debt_due_days_before ?? 2)) {
        await add('debt', t.debt_out(p.name, amount, tx.due_date), `/people/${p.id}`, `debt-out-${tx.id}-${left < 0 ? bucket : left === 0 ? 'today' : 'soon'}`);
      }
    }
  }
  if (cfg.low_balance !== false) {
    const wb = L.walletBalances(ctx);
    for (const w of ctx.wallets) {
      if (w.low_balance === null || w.low_balance === undefined || w.archived) continue;
      if (wb[w.id] < Number(w.low_balance)) await add('low_balance', t.low(w.name, fmt(wb[w.id], w.currency)), `/wallets/${w.id}`, `low-${w.id}-${today}`);
    }
  }
  if (cfg.budget_exceeded !== false) {
    const month = today.slice(0, 7);
    const monthExp = {};
    for (const tx of ctx.txs) if (tx.date.startsWith(month)) for (const x of L.effects(tx).expense) if (x.category_id) monthExp[x.category_id] = (monthExp[x.category_id] || 0) + x.amount;
    for (const c of ctx.categories) {
      if (!(Number(c.monthly_budget) > 0)) continue;
      let spent = 0;
      for (const id of L.categoryTree(ctx, c.id)) spent += monthExp[id] || 0;
      const pct = Math.round((spent / Number(c.monthly_budget)) * 100);
      if (pct >= 100) await add('budget', t.budget_over(c.name, pct), `/categories/${c.id}`, `budget-over-${c.id}-${month}`);
      else if (pct >= Number(cfg.budget_warn_pct ?? 80)) await add('budget', t.budget_warn(c.name, pct), `/categories/${c.id}`, `budget-warn-${c.id}-${month}`);
    }
  }
  // credit cards: payment due, overdue (with the late cost), monthly spend limit, bonus about to expire
  const featOn = (k) => (ctx.settings.features || {})[k] !== false;
  if (cfg.credit_cards !== false && featOn('credit_cards')) {
    const cs = L.cardStats(ctx);
    for (const w of ctx.wallets.filter(L.isCard)) {
      const c = cs[w.id]; if (!c) continue;
      const cur = w.currency || base;
      if (c.due > 0.005 && c.due_date) {
        const left = days(c.due_date, today);
        if (left < 0) await add('card', t.card_over(w.name, fmt(c.due, cur), c.late_cost ? fmt(c.late_cost, cur) : ''), `/wallets/${w.id}`, `card-over-${w.id}-${c.due_date}-${bucket}`);
        else if (left <= Number(w.remind_days ?? 3)) await add('card', t.card_due(w.name, fmt(c.due, cur), c.due_date, c.min_due ? fmt(c.min_due, cur) : ''), `/wallets/${w.id}`, `card-due-${w.id}-${c.due_date}-${left === 0 ? 'today' : 'soon'}`);
      }
      if (c.spend_pct !== null && c.spend_pct >= 80) {
        const m = today.slice(0, 7);
        await add('card', c.spend_pct >= 100 ? t.card_limit_over(w.name, c.spend_pct) : t.card_limit_warn(w.name, c.spend_pct), `/wallets/${w.id}`, `card-limit-${c.spend_pct >= 100 ? 'over' : 'warn'}-${w.id}-${m}`);
      }
      if (c.bonus_expiring > 0.005) await add('card', t.card_bonus(w.name, fmt(c.bonus_expiring, cur), c.bonus_expiring_date), `/wallets/${w.id}`, `card-bonus-${w.id}-${c.bonus_expiring_date}`);
    }
  }
  if (cfg.unusual_spend !== false && featOn('unusual')) {
    const ins = require('./insights');
    for (const u of ins.unusual(ctx, { pct: Number(cfg.unusual_pct) || 50, today })) {
      await add('unusual', t.unusual(u.name, u.pct, fmt(u.spent, base), fmt(u.avg, base)), u.kind === 'merchant' ? `/merchants/${u.id}` : `/categories/${u.id}`, `unusual-${u.kind}-${u.id}-${u.month}`);
    }
  }
  if (cfg.zakat !== false && featOn('zakat') && ctx.settings.zakat && ctx.settings.zakat.hijri_month) {
    const z = require('./insights').zakat(ctx, { today });
    if (z.next_date && z.due > 0 && z.remaining > 0) {
      if (z.days_left === 0) await add('zakat', t.zakat_today(fmt(z.remaining, base)), '/zakat', `zakat-today-${z.next_date}`);
      else if (z.days_left <= 7) await add('zakat', t.zakat_soon(z.next_date, fmt(z.remaining, base)), '/zakat', `zakat-soon-${z.next_date}`);
    }
  }
  if (cfg.warranty !== false && featOn('warranty')) {
    for (const x of ctx.txs) {
      if (!x.warranty_until) continue;
      const left = days(String(x.warranty_until).slice(0, 10), today);
      if (left >= 0 && left <= 14) await add('warranty', t.warranty(x.warranty_item || x.notes || ctx.categories.find((c) => c.id === x.category_id)?.name || '#' + x.id, String(x.warranty_until).slice(0, 10)), '/warranties', `warranty-${x.id}-${left <= 3 ? 'last' : 'soon'}`);
    }
  }
  if (cfg.duplicates !== false) {
    const pairs = await findDuplicates(ctx);
    if (pairs.length) await add('duplicates', t.dup(pairs.length), '/duplicates', `dup-${pairs.map((p) => p.key).sort().join('|').slice(0, 150)}`);
  }
  if (cfg.pending_codes !== false) {
    const d = Number(cfg.pending_codes_days ?? 7);
    const row = await one("SELECT COUNT(*) c FROM codes WHERE deleted_at IS NULL AND status='pending' AND created_at < DATE_SUB(NOW(), INTERVAL ? DAY)", [d]);
    if (row.c > 0) await add('codes', t.codes(row.c, d), '/codes', `codes-${row.c}-${bucket}`);
  }
  if (cfg.code_expiry !== false) {
    const rows = await q("SELECT id, code, expires_at FROM codes WHERE deleted_at IS NULL AND status='pending' AND expires_at IS NOT NULL");
    for (const c of rows) {
      const left = days(c.expires_at, today);
      if (left < 0) await add('codes', t.code_expired(c.code, c.expires_at), '/codes', `code-expired-${c.id}`);
      else if (left <= Number(cfg.code_expiry_days ?? 2)) await add('codes', t.code_exp(c.code, c.expires_at), '/codes', `code-exp-${c.id}`);
    }
  }
  const sumRange = (from, to) => {
    let inc = 0, ex = 0;
    for (const tx of ctx.txs) if (tx.date >= from && tx.date <= to) { const e = L.effects(tx); inc += e.income.reduce((a, x) => a + x.amount, 0); ex += e.expense.reduce((a, x) => a + x.amount, 0); }
    return [fmt(inc, base), fmt(ex, base)];
  };
  const dow = new Date(today + 'T00:00:00Z').getUTCDay();
  if (cfg.weekly_summary !== false && dow === 6) { // Saturday
    const from = new Date(new Date(today).getTime() - 7 * 86400000).toISOString().slice(0, 10);
    const to = new Date(new Date(today).getTime() - 86400000).toISOString().slice(0, 10);
    await add('summary', t.weekly(...sumRange(from, to)), `/reports?from=${from}&to=${to}`, `weekly-${today}`);
  }
  if (cfg.monthly_summary !== false && today.endsWith('-01')) {
    const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(0);
    const to = d.toISOString().slice(0, 10); const from = to.slice(0, 8) + '01';
    let inc = 0, ex = 0; const byCat = {};
    for (const tx of ctx.txs) if (tx.date >= from && tx.date <= to) {
      const e = L.effects(tx);
      for (const x of e.income) inc += x.amount;
      for (const x of e.expense) { ex += x.amount; const c = ctx.categories.find((k) => k.id === x.category_id); const top = c?.parent_id ? ctx.categories.find((k) => k.id === c.parent_id) : c; const nm = top?.name || '—'; byCat[nm] = (byCat[nm] || 0) + x.amount; }
    }
    const top = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${fmt(Math.round(v), base)}`).join('، ');
    const rate = inc > 0 ? Math.round(((inc - ex) / inc) * 100) : null;
    await add('summary', t.monthly(to.slice(0, 7), fmt(inc, base), fmt(ex, base), fmt(inc - ex, base), top, rate), `/reports?from=${from}&to=${to}`, `monthly-${to.slice(0, 7)}`);
  }
  if (cfg.backup_reminder !== false) {
    const last = s.last_backup || null;
    const every = Number(cfg.backup_every_days ?? 14);
    const firstTx = ctx.txs.length ? ctx.txs[ctx.txs.length - 1].date : today;
    const ref = last ? last.slice(0, 10) : firstTx;
    if (days(today, ref) >= every && ctx.txs.length) await add('backup', t.backup(), '/settings/backup', `backup-${ref}-${Math.floor(days(today, ref) / every)}`);
  }
  if (cfg.goal_deadline !== false) {
    const goals = await q('SELECT * FROM goals WHERE deleted_at IS NULL AND deadline IS NOT NULL');
    for (const g of goals) {
      const left = days(g.deadline, today);
      if (left >= 0 && left <= 7) await add('goal', t.goal(g.name, g.deadline), '/goals', `goal-${g.id}-${g.deadline}`);
    }
  }
  if (cfg.certificate !== false) {
    const ss = L.savingsStats(ctx);
    for (const sv of ctx.savings || []) {
      if (sv.kind !== 'certificate' || sv.archived) continue;
      if (sv.maturity_date) {
        const md = String(sv.maturity_date).slice(0, 10);
        const left = days(md, today);
        if (left >= 0 && left <= Number(cfg.certificate_days ?? 7)) await add('savings', t.cert_mature(sv.name, md), `/savings/${sv.id}`, `cert-mature-${sv.id}-${md}`);
      }
      const due = certPayoutDue(sv, today);
      if (due && Number(sv.rate_pct) > 0 && !sv.payout_auto) {
        const per = { monthly: 12, quarterly: 4, semiannual: 2, yearly: 1 }[sv.payout];
        const amt = (Number(ss[sv.id]?.value || 0) * Number(sv.rate_pct)) / 100 / per;
        if (amt > 0) await add('savings', t.cert_payout(sv.name, fmt(Math.round(amt * 100) / 100, base)), `/savings/${sv.id}?payout=1`, `cert-pay-${sv.id}-${due}`);
      }
    }
  }
  if (created.length && cfg.push_enabled !== false) {
    for (const c of created.slice(0, 5)) await sendPush({ title: c.title, body: c.body, url: c.link });
    if (created.length > 5) await sendPush({ title: lang === 'ar' ? `${created.length} تنبيهات جديدة` : `${created.length} new alerts`, body: '', url: '/notifications' });
  }
  return created.length;
}

function startScheduler() {
  setInterval(() => runChecks().catch((e) => console.error('checks', e.message)), 30 * 60 * 1000);
  setTimeout(() => runChecks({ force: false }).catch((e) => console.error('checks', e.message)), 15000);
}

module.exports = { runChecks, startScheduler, getVapid, sendPush };
