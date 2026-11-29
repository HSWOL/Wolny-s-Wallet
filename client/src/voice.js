// Voice entry: speech → text (browser speech recognition, Egyptian Arabic) → transaction fields.
import { normalize } from './sms';

export const voiceSupported = () => typeof window !== 'undefined' && !!(window.SpeechRecognition || window.webkitSpeechRecognition);

export function listen({ lang = 'ar-EG', onText, onEnd, onError }) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const r = new SR();
  r.lang = lang; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  let finalText = '';
  r.onresult = (e) => {
    let txt = '';
    for (let i = 0; i < e.results.length; i++) { txt += e.results[i][0].transcript; if (e.results[i].isFinal) finalText = txt; }
    onText && onText(txt, false);
  };
  r.onerror = (e) => onError && onError(e.error || 'error');
  r.onend = () => onEnd && onEnd(finalText);
  r.start();
  return () => { try { r.stop(); } catch { /* ignore */ } };
}

// ---- Arabic number words (Egyptian + MSA) ----
const ONES = { 'صفر': 0, 'واحد': 1, 'واحده': 1, 'واحدة': 1, 'اتنين': 2, 'اثنين': 2, 'إثنين': 2, 'اثنان': 2, 'تلاته': 3, 'تلاتة': 3, 'ثلاثة': 3, 'ثلاث': 3, 'تلات': 3, 'اربعه': 4, 'اربعة': 4, 'أربعة': 4, 'اربع': 4, 'أربع': 4, 'خمسه': 5, 'خمسة': 5, 'خمس': 5, 'سته': 6, 'ستة': 6, 'ست': 6, 'سبعه': 7, 'سبعة': 7, 'سبع': 7, 'تمانيه': 8, 'تمانية': 8, 'ثمانية': 8, 'تمن': 8, 'تسعه': 9, 'تسعة': 9, 'تسع': 9, 'عشره': 10, 'عشرة': 10, 'عشر': 10,
  'حداشر': 11, 'احداشر': 11, 'اتناشر': 12, 'اطناشر': 12, 'تلتاشر': 13, 'اربعتاشر': 14, 'اربعطاشر': 14, 'خمستاشر': 15, 'خمسطاشر': 15, 'ستاشر': 16, 'سطاشر': 16, 'سبعتاشر': 17, 'سبعطاشر': 17, 'تمنتاشر': 18, 'تمنطاشر': 18, 'تسعتاشر': 19, 'تسعطاشر': 19 };
const TENS = { 'عشرين': 20, 'تلاتين': 30, 'ثلاثين': 30, 'اربعين': 40, 'أربعين': 40, 'خمسين': 50, 'ستين': 60, 'سبعين': 70, 'تمانين': 80, 'ثمانين': 80, 'تسعين': 90 };
const HUNDREDS = { 'ميه': 100, 'مية': 100, 'مائة': 100, 'مئة': 100, 'ميت': 100, 'ميتين': 200, 'مئتين': 200, 'مائتين': 200, 'تلتميه': 300, 'تلتمية': 300, 'ثلاثمائة': 300, 'ربعميه': 400, 'ربعمية': 400, 'اربعمائة': 400, 'خمسميه': 500, 'خمسمية': 500, 'خمسمائة': 500, 'ستميه': 600, 'ستمية': 600, 'ستمائة': 600, 'سبعميه': 700, 'سبعمية': 700, 'سبعمائة': 700, 'تمنميه': 800, 'تمنمية': 800, 'ثمانمائة': 800, 'تسعميه': 900, 'تسعمية': 900, 'تسعمائة': 900 };
const SCALES = { 'الف': 1000, 'ألف': 1000, 'آلاف': 1000, 'الاف': 1000, 'تلاف': 1000, 'الفين': 2000, 'ألفين': 2000, 'مليون': 1e6, 'ملايين': 1e6, 'مليونين': 2e6 };

function wordsToNumber(tokens) {
  // returns [value, consumedCount] for the longest number phrase at the start of tokens
  let total = 0, cur = 0, used = 0, any = false;
  for (let i = 0; i < tokens.length; i++) {
    let w = tokens[i];
    if (w.startsWith('و') && w.length > 2 && !(w in ONES)) w = w.slice(1);
    if (/^\d+(\.\d+)?$/.test(w)) { cur += Number(w); any = true; used = i + 1; continue; }
    if (w in ONES) { cur += ONES[w]; any = true; used = i + 1; continue; }
    if (w in TENS) { cur += TENS[w]; any = true; used = i + 1; continue; }
    if (w in HUNDREDS) { cur = (cur || 0) * (HUNDREDS[w] === 100 && cur ? 100 : 1) + (HUNDREDS[w] === 100 && cur ? 0 : HUNDREDS[w]); any = true; used = i + 1; continue; }
    if (w in SCALES) { const s = SCALES[w]; if (s === 2000 || s === 2e6) total += s; else total += (cur || 1) * s; cur = 0; any = true; used = i + 1; continue; }
    if (any && (w === 'نص' || w === 'ونص')) { const last = total >= 1e6 ? 5e5 : total >= 1000 && !cur ? 500 : cur >= 100 ? 50 : 0.5; cur += last; used = i + 1; continue; }
    if (any && (w === 'و')) continue;
    if (any && (w === 'ربع' || w === 'وربع')) { cur += total >= 1000 && !cur ? 250 : 25; used = i + 1; continue; }
    break;
  }
  return any ? [total + cur, used] : [null, 0];
}

const strip = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();
const findByName = (list, text) => {
  const tx = ' ' + strip(text) + ' ';
  return (list || []).filter((x) => x.name && tx.includes(strip(x.name))).sort((a, b) => b.name.length - a.name.length)[0] || null;
};

export function parseVoice(raw, { wallets = [], categories = [], people = [], merchants = [] } = {}) {
  const s = normalize(raw).replace(/[،,.؟?!]/g, ' ').replace(/\s+/g, ' ').trim();
  const toks = s.split(' ');
  const out = { text: s };
  // amount: first number (digits or words)
  for (let i = 0; i < toks.length; i++) {
    const [v, n] = wordsToNumber(toks.slice(i));
    if (v !== null && v > 0) { out.amount = v; out._amountAt = [i, i + n]; break; }
  }
  const low = strip(s);
  // type
  if (/(حولت|حوّلت|تحويل|نقلت)/.test(low)) out.type = 'transfer';
  else if (/(سلفت|اديت .* سلف|اقرضت|قرضت)/.test(low)) out.type = 'lend';
  else if (/(اتسلفت|استلفت|اقترضت|خدت سلف)/.test(low)) out.type = 'borrow';
  else if (/(رجعلي|رجع لي|سددلي|سدد لي|دفعلي|رد لي|ردلي)/.test(low)) out.type = 'repay_in';
  else if (/(رجعت ل|سددت ل|رديت ل|سددت)/.test(low)) out.type = 'repay_out';
  else if (/(قبضت|استلمت|جالي|دخلي|دخل لي|مرتب|كسبت|ربحت)/.test(low)) out.type = 'income';
  else out.type = 'expense';

  // wallets: match words to wallet names (or "بنك" / "كاش" to the wallet type); "ل.. / على / الى" marks the destination
  const ws = wallets.filter((w) => !w.archived);
  const TYPE_WORDS = { 'بنك': 'bank', 'كاش': 'cash', 'نقدي': 'cash', 'الكاش': 'cash', 'كارت': 'credit_card', 'الكارت': 'credit_card', 'فيزا': 'credit_card', 'محفظه': 'ewallet' };
  const variants = (w) => { const v = new Set([w]); for (const p of ['لل', 'ال', 'ل', 'ب', 'و', 'وال', 'بال', 'فال']) if (w.startsWith(p) && w.length - p.length >= 2) v.add(w.slice(p.length)); return [...v]; };
  const hits = [];
  const ltoks = toks.map(strip);
  ltoks.forEach((tk, i) => {
    const vs = variants(tk);
    let w = ws.find((x) => strip(x.name).split(/\s+/).some((nt) => nt.length >= 2 && vs.some((v) => v === nt || v === nt.replace(/^ال/, ''))));
    if (!w) { const ty = vs.map((v) => TYPE_WORDS[v]).find(Boolean); if (ty) w = ws.find((x) => x.type === ty); }
    if (!w || hits.some((h) => h.w.id === w.id)) return;
    const dest = /^ل/.test(tk) && !/^لل?$/.test(tk) ? !tk.startsWith('ال') : false;
    hits.push({ w, dest: dest || ['الي', 'علي', 'في', 'ل'].includes(ltoks[i - 1]) });
  });
  if (out.type === 'transfer') {
    const src = hits.find((h) => !h.dest) || hits[0];
    const dst = hits.find((h) => h !== src && h.dest) || hits.find((h) => h !== src);
    if (src) out.wallet_id = src.w.id;
    if (dst) out.to_wallet_id = dst.w.id;
  } else if (hits[0]) out.wallet_id = hits[0].w.id;
  if (['lend', 'borrow', 'repay_in', 'repay_out'].includes(out.type)) { const p = findByName(people, s); if (p) out.person_id = p.id; }
  const m = findByName(merchants, s);
  if (m) { out.merchant_id = m.id; if (m.category_id) out.category_id = m.category_id; }
  if (['expense', 'income'].includes(out.type) && !out.category_id) {
    const kind = out.type;
    const c = findByName(categories.filter((x) => x.kind === kind || x.kind === 'both'), s);
    if (c) out.category_id = c.id;
  }
  if (/امبارح|إمبارح|البارحه/.test(low)) { const d = new Date(Date.now() - 86400000 + 2 * 3600000); out.date = d.toISOString().slice(0, 10); }
  out.notes = s;
  return out;
}
