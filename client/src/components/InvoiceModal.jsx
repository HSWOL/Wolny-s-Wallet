import React, { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, ftime } from '../util';
import { Modal, Empty } from './ui';

// Effect of a transaction on the balance with its person (> 0: they owe me more).
export function personDelta(tx) {
  const amt = Number(tx.amount) * Number(tx.rate || 1);
  const fee = Number(tx.fee || 0) * Number(tx.rate || 1);
  const feeToPerson = ['lend', 'borrow', 'repay_in', 'repay_out'].includes(tx.type) && tx.fee_mode !== 'wallet' ? fee : 0;
  switch (tx.type) {
    case 'lend': case 'repay_out': return amt + feeToPerson;
    case 'borrow': case 'repay_in': return -amt + feeToPerson;
    case 'income': return tx.income_target === 'receivable' ? amt : 0;
    default: return 0;
  }
}

const chrono = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : (a.time || '') > (b.time || '') ? 1 : a.id - b.id);
const r2 = (v) => Math.round(v * 100) / 100;

function waPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('01') && d.length === 11) d = '2' + d; // Egyptian mobile
  return d;
}

export default function InvoiceModal({ personId, ids, onClose }) {
  const { data, maps, saveSettings, toast, toastError } = useApp();
  const [txs, setTxs] = useState(null);
  const [all, setAll] = useState(null);
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState(data.settings.invoice_name || '');
  const [note, setNote] = useState('');
  const ref = useRef(null);
  const person = maps.people[personId];

  useEffect(() => {
    api.get('/transactions' + qs({ person_id: personId, limit: 5000, sort: 'date', order: 'asc' }))
      .then((r) => { setAll(r.items.slice().sort(chrono)); setTxs(r.items.filter((x) => ids.includes(x.id)).sort(chrono)); })
      .catch(toastError);
  }, [personId, ids.join(',')]); // eslint-disable-line

  if (!person) return null;
  const first = txs?.[0], last = txs?.[txs.length - 1];
  const prev = first ? Number(first.person_balance_before ?? 0) : 0;
  const total = r2((txs || []).reduce((a, x) => a + personDelta(x), 0));
  const afterLast = last ? Number(last.person_balance_after ?? prev + total) : prev;
  const others = r2(afterLast - prev - total); // unselected transactions in between
  const current = all && all.length ? Number(all[all.length - 1].person_balance_after ?? afterLast) : afterLast;
  const invNo = `INV-${personId}-${(last?.date || '').replace(/-/g, '').slice(2)}-${String(txs?.length || 0).padStart(2, '0')}${last?.id || ''}`;
  const owner = from.trim() || t('app_name');

  const dueText = (v) => Math.abs(v) < 0.005 ? t('settled') : v > 0 ? `${t('due_from')} ${person.name}` : `${t('due_to')} ${person.name}`;
  const typeText = (x) => {
    const d = personDelta(x);
    if (x.type === 'income') return t('inv_receivable');
    return d >= 0 ? t('inv_paid_to') : t('inv_received_from');
  };

  const render = async () => {
    const { toPng } = await import('html-to-image');
    // render an off-screen copy at a fixed document width, so phones get the same invoice as desktop
    const holder = document.createElement('div');
    holder.style.cssText = 'position:fixed;left:-10000px;top:0;width:760px;';
    const clone = ref.current.cloneNode(true);
    clone.style.cssText = 'width:760px;max-width:none;padding:28px;font-size:14px;margin:0;';
    holder.appendChild(clone);
    document.body.appendChild(holder);
    try {
      await new Promise((r) => requestAnimationFrame(r));
      return await toPng(clone, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true, width: 760, height: clone.scrollHeight });
    } finally { holder.remove(); }
  };
  const fileName = `${t('invoice')}-${person.name}-${last?.date || ''}`.replace(/[\\/:*?"<>|\s]+/g, '-');
  const toFile = async (kind) => {
    const png = await render();
    if (kind === 'png') {
      const blob = await (await fetch(png)).blob();
      return new File([blob], fileName + '.png', { type: 'image/png' });
    }
    const { jsPDF } = await import('jspdf');
    const img = new Image(); img.src = png; await img.decode();
    const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
    const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    const m = 24, w = pw - m * 2, h = (img.height * w) / img.width;
    let y = 0;
    while (y < h) {
      if (y > 0) pdf.addPage();
      pdf.addImage(png, 'PNG', m, m - y, w, h);
      y += ph - m * 2;
    }
    return new File([pdf.output('blob')], fileName + '.pdf', { type: 'application/pdf' });
  };
  const download = (file) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const summaryText = () => `${t('invoice')} ${owner} → ${person.name}\n${t('inv_total')}: ${money(Math.abs(total))}\n${t('inv_balance_now')}: ${money(Math.abs(afterLast))} (${dueText(afterLast)})`;

  const share = async (kind) => {
    setBusy(true);
    try {
      if (from !== (data.settings.invoice_name || '')) saveSettings({ invoice_name: from });
      const file = await toFile(kind);
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: file.name, text: summaryText() });
      } else {
        download(file);
        const ph = waPhone(person.phone);
        window.open(`https://wa.me/${ph}?text=${encodeURIComponent(summaryText())}`, '_blank', 'noopener');
        toast(t('inv_attach_hint'));
      }
    } catch (e) { if (e?.name !== 'AbortError') toastError(e); } finally { setBusy(false); }
  };
  const save = async (kind) => {
    setBusy(true);
    try { if (from !== (data.settings.invoice_name || '')) saveSettings({ invoice_name: from }); download(await toFile(kind)); } catch (e) { toastError(e); } finally { setBusy(false); }
  };

  const amt = (v) => <span className={`num ${v > 0 ? 'inv-pos' : v < 0 ? 'inv-neg' : ''}`}>{v > 0 ? '+' : v < 0 ? '−' : ''}{money(Math.abs(v))}</span>;

  return (
    <Modal wide title={`🧾 ${t('invoice')} · ${person.name}`} onClose={onClose} footer={<>
      <button className="btn" disabled={busy || !txs?.length} onClick={() => save('pdf')}>⬇ PDF</button>
      <button className="btn" disabled={busy || !txs?.length} onClick={() => save('png')}>⬇ {t('image')}</button>
      <button className="btn primary" disabled={busy || !txs?.length} onClick={() => share('png')}>🟢 {t('send_whatsapp')} ({t('image')})</button>
      <button className="btn primary" disabled={busy || !txs?.length} onClick={() => share('pdf')}>🟢 {t('send_whatsapp')} (PDF)</button>
    </>}>
      <div className="grid g2 keep">
        <label className="field"><span>{t('inv_from')}</span><input className="input" value={from} placeholder={t('app_name')} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="field"><span>{t('inv_note')}</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      {!txs ? <Empty text={t('loading')} /> : !txs.length ? <Empty /> : (
        <div className="inv-scroll">
          <div className="invoice" ref={ref} dir={document.dir}>
            <div className="inv-head">
              <div>
                <div className="inv-title">{t('invoice')}</div>
                <div className="inv-muted">{invNo}</div>
              </div>
              <div style={{ textAlign: 'end' }}>
                <div className="inv-owner">{owner}</div>
                <div className="inv-muted">{fdate(new Date().toISOString().slice(0, 10))}</div>
              </div>
            </div>
            <div className="inv-party">
              <div><div className="inv-muted">{t('inv_to')}</div><b>{person.name}</b>{person.phone && <div className="inv-muted" dir="ltr">{person.phone}</div>}</div>
              <div style={{ textAlign: 'end' }}><div className="inv-muted">{t('period')}</div><b>{fdate(first.date)}{first.date !== last.date ? ` – ${fdate(last.date)}` : ''}</b></div>
            </div>
            <table className="inv-tbl">
              <thead><tr><th>#</th><th>{t('date')}</th><th>{t('details')}</th><th style={{ textAlign: 'end' }}>{t('amount')}</th></tr></thead>
              <tbody>
                {txs.map((x, i) => {
                  const d = personDelta(x);
                  const desc = [x.notes, maps.categories[x.category_id]?.name].filter(Boolean).join(' · ');
                  return (
                    <React.Fragment key={x.id}>
                      <tr>
                        <td className="inv-muted">{i + 1}</td>
                        <td className="inv-nowrap">{fdate(x.date)}{x.time && <div className="inv-muted">{ftime(x.time)}</div>}</td>
                        <td>
                          <b>{typeText(x)}</b>{desc && <div>{desc}</div>}
                          {x.reference_no && <div className="inv-muted"># {x.reference_no}</div>}
                          {x.splits?.length > 0 && (
                            <div className="inv-splits">{x.splits.map((s) => (
                              <div key={s.id} className="inv-split"><span>• {s.label || maps.categories[s.category_id]?.name || t('split')}{s.wallet_id && maps.wallets[s.wallet_id] ? ` (${maps.wallets[s.wallet_id].name})` : ''}</span><span className="num">{money(Number(s.amount))}</span></div>
                            ))}</div>
                          )}
                        </td>
                        <td style={{ textAlign: 'end' }} className="inv-nowrap">{amt(d)}<div className="inv-muted">{t('balance_after')}: <span className="num">{money(Math.abs(Number(x.person_balance_after || 0)))}</span></div></td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            <div className="inv-sum">
              <div><span>{t('inv_prev')}</span><span><b className="num">{money(Math.abs(prev))}</b><small>{dueText(prev)}</small></span></div>
              <div><span>{t('inv_total')} ({txs.length})</span><span>{amt(total)}</span></div>
              {Math.abs(others) > 0.004 && <div><span>{t('inv_others')}</span><span>{amt(others)}</span></div>}
              <div className="inv-grand"><span>{t('inv_balance_now')}</span><span><b className="num">{money(Math.abs(afterLast))}</b><small>{dueText(afterLast)}</small></span></div>
              {Math.abs(current - afterLast) > 0.004 && <div><span>{t('inv_current')}</span><span><b className="num">{money(Math.abs(current))}</b><small>{dueText(current)}</small></span></div>}
            </div>
            {note && <div className="inv-note">{note}</div>}
            <div className="inv-foot">{t('inv_legend')}</div>
          </div>
        </div>
      )}
    </Modal>
  );
}
