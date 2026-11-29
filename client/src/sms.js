// Best-effort parser for bank / card SMS messages (Arabic and English) → transaction fields.
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const CUR = { egp: 'EGP', le: 'EGP', 'l.e': 'EGP', 'جنيه': 'EGP', 'ج.م': 'EGP', 'جم': 'EGP', usd: 'USD', '$': 'USD', 'دولار': 'USD', eur: 'EUR', '€': 'EUR', 'يورو': 'EUR', sar: 'SAR', 'ريال': 'SAR', aed: 'AED', 'درهم': 'AED', gbp: 'GBP', kwd: 'KWD' };
const CUR_RE = '(EGP|L\\.E|LE|USD|EUR|SAR|AED|GBP|KWD|\\$|€|جنيه(?:ا)?|ج\\.م|جم|دولار|يورو|ريال|درهم)';

export function normalize(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/٫/g, '.').replace(/٬/g, ',')
    .replace(/‏|‎/g, '')
    .replace(/(\d),(\d{3})/g, '$1$2').replace(/(\d),(\d{3})/g, '$1$2');
}

export function parseSms(raw, { wallets = [], merchants = [], base = 'EGP' } = {}) {
  const s = normalize(raw);
  const low = s.toLowerCase();
  const out = { raw: s };

  // amount + currency
  let m = s.match(new RegExp(CUR_RE + '\\s*:?\\s*(\\d+(?:\\.\\d+)?)', 'i')) || null;
  if (m) { out.amount = Number(m[2]); out.currency = CUR[m[1].toLowerCase()] || base; }
  else if ((m = s.match(new RegExp('(\\d+(?:\\.\\d+)?)\\s*' + CUR_RE, 'i')))) { out.amount = Number(m[1]); out.currency = CUR[m[2].toLowerCase()] || base; }
  else {
    const nums = [...s.matchAll(/(?:^|[^\d*x])(\d+(?:\.\d{1,2})?)(?![\d/:\-])/gi)].map((x) => x[1]).filter((x) => !/^\d{4}$/.test(x) || x.includes('.'));
    if (nums.length) out.amount = Number(nums[0]);
  }

  // type
  if (/(atm|سحب\s*(?:نقد|نقدي|كاش)|cash\s*withdraw|withdrawal)/i.test(s)) out.type = 'transfer';
  else if (/(credited|deposit|received|refund|reversal|إيداع|ايداع|إضافة|اضافة|تمت?\s*إضافة|وارد|استلام|استرداد|استرجاع)/i.test(s)) out.type = 'income';
  else out.type = 'expense';

  // card / account last digits
  const d4 = s.match(/(?:\*{2,}|x{2,}|ending\s*(?:in|with)?|ends\s*with|المنتهي[ةه]?\s*(?:ب|بـ|بالرقم|بأرقام)?|رقم|card|بطاقة|حساب|account)\s*[:#]?\s*\**\s*(\d{3,4})\b/i);
  if (d4) {
    out.last4 = d4[1];
    const w = wallets.find((x) => !x.archived && (String(x.name).includes(out.last4) || String(x.notes || '').includes(out.last4)));
    if (w) out.wallet_id = w.id;
  }
  if (out.type === 'transfer') { const cash = wallets.find((x) => !x.archived && x.type === 'cash'); if (cash && cash.id !== out.wallet_id) out.to_wallet_id = cash.id; }

  // date / time
  const dt = s.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/) ;
  if (dt) {
    let [, a, b, y] = dt; y = y.length === 2 ? '20' + y : y;
    let d = Number(a), mo = Number(b);
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) out.date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  } else {
    const iso = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
    if (iso) out.date = iso[0];
  }
  const tm = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?\s*(am|pm|ص|م)?/i);
  if (tm) { let h = Number(tm[1]); const ap = (tm[3] || '').toLowerCase(); if ((ap === 'pm' || ap === 'م') && h < 12) h += 12; if ((ap === 'am' || ap === 'ص') && h === 12) h = 0; out.time = `${String(h).padStart(2, '0')}:${tm[2]}`; }

  // merchant: an existing one mentioned in the text, else the words after "at / لدى / عند / من"
  const known = merchants.filter((x) => x.name && low.includes(String(x.name).toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
  if (known) { out.merchant_id = known.id; out.merchant = known.name; }
  else {
    const mm = s.match(/(?:\bat\b|\bfrom\b|\bto\b|لدى|لدي|عند|مع|في|من)\s+([A-Za-z؀-ۿ][A-Za-z0-9؀-ۿ&'._\- ]{1,40}?)(?=\s+(?:on|at|with|using|via|for|في|بتاريخ|يوم|بتاريح|بواسطة|ببطاقة|بطاقة|card|رصيد|balance|available|المتاح)\b|[,،:;\n]|\.(?=\s|$)|\s+\d|$)/i);
    if (mm) {
      const name = mm[1].trim();
      if (!/^(card|بطاقة|حساب|account|your|حسابك|بطاقتك|رصيد)/i.test(name)) out.merchant = name;
    }
  }
  return out;
}
