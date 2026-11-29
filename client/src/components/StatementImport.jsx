import React, { useMemo, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, nowTimeStr } from '../util';
import { Modal, Field, Empty } from './ui';
import { txSign } from './TxList';

// Import a bank / card statement (Excel or CSV): match each line with what's already recorded
// in this wallet, add the missing ones in one go, and optionally mark the matched ones as reconciled.
const KW = {
  date: /date|تاريخ|يوم/i,
  desc: /desc|detail|narr|particular|merchant|remark|بيان|تفاصيل|وصف|الشرح|العملية|التاجر/i,
  debit: /debit|withdraw|dr\b|مدين|سحب|خصم|مسحوب|منصرف/i,
  credit: /credit|deposit|cr\b|دائن|إيداع|ايداع|مضاف|وارد/i,
  amount: /amount|value|المبلغ|قيمة|القيمه|القيمة/i,
};
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function toDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
  const s = String(v).trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) { let d = +m[1], mo = +m[2]; if (mo > 12 && d <= 12) [d, mo] = [mo, d]; const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; }
  m = s.match(/^(\d{1,2})[\s-]([A-Za-z]{3})[A-Za-z]*[\s-](\d{2,4})/);
  if (m && MON[m[2].toLowerCase()]) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${String(MON[m[2].toLowerCase()]).padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  const p = Date.parse(s);
  return isNaN(p) ? null : new Date(p).toISOString().slice(0, 10);
}
function toNum(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  let s = String(v).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[,\s٬]/g, '');
  let neg = /^\(.*\)$/.test(s) || /-$/.test(s) || /dr$/i.test(s);
  s = s.replace(/[()]/g, '').replace(/(cr|dr)$/i, '').replace(/-$/, '').replace(/[^\d.-]/g, '');
  if (s.startsWith('-')) { neg = true; s = s.slice(1); }
  const n = parseFloat(s);
  return isNaN(n) ? null : (neg ? -n : n);
}
const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

export default function StatementImport({ w, onClose }) {
  const { data, changed, toast, toastError } = useApp();
  const [grid, setGrid] = useState(null); // raw rows
  const [hdr, setHdr] = useState(0);
  const [map, setMap] = useState({});
  const [invert, setInvert] = useState(w.type === 'credit_card');
  const [existing, setExisting] = useState(null);
  const [pick, setPick] = useState({}); // idx -> {on, category_id}
  const [allCat, setAllCat] = useState('');
  const [markRec, setMarkRec] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = async (file) => {
    try {
      const XLSX = await import('@e965/xlsx');
      // CSV: keep every cell as text so dates like 05/11/2026 aren't read the American way
      const isCsv = /\.csv$/i.test(file.name) || /csv|text/.test(file.type);
      const wb = isCsv ? XLSX.read(await file.text(), { type: 'string', raw: true }) : XLSX.read(await file.arrayBuffer(), { cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }).filter((r) => r.some((c) => String(c).trim() !== ''));
      // header row: the first one (of the first 20) that names a date and an amount-ish column
      let h = 0;
      for (let i = 0; i < Math.min(20, rows.length); i++) { const txt = rows[i].map(String).join(' '); if (KW.date.test(txt) && (KW.amount.test(txt) || KW.debit.test(txt) || KW.credit.test(txt))) { h = i; break; } }
      const head = rows[h].map((c) => String(c));
      const find = (re, not) => head.findIndex((c, i) => re.test(c) && !(not || []).includes(i));
      const m = { date: find(KW.date), desc: find(KW.desc) };
      m.debit = find(KW.debit, [m.date, m.desc]); m.credit = find(KW.credit, [m.date, m.desc, m.debit]);
      m.amount = m.debit < 0 && m.credit < 0 ? find(KW.amount, [m.date, m.desc]) : -1;
      if (m.desc < 0) m.desc = head.findIndex((_, i) => ![m.date, m.debit, m.credit, m.amount].includes(i) && rows.slice(h + 1, h + 6).some((r) => typeof r[i] === 'string' && r[i].length > 3));
      setGrid(rows); setHdr(h); setMap(m); setPick({});
    } catch (e) { toastError(e); }
  };

  const lines = useMemo(() => {
    if (!grid) return [];
    const out = [];
    for (let i = hdr + 1; i < grid.length; i++) {
      const r = grid[i];
      const date = map.date >= 0 ? toDate(r[map.date]) : null;
      let amt = null;
      if (map.amount >= 0) { amt = toNum(r[map.amount]); if (amt !== null && invert) amt = -amt; }
      else { const d = map.debit >= 0 ? toNum(r[map.debit]) : null, c = map.credit >= 0 ? toNum(r[map.credit]) : null; if (d) amt = -Math.abs(d); else if (c) amt = Math.abs(c); }
      if (!date || !amt) continue;
      out.push({ idx: i, date, amount: Math.round(amt * 100) / 100, desc: map.desc >= 0 ? String(r[map.desc] || '').trim() : '' });
    }
    return out;
  }, [grid, hdr, map, invert]);

  const range = lines.length ? [lines.reduce((a, l) => (l.date < a ? l.date : a), '9999'), lines.reduce((a, l) => (l.date > a ? l.date : a), '0000')] : null;
  React.useEffect(() => {
    if (!range) return;
    const pad = (d, k) => new Date(Date.parse(d) + k * 86400000).toISOString().slice(0, 10);
    api.get('/transactions' + qs({ wallet_id: w.id, from: pad(range[0], -4), to: pad(range[1], 4), limit: 5000 })).then((r) => setExisting(r.items)).catch(toastError);
  }, [range?.[0], range?.[1]]); // eslint-disable-line

  const matched = useMemo(() => {
    if (!existing) return {};
    const used = new Set(), res = {};
    const days = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;
    for (const l of lines) {
      const cand = existing.filter((x) => !used.has(x.id) && Math.abs(Number(x.amount) - Math.abs(l.amount)) < 0.011 && Math.sign(txSign(x, w.id)) === Math.sign(l.amount) && days(x.date, l.date) <= 3)
        .sort((a, b) => days(a.date, l.date) - days(b.date, l.date));
      if (cand[0]) { used.add(cand[0].id); res[l.idx] = cand[0]; }
    }
    return res;
  }, [existing, lines]); // eslint-disable-line

  const merchantOf = (desc) => { const d = desc.toLowerCase(); return (data.merchants || []).filter((m) => m.name && d.includes(m.name.toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0] || null; };
  const fresh = lines.filter((l) => !matched[l.idx]);
  const isOn = (l) => pick[l.idx]?.on !== false;
  const catOf = (l) => pick[l.idx]?.category_id ?? (allCat ? Number(allCat) : merchantOf(l.desc)?.category_id ?? null);
  const chosen = fresh.filter(isOn);

  const save = async () => {
    setBusy(true);
    try {
      let n = 0; const newIds = [];
      for (const l of chosen) {
        const m = merchantOf(l.desc);
        const type = l.amount < 0 ? 'expense' : 'income';
        const row = await api.post('/transactions', { type, amount: Math.abs(l.amount), date: l.date, time: nowTimeStr(), wallet_id: w.id, category_id: catOf(l), merchant_id: m?.id || null, notes: l.desc.slice(0, 250), client_uid: `imp-${w.id}-${hash(l.date + '|' + l.amount + '|' + l.desc + '|' + l.idx)}` });
        if (row?.id) newIds.push(row.id);
        n++;
      }
      const ids = [...newIds, ...(markRec ? Object.values(matched).filter((x) => !x.reconciled).map((x) => x.id) : [])];
      if (ids.length) await api.post('/transactions/reconcile', { ids, value: 1 });
      toast(`${t('saved')} · ${n}`); await changed(); onClose();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };

  const head = grid ? grid[hdr].map((c, i) => ({ i, name: String(c || `#${i + 1}`) })) : [];
  const colSel = (k) => (
    <select className="input" value={map[k] ?? -1} onChange={(e) => setMap({ ...map, [k]: Number(e.target.value) })}>
      <option value={-1}>—</option>{head.map((h) => <option key={h.i} value={h.i}>{h.name}</option>)}
    </select>
  );
  const cats = data.categories;
  return (
    <Modal wide title={`📥 ${t('si_title')} · ${w.name}`} onClose={onClose} footer={grid && <>
      <label className="check" style={{ marginInlineEnd: 'auto' }}><input type="checkbox" checked={markRec} onChange={(e) => setMarkRec(e.target.checked)} />{t('si_mark_rec')}</label>
      <button className="btn" onClick={onClose}>{t('cancel')}</button>
      <button className="btn primary" disabled={busy || !chosen.length} onClick={save}>+ {t('si_add')} ({chosen.length})</button>
    </>}>
      {!grid ? (
        <div className="col" style={{ gap: 10 }}>
          <div className="small muted">{t('si_hint')}</div>
          <input type="file" className="input" accept=".xlsx,.xls,.csv,text/csv" onChange={(e) => e.target.files[0] && load(e.target.files[0])} />
        </div>
      ) : (
        <div className="col" style={{ gap: 12 }}>
          <div className="grid g3">
            <Field label={t('date')}>{colSel('date')}</Field>
            <Field label={t('si_desc')}>{colSel('desc')}</Field>
            {map.amount >= 0 || (map.debit < 0 && map.credit < 0) ? <Field label={t('amount')}>{colSel('amount')}</Field> : <><Field label={t('si_debit')}>{colSel('debit')}</Field><Field label={t('si_credit')}>{colSel('credit')}</Field></>}
          </div>
          {map.amount >= 0 && <label className="check"><input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} />{t('si_invert')}</label>}
          <div className="kpi-row">
            <div className="card stat"><span className="label">{t('si_lines')}</span><span className="value num">{lines.length}</span></div>
            <div className="card stat"><span className="label">✔ {t('si_found')}</span><span className="value num pos">{Object.keys(matched).length}</span></div>
            <div className="card stat"><span className="label">＋ {t('si_new')}</span><span className="value num warn">{fresh.length}</span></div>
          </div>
          {fresh.length > 0 && <Field label={t('si_cat_all')}><select className="input" value={allCat} onChange={(e) => setAllCat(e.target.value)}><option value="">{t('si_cat_auto')}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
          {!lines.length ? <Empty text={t('si_none')} /> : !existing ? <Empty text={t('loading')} /> : (
            <div className="rec-list" style={{ maxHeight: 460 }}>
              {lines.map((l) => {
                const mt = matched[l.idx];
                return (
                  <div key={l.idx} className={`rec-row${mt ? ' on' : ''}`} style={{ cursor: 'default' }}>
                    {mt ? <span title={t('si_found')}>✔</span> : <input type="checkbox" checked={isOn(l)} onChange={(e) => setPick({ ...pick, [l.idx]: { ...pick[l.idx], on: e.target.checked } })} />}
                    <span className="nowrap small">{fdate(l.date)}</span>
                    <span className="grow small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.desc || '—'}{mt && <span className="tiny muted"> · {t('si_found')}{mt.notes ? ` (${mt.notes.slice(0, 30)})` : ''}</span>}</span>
                    {!mt && <select className="input" style={{ width: 140, padding: '4px 6px' }} value={catOf(l) ?? ''} onChange={(e) => setPick({ ...pick, [l.idx]: { ...pick[l.idx], category_id: e.target.value ? Number(e.target.value) : null } })}>
                      <option value="">{t('uncategorized')}</option>{cats.filter((c) => c.kind === 'both' || c.kind === (l.amount < 0 ? 'expense' : 'income')).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>}
                    <b className={`num ${l.amount < 0 ? 'neg' : 'pos'}`}>{money(l.amount, w.currency)}</b>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
