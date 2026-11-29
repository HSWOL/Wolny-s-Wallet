// Daily snapshot PDF: every wallet's balance, every open debt, savings and investments.
const path = require('path');
const PDFDocument = require('pdfkit');
const L = require('./ledger');

const FONT = path.join(__dirname, 'fonts', 'Cairo_400Regular.ttf');
const FONT_B = path.join(__dirname, 'fonts', 'Cairo_700Bold.ttf');
const AR = /[؀-ۿ]/;

const TXT = {
  ar: {
    title: 'تقرير يومي', net: 'صافي الثروة', cash: 'فلوس المحافظ', recv: 'ليك عند الناس', pay: 'عليك للناس', savings: 'المدخرات', inv: 'الاستثمارات',
    wallets: 'المحافظ', wallet: 'المحفظة', balance: 'الرصيد', debts: 'المديونيات', person: 'الاسم', owes_you: 'ليك', you_owe: 'عليك', amount: 'المبلغ',
    vault: 'الوعاء', qty: 'الكمية', value: 'القيمة', pl: 'ربح/خسارة', investment: 'الاستثمار', capital: 'رأس المال', none: 'مفيش',
    total: 'الإجمالي', gram: 'جرام', generated: 'اتعمل تلقائيًا من', archived: 'مؤرشفة',
  },
  en: {
    title: 'Daily report', net: 'Net worth', cash: 'Wallets', recv: 'Owed to you', pay: 'You owe', savings: 'Savings', inv: 'Investments',
    wallets: 'Wallets', wallet: 'Wallet', balance: 'Balance', debts: 'Debts', person: 'Name', owes_you: 'Owes you', you_owe: 'You owe', amount: 'Amount',
    vault: 'Vault', qty: 'Quantity', value: 'Value', pl: 'P/L', investment: 'Investment', capital: 'Capital', none: 'None',
    total: 'Total', gram: 'g', generated: 'Generated automatically by', archived: 'archived',
  },
};

const fmt = (v, cur) => `${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${cur ? ' ' + cur : ''}`;

// pdfkit lays glyphs left-to-right; with the 'rtla' feature Arabic comes out right, so runs of
// digits/Latin are pre-reversed to read correctly after the whole line is mirrored.
function prep(s) {
  s = String(s ?? '');
  if (!AR.test(s)) return { text: s, rtl: false };
  return { text: s.replace(/[0-9A-Za-z.,:%+\-/@_#']+/g, (m) => [...m].reverse().join('')), rtl: true };
}

function buildReportPdf(ctx) {
  const s = ctx.settings;
  const lang = s.language === 'en' ? 'en' : 'ar';
  const T = TXT[lang];
  const rtl = lang === 'ar';
  const base = s.base_currency || 'EGP';
  const wb = L.walletBalances(ctx);
  const pb = L.personBalances(ctx);
  const inv = L.investmentStats(ctx);
  const ss = L.savingsStats(ctx);
  const nw = L.netWorth(ctx);

  const doc = new PDFDocument({ size: 'A4', margins: { top: 36, left: 36, right: 36, bottom: 8 }, info: { Title: `${T.title} ${L.today()}` } });
  doc.registerFont('r', FONT); doc.registerFont('b', FONT_B);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));

  const W = doc.page.width, M = 36, CW = W - M * 2;
  const put = (str, x, y, w, { bold = false, size = 10, align = null, color = '#0f172a' } = {}) => {
    const p = prep(str);
    doc.font(bold ? 'b' : 'r').fontSize(size).fillColor(color);
    doc.text(p.text, x, y, { width: w, align: align || (rtl ? 'right' : 'left'), lineBreak: false, ellipsis: true, features: p.rtl ? ['rtla'] : [] });
  };
  let y = M;
  const ensure = (h) => { if (y + h > doc.page.height - M - 20) { doc.addPage(); y = M; } };

  // header
  doc.rect(M, y, CW, 64).fill('#0f766e');
  put(s.invoice_name || "Wolny's Wallet", M + 14, y + 10, CW - 28, { bold: true, size: 18, color: '#ffffff' });
  put(`${T.title} · ${L.today()} · ${L.nowTime()}`, M + 14, y + 38, CW - 28, { size: 11, color: '#d1fae5' });
  y += 78;

  // summary boxes (2 rows x 3)
  const boxes = [[T.net, nw.net_worth], [T.cash, nw.cash], [T.savings, nw.savings], [T.recv, nw.receivables], [T.pay, nw.payables], [T.inv, nw.investments]];
  const bw = (CW - 16) / 3;
  boxes.forEach(([label, v], i) => {
    const col = rtl ? 2 - (i % 3) : i % 3, row = Math.floor(i / 3);
    const bx = M + col * (bw + 8), by = y + row * 58;
    doc.roundedRect(bx, by, bw, 50, 8).fillAndStroke('#f8fafc', '#e3e8ee');
    put(label, bx + 10, by + 6, bw - 20, { size: 9, color: '#64748b' });
    put(fmt(v, base), bx + 10, by + 22, bw - 20, { bold: true, size: 13, color: i === 4 ? '#dc2626' : i === 3 ? '#16a34a' : '#0f172a' });
  });
  y += 126;

  // generic table: cols = [{label, w (fraction), align}], rows = arrays of strings
  const table = (title, cols, rows, totalRow) => {
    ensure(60);
    put(title, M, y, CW, { bold: true, size: 13 });
    y += 22;
    const xs = []; let acc = 0;
    for (const c of cols) { const w = c.w * CW; xs.push({ x: rtl ? M + CW - acc - w : M + acc, w }); acc += w; }
    const line = (cells, { head = false, bold = false, fill = null, colors = [] } = {}) => {
      ensure(22);
      if (fill) doc.rect(M, y - 3, CW, 21).fill(fill);
      cells.forEach((c, i) => put(c, xs[i].x + 6, y, xs[i].w - 12, { bold: head || bold, size: head ? 9 : 10, color: head ? '#64748b' : colors[i] || '#0f172a', align: cols[i].num ? (rtl ? 'left' : 'right') : null }));
      y += 21;
      doc.moveTo(M, y - 3).lineTo(M + CW, y - 3).lineWidth(0.5).strokeColor('#e3e8ee').stroke();
    };
    line(cols.map((c) => c.label), { head: true });
    if (!rows.length) line([T.none, ...cols.slice(1).map(() => '')]);
    for (const r of rows) line(r.cells || r, { colors: r.colors || [] });
    if (totalRow) line(totalRow, { bold: true, fill: '#f1f5f9' });
    y += 14;
  };

  // wallets
  const ws = ctx.wallets.filter((w) => !w.archived || Math.abs(wb[w.id] || 0) > 0.004);
  table(T.wallets, [{ label: T.wallet, w: 0.6 }, { label: T.balance, w: 0.4, num: true }],
    ws.map((w) => ({ cells: [w.name + (w.archived ? ` (${T.archived})` : ''), fmt(wb[w.id], w.currency || base)], colors: ['', (wb[w.id] || 0) < 0 ? '#dc2626' : ''] })),
    [T.total, fmt(nw.cash, base)]);

  // debts
  const people = ctx.people.map((p) => ({ p, v: pb[p.id] || 0 })).filter((x) => Math.abs(x.v) > 0.004).sort((a, b) => b.v - a.v);
  table(T.debts, [{ label: T.person, w: 0.45 }, { label: '', w: 0.2 }, { label: T.amount, w: 0.35, num: true }],
    people.map(({ p, v }) => ({ cells: [p.name, v > 0 ? T.owes_you : T.you_owe, fmt(Math.abs(v), base)], colors: ['', v > 0 ? '#16a34a' : '#dc2626', v > 0 ? '#16a34a' : '#dc2626'] })),
    [`${T.recv} − ${T.pay}`, '', fmt(nw.receivables - nw.payables, base)]);

  // savings
  const sv = (ctx.savings || []).filter((x) => !x.archived || (ss[x.id]?.value || 0) > 0);
  if (sv.length) {
    table(T.savings, [{ label: T.vault, w: 0.4 }, { label: T.qty, w: 0.2, num: true }, { label: T.value, w: 0.22, num: true }, { label: T.pl, w: 0.18, num: true }],
      sv.map((x) => {
        const st = ss[x.id] || {};
        const qty = ['gold', 'silver'].includes(x.kind) ? `${st.quantity || 0} ${T.gram}` : x.kind === 'fx' ? fmt(st.quantity, x.currency) : '';
        return { cells: [x.name, qty, fmt(st.value), fmt(st.pl)], colors: ['', '', '', (st.pl || 0) < 0 ? '#dc2626' : '#16a34a'] };
      }), [T.total, '', fmt(nw.savings, base), '']);
  }

  // investments
  const iv = ctx.investments.filter((i) => i.status !== 'closed');
  if (iv.length) {
    table(T.inv, [{ label: T.investment, w: 0.5 }, { label: T.capital, w: 0.25, num: true }, { label: T.value, w: 0.25, num: true }],
      iv.map((i) => [i.name, fmt(inv[i.id]?.capital), fmt(inv[i.id]?.current_value)]), [T.total, '', fmt(nw.investments, base)]);
  }

  put(`${T.generated} Wolny's Wallet`, M, doc.page.height - M - 10, CW, { size: 8, color: '#94a3b8', align: 'center' });
  doc.end();
  return done;
}

module.exports = { buildReportPdf };
