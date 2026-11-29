const { q, one } = require('./db');
const bcrypt = require('bcryptjs');

const TABLES = [
`CREATE TABLE IF NOT EXISTS installment_plans (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'company',
  person_id INT DEFAULT NULL,
  card_wallet_id INT DEFAULT NULL,
  wallet_id INT DEFAULT NULL,
  category_id INT DEFAULT NULL,
  merchant_id INT DEFAULT NULL,
  price DECIMAL(16,2) NOT NULL DEFAULT 0,
  down_payment DECIMAL(16,2) NOT NULL DEFAULT 0,
  interest_pct DECIMAL(9,4) NOT NULL DEFAULT 0,
  interest_mode VARCHAR(20) NOT NULL DEFAULT 'annual',
  interest_amount DECIMAL(16,2) NOT NULL DEFAULT 0,
  admin_fee DECIMAL(16,2) NOT NULL DEFAULT 0,
  fee_mode VARCHAR(20) NOT NULL DEFAULT 'upfront',
  months INT NOT NULL DEFAULT 1,
  installment DECIMAL(16,2) NOT NULL DEFAULT 0,
  total_debt DECIMAL(16,2) NOT NULL DEFAULT 0,
  start_date DATE NOT NULL,
  first_due DATE NOT NULL,
  recurring_id INT DEFAULT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(200) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS settings (
  k VARCHAR(100) PRIMARY KEY,
  v LONGTEXT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS wallets (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  type VARCHAR(30) NOT NULL DEFAULT 'cash',
  currency VARCHAR(10) NOT NULL DEFAULT 'EGP',
  opening_balance DECIMAL(16,2) NOT NULL DEFAULT 0,
  color VARCHAR(20) DEFAULT NULL,
  low_balance DECIMAL(16,2) DEFAULT NULL,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  notes TEXT,
  sort INT DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'expense',
  parent_id INT DEFAULT NULL,
  color VARCHAR(20) DEFAULT NULL,
  monthly_budget DECIMAL(16,2) DEFAULT NULL,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS tags (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  color VARCHAR(20) DEFAULT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS people (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'person',
  phone VARCHAR(50) DEFAULT NULL,
  email VARCHAR(150) DEFAULT NULL,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS investments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  type VARCHAR(30) NOT NULL DEFAULT 'business',
  currency VARCHAR(10) NOT NULL DEFAULT 'EGP',
  start_date DATE DEFAULT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS investment_installments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  investment_id INT NOT NULL,
  due_date DATE NOT NULL,
  amount DECIMAL(16,2) NOT NULL,
  label VARCHAR(120) DEFAULT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX (investment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS investment_valuations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  investment_id INT NOT NULL,
  date DATE NOT NULL,
  value DECIMAL(16,2) NOT NULL,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX (investment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type VARCHAR(30) NOT NULL,
  date DATE NOT NULL,
  amount DECIMAL(16,2) NOT NULL,
  currency VARCHAR(10) NOT NULL DEFAULT 'EGP',
  rate DECIMAL(18,8) NOT NULL DEFAULT 1,
  wallet_id INT DEFAULT NULL,
  to_wallet_id INT DEFAULT NULL,
  to_amount DECIMAL(16,2) DEFAULT NULL,
  funding_wallet_id INT DEFAULT NULL,
  funding_fee DECIMAL(16,2) NOT NULL DEFAULT 0,
  person_id INT DEFAULT NULL,
  category_id INT DEFAULT NULL,
  investment_id INT DEFAULT NULL,
  income_target VARCHAR(20) DEFAULT NULL,
  fee DECIMAL(16,2) NOT NULL DEFAULT 0,
  fee_mode VARCHAR(20) DEFAULT NULL,
  reference_no VARCHAR(150) DEFAULT NULL,
  notes TEXT,
  due_date DATE DEFAULT NULL,
  recurring_id INT DEFAULT NULL,
  code_id INT DEFAULT NULL,
  is_split TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL,
  INDEX (date), INDEX (wallet_id), INDEX (person_id), INDEX (category_id), INDEX (investment_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS transaction_splits (
  id INT AUTO_INCREMENT PRIMARY KEY,
  transaction_id INT NOT NULL,
  label VARCHAR(200) DEFAULT NULL,
  category_id INT DEFAULT NULL,
  wallet_id INT DEFAULT NULL,
  amount DECIMAL(16,2) NOT NULL,
  INDEX (transaction_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS transaction_tags (
  transaction_id INT NOT NULL,
  tag_id INT NOT NULL,
  PRIMARY KEY (transaction_id, tag_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS attachments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  transaction_id INT DEFAULT NULL,
  name VARCHAR(255) DEFAULT NULL,
  mime VARCHAR(100) DEFAULT NULL,
  size INT DEFAULT 0,
  data LONGBLOB,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX (transaction_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS recurring (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  type VARCHAR(30) NOT NULL DEFAULT 'expense',
  amount DECIMAL(16,2) NOT NULL DEFAULT 0,
  wallet_id INT DEFAULT NULL,
  category_id INT DEFAULT NULL,
  person_id INT DEFAULT NULL,
  investment_id INT DEFAULT NULL,
  frequency VARCHAR(20) NOT NULL DEFAULT 'monthly',
  every_n INT NOT NULL DEFAULT 1,
  next_due DATE NOT NULL,
  remind_days_before INT NOT NULL DEFAULT 2,
  notify TINYINT(1) NOT NULL DEFAULT 1,
  active TINYINT(1) NOT NULL DEFAULT 1,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS codes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(150) NOT NULL,
  amount DECIMAL(16,2) NOT NULL,
  commission_pct DECIMAL(8,3) DEFAULT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  notes TEXT,
  paid_at DATE DEFAULT NULL,
  transaction_id INT DEFAULT NULL,
  commission_tx_id INT DEFAULT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS merchants (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  kind VARCHAR(30) DEFAULT 'shop',
  category_id INT DEFAULT NULL,
  color VARCHAR(20) DEFAULT NULL,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS marketers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  phone VARCHAR(50) DEFAULT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS savings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'cash',
  currency VARCHAR(10) DEFAULT NULL,
  karat INT DEFAULT NULL,
  rate_pct DECIMAL(8,3) DEFAULT NULL,
  maturity_date DATE DEFAULT NULL,
  color VARCHAR(20) DEFAULT NULL,
  notes TEXT,
  archived TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS payment_methods (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  sort INT NOT NULL DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS goals (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  target DECIMAL(16,2) NOT NULL,
  saved DECIMAL(16,2) NOT NULL DEFAULT 0,
  wallet_id INT DEFAULT NULL,
  deadline DATE DEFAULT NULL,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  deleted_at DATETIME DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS duplicate_reviews (
  pair_key VARCHAR(50) PRIMARY KEY,
  decision VARCHAR(20) NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS audit_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  entity VARCHAR(40) NOT NULL,
  entity_id INT DEFAULT NULL,
  action VARCHAR(20) NOT NULL,
  summary VARCHAR(255) DEFAULT NULL,
  before_json LONGTEXT,
  after_json LONGTEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX (entity, entity_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(255) NOT NULL,
  body TEXT,
  link VARCHAR(255) DEFAULT NULL,
  dedupe_key VARCHAR(190) DEFAULT NULL UNIQUE,
  read_at DATETIME DEFAULT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS prayer_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  date DATE NOT NULL,
  prayer VARCHAR(10) NOT NULL,
  status VARCHAR(12) NOT NULL,
  jamaah TINYINT(1) NOT NULL DEFAULT 0,
  made_up_at DATETIME DEFAULT NULL,
  notes VARCHAR(255) DEFAULT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_day_prayer (date, prayer),
  INDEX (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS fasting_log (
  id INT AUTO_INCREMENT PRIMARY KEY,
  date DATE NOT NULL UNIQUE,
  status VARCHAR(12) NOT NULL,
  kind VARCHAR(12) NOT NULL DEFAULT 'sunnah',
  reason VARCHAR(255) DEFAULT NULL,
  made_up_at DATE DEFAULT NULL,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS prayer_sent (
  k VARCHAR(120) PRIMARY KEY,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
`CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  endpoint VARCHAR(500) NOT NULL,
  data TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
];

const DEFAULT_SETTINGS = {
  language: 'ar',
  theme: 'system',
  base_currency: 'EGP',
  multi_currency: false,
  currencies: [
    { code: 'EGP', rate: 1 },
    { code: 'USD', rate: 50 },
    { code: 'EUR', rate: 54 },
    { code: 'SAR', rate: 13.3 },
    { code: 'GOLD21', rate: 4000 },
  ],
  codes: { commission_pct: 10, default_amount: 0, company_person_id: null, investment_id: null, income_category_id: null },
  prayer: require('./prayer').DEFAULT,
  dashboard: { wallets: 'all', include_investments: false, include_receivables: false, include_payables: false },
  duplicates: { window_days: 3 },
  notifications: {
    push_enabled: true,
    repeat_hours: 24,
    quiet_start: 23,
    quiet_end: 8,
    recurring_due: true,
    recurring_overdue: true,
    debt_due: true,
    debt_due_days_before: 2,
    low_balance: true,
    budget_exceeded: true,
    budget_warn_pct: 80,
    duplicates: true,
    pending_codes: true,
    pending_codes_days: 7,
    code_expiry: true,
    code_expiry_days: 2,
    weekly_summary: true,
    monthly_summary: true,
    backup_reminder: true,
    backup_every_days: 14,
    goal_deadline: true,
    certificate: true,
    certificate_days: 7,
  },
};

// Columns added after the first release (CREATE TABLE IF NOT EXISTS won't add them)
const COLUMNS = [
  ['wallets', 'credit_limit', 'DECIMAL(16,2) DEFAULT NULL'],
  ['wallets', 'statement_day', 'INT DEFAULT NULL'],
  ['wallets', 'due_day', 'INT DEFAULT NULL'],
  ['wallets', 'min_pay_pct', 'DECIMAL(6,2) DEFAULT NULL'],
  ['wallets', 'remind_days', 'INT DEFAULT NULL'],
  ['wallets', 'bonus_per', 'DECIMAL(16,2) DEFAULT NULL'],
  ['wallets', 'bonus_value', 'DECIMAL(16,4) DEFAULT NULL'],
  ['wallets', 'fx_fee_pct', 'DECIMAL(6,2) DEFAULT NULL'],
  ['wallets', 'spend_limit', 'DECIMAL(16,2) DEFAULT NULL'],
  ['wallets', 'late_fee', 'DECIMAL(16,2) DEFAULT NULL'],
  ['wallets', 'interest_pct', 'DECIMAL(6,2) DEFAULT NULL'],
  ['wallets', 'bonus_expiry_months', 'INT DEFAULT NULL'],
  ['transactions', 'reconciled', 'TINYINT(1) NOT NULL DEFAULT 0'],
  ['transactions', 'merchant_id', 'INT DEFAULT NULL'],
  ['transactions', 'no_bonus', 'TINYINT(1) NOT NULL DEFAULT 0'],
  ['transactions', 'card_months', 'INT DEFAULT NULL'],
  ['transactions', 'is_cashback', 'TINYINT(1) NOT NULL DEFAULT 0'],
  ['transactions', 'warranty_until', 'DATE DEFAULT NULL'],
  ['transactions', 'warranty_item', 'VARCHAR(120) DEFAULT NULL'],
  ['transactions', 'installment_id', 'INT DEFAULT NULL'],
  ['people', 'installment_provider', 'TINYINT(1) NOT NULL DEFAULT 0'],
  ['investments', 'area_m2', 'DECIMAL(12,2) DEFAULT NULL'],
  ['investments', 'price_per_m2', 'DECIMAL(16,2) DEFAULT NULL'],
  ['investments', 'contract_price', 'DECIMAL(16,2) DEFAULT NULL'],
  ['investments', 'unit_info', 'VARCHAR(255) DEFAULT NULL'],
  ['investment_valuations', 'unit_price', 'DECIMAL(16,2) DEFAULT NULL'],
  ['codes', 'marketer_id', 'INT DEFAULT NULL'],
  ['codes', 'expires_at', 'DATE DEFAULT NULL'],
  ['codes', 'expired_at', 'DATE DEFAULT NULL'],
  ['codes', 'replaces_id', 'INT DEFAULT NULL'],
  ['transactions', 'payment_method_id', 'INT DEFAULT NULL'],
  ['transactions', 'time', 'TIME DEFAULT NULL'],
  ['transactions', 'savings_id', 'INT DEFAULT NULL'],
  ['transactions', 'quantity', 'DECIMAL(18,4) DEFAULT NULL'],
  ['goals', 'savings_id', 'INT DEFAULT NULL'],
  ['transactions', 'client_uid', 'VARCHAR(40) DEFAULT NULL'],
  ['savings', 'payout', "VARCHAR(16) DEFAULT NULL"],
  ['savings', 'start_date', 'DATE DEFAULT NULL'],
  ['savings', 'payout_wallet_id', 'INT DEFAULT NULL'],
  ['savings', 'payout_auto', 'TINYINT(1) NOT NULL DEFAULT 0'],
  ['savings', 'payout_target', "VARCHAR(10) DEFAULT 'vault'"],
  ['savings', 'last_payout', 'DATE DEFAULT NULL'],
  ['people', 'invoice_from', 'VARCHAR(150) DEFAULT NULL'],
  ['marketers', 'invoice_from', 'VARCHAR(150) DEFAULT NULL'],
];

async function migrate() {
  for (const sql of TABLES) await q(sql);
  for (const [table, col, def] of COLUMNS) {
    const has = await one('SELECT COUNT(*) c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', [table, col]);
    if (!has.c) await q(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  }
  // default payment methods (editable from settings)
  const pmSeeded = await one("SELECT v FROM settings WHERE k='seeded_payment_methods'");
  if (!pmSeeded) {
    const defaults = ['كاش', 'Instapay', 'Online Payment', 'فيزا / كارت', 'تحويل بنكي', 'محفظة موبايل (فودافون كاش وغيره)', 'Apple Pay / Google Pay'];
    for (const [i, name] of defaults.entries()) await q('INSERT INTO payment_methods (name, sort) VALUES (?,?)', [name, i]);
    await q("INSERT INTO settings (k,v) VALUES ('seeded_payment_methods','true')");
  }
  // one-time fix: codes deleted before v1.1 left their payment and commission counted
  const fixed = await one("SELECT v FROM settings WHERE k='fix_deleted_code_tx'");
  if (!fixed) {
    await q('UPDATE transactions t JOIN codes c ON t.code_id=c.id SET t.deleted_at=c.deleted_at WHERE c.deleted_at IS NOT NULL AND t.deleted_at IS NULL AND (c.transaction_id=t.id OR c.commission_tx_id=t.id)');
    await q("INSERT INTO settings (k,v) VALUES ('fix_deleted_code_tx','true')");
  }
  // one-time: automatic returns are now back-filled from the start / first deposit, recalculate them
  const rc = await one("SELECT v FROM settings WHERE k='mig_payout_recalc2'");
  if (!rc) {
    await q("UPDATE transactions SET deleted_at=NOW(), client_uid=NULL WHERE deleted_at IS NULL AND client_uid LIKE 'pay-%'");
    await q('UPDATE savings SET last_payout=NULL WHERE payout_auto=1');
    await q("INSERT INTO settings (k,v) VALUES ('mig_payout_recalc2','true')");
  }
  // new notification defaults merged into an existing settings row
  const nrow = await one("SELECT v FROM settings WHERE k='notifications'");
  if (nrow) {
    const cur = JSON.parse(nrow.v);
    const merged = { ...DEFAULT_SETTINGS.notifications, ...cur };
    const b80 = await one("SELECT v FROM settings WHERE k='mig_budget80'");
    if (!b80) { if (Number(merged.budget_warn_pct) === 90) merged.budget_warn_pct = 80; await q("INSERT INTO settings (k,v) VALUES ('mig_budget80','true')"); }
    if (JSON.stringify(merged) !== JSON.stringify(cur)) await q("UPDATE settings SET v=? WHERE k='notifications'", [JSON.stringify(merged)]);
  }
  // settings defaults
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    const row = await one('SELECT k FROM settings WHERE k=?', [k]);
    if (!row) await q('INSERT INTO settings (k,v) VALUES (?,?)', [k, JSON.stringify(v)]);
  }
  // admin user
  const u = await one('SELECT id FROM users LIMIT 1');
  if (!u) {
    const username = process.env.ADMIN_USER || 'admin';
    const pw = process.env.ADMIN_PASSWORD || 'change-me-now';
    await q('INSERT INTO users (username,password_hash) VALUES (?,?)', [username, bcrypt.hashSync(pw, 10)]);
    console.log('Created admin user', username);
  }
  // seed data on a fresh install
  const seeded = await one("SELECT v FROM settings WHERE k='seeded'");
  if (!seeded) {
    await seed();
    await q("INSERT INTO settings (k,v) VALUES ('seeded','true')");
  }
}

async function seed() {
  await q("INSERT INTO wallets (name,type,currency,opening_balance,color) VALUES ('كاش','cash','EGP',0,'#16a34a')");
  const exp = [
    ['أكل', ['مطاعم', 'سوبر ماركت']],
    ['مواصلات', ['بنزين', 'تاكسي']],
    ['فواتير', ['كهرباء', 'إنترنت', 'موبايل']],
    ['سكن', ['إيجار']],
    ['صحة', []],
    ['ترفيه', []],
    ['تسوق', []],
    ['تعليم', []],
    ['رسوم تحويل', []],
    ['أخرى', []],
  ];
  for (const [name, subs] of exp) {
    const r = await q("INSERT INTO categories (name,kind) VALUES (?, 'expense')", [name]);
    for (const s of subs) await q("INSERT INTO categories (name,kind,parent_id) VALUES (?, 'expense', ?)", [s, r.insertId]);
  }
  const inc = ['مرتب', 'عائد استثمار', 'عمولة', 'أخرى'];
  let commissionCat = null;
  for (const name of inc) {
    const r = await q("INSERT INTO categories (name,kind) VALUES (?, 'income')", [name]);
    if (name === 'عمولة') commissionCat = r.insertId;
  }
  const p = await q("INSERT INTO people (name,kind,notes) VALUES ('الشركة','company','الشركة اللي بدفع أكوادها')");
  const inv = await q("INSERT INTO investments (name,type,notes) VALUES ('الأكواد','business','عمولات دفع أكواد الشركة')");
  const codes = { ...DEFAULT_SETTINGS.codes, company_person_id: p.insertId, investment_id: inv.insertId, income_category_id: commissionCat };
  await q("UPDATE settings SET v=? WHERE k='codes'", [JSON.stringify(codes)]);
}

module.exports = { migrate, DEFAULT_SETTINGS };
