import React, { useEffect, useRef, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, ftime, todayStr } from '../util';
import { Modal, Empty, Seg } from './ui';
import ShareBar from './ShareBar';

// Invoice for investment / savings transactions, e.g. to send to a partner.
const KIND = {
  investment: {
    key: 'investment_id', list: 'investments',
    label: (x) => ({ invest_in: t('ai_capital_in'), invest_out: t('ai_capital_out'), income: t('ai_income'), expense: t('ai_expense') })[x.type] || t('t_' + x.type),
    sign: (x) => ({ invest_in: 1, invest_out: -1, income: 1, expense: -1 })[x.type] || 0,
  },
  savings: {
    key: 'savings_id', list: 'savings',
    label: (x) => ({ save_in: t('ai_deposit'), save_out: t('ai_withdraw'), income: t('ai_return') })[x.type] || t('t_' + x.type),
    sign: (x) => ({ save_in: 1, save_out: -1, income: 1 })[x.type] || 0,
  },
};
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

export default function AssetInvoiceModal({ kind, id, ids, onClose }) {
  const { data, maps, toastError } = useApp();
  const K = KIND[kind];
  const item = (data[K.list] || []).find((x) => x.id === id);
  const lsKey = `ww_partner_${kind}_${id}`;
  const saved = lsGet(lsKey) || {};
  const [to, setTo] = useState(saved.to || '');
  const [phone, setPhone] = useState(saved.phone || '');
  const [share, setShare] = useState(saved.share ?? '');
  const [note, setNote] = useState('');
  const [txs, setTxs] = useState(null);
  const [all, setAll] = useState([]);
  const ref = useRef(null);
  const [layout, setLayoutS] = useState(() => { try { return localStorage.getItem('ww_inv_layout') || 'wide'; } catch { return 'wide'; } });
  const setLayout = (v) => { setLayoutS(v); try { localStorage.setItem('ww_inv_layout', v); } catch { /* ignore */ } };
  useEffect(() => {
    api.get('/transactions' + qs({ [K.key]: id, limit: 5000, order: 'asc' }))
      .then((r) => { const srt = r.items.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id)); setAll(srt); setTxs(srt.filter((x) => ids.includes(x.id))); })
      .catch(toastError);
  }, [kind, id, ids.join(',')]); // eslint-disable-line
  useEffect(() => { lsSet(lsKey, { to, phone, share }); }, [to, phone, share]); // eslint-disable-line
  if (!item) return null;
  const owner = (data.settings.invoice_name || '').trim() || t('app_name');
  const amt = (x) => Number(x.amount) * Number(x.rate || 1);
  const sums = {};
  for (const x of txs || []) { const l = K.label(x); sums[l] = (sums[l] || 0) + amt(x) * (K.sign(x) || 1); }
  const net = (txs || []).reduce((a, x) => a + amt(x) * K.sign(x), 0);
  const pct = Number(share) > 0 ? Number(share) : null;
  const value = kind === 'investment' ? Number(item.current_value || 0) : Number(item.value || 0);
  const capital = kind === 'investment' ? Number(item.capital || 0) : null;
  const first = txs?.[0], last = txs?.[txs.length - 1];
  const idx = (x) => all.findIndex((y) => y.id === x?.id);
  const balUpTo = (n) => all.slice(0, n).reduce((a, x) => a + amt(x) * K.sign(x), 0);
  const prevBal = first ? balUpTo(idx(first)) : 0;
  const afterBal = last ? balUpTo(idx(last) + 1) : 0;
  const fileName = `${t('invoice')}-${item.name}-${todayStr()}`;
  const fmtS = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v))}`;
  const waText = (() => {
    if (!txs) return '';
    const L = [`🧾 ${t('invoice')} · ${owner}${to ? ' → ' + to : ''}`, `${kind === 'investment' ? t('investment') : t('saving_vault')}: ${item.name} · ${fdate(todayStr())}`, ''];
    L.push(`${t('inv_prev')}: ${money(prevBal)}`, '');
    txs.forEach((x, i) => { const d = [x.notes, x.wallet_id && maps.wallets[x.wallet_id]?.name].filter(Boolean).join(' · '); L.push(`${i + 1}) ${fdate(x.date)} · ${K.label(x)}${d ? ' · ' + d : ''}: ${fmtS(amt(x) * (K.sign(x) || 1))}`); });
    L.push('');
    for (const [l, v] of Object.entries(sums)) L.push(`${l}: ${fmtS(v)}`);
    L.push(`${t('ai_net')}: ${fmtS(net)}`, `${t('inv_balance_now')}: ${money(afterBal)}`);
    if (pct) L.push(`${t('ai_partner_share')} (${pct}%): ${money((net * pct) / 100)}`);
    if (capital !== null) L.push(`${t('capital')}: ${money(capital)}`);
    L.push(`${t('current_value')}: ${money(value)}${pct ? ` · ${t('ai_partner_share')}: ${money((value * pct) / 100)}` : ''}`);
    if (note) L.push('', note);
    return L.join('\n');
  })();
  const sv = (v) => <span className={`num ${v > 0 ? 'inv-pos' : v < 0 ? 'inv-neg' : ''}`}>{v > 0 ? '+' : v < 0 ? '−' : ''}{money(Math.abs(v))}</span>;
  return (
    <Modal wide title={`🧾 ${t('invoice')} · ${item.name}`} onClose={onClose} footer={<ShareBar docRef={ref} width={layout === 'compact' ? 520 : 760} fileName={fileName} phone={phone} text={waText} disabled={!txs?.length} print={false} />}>
      <div className="grid g2 keep">
        <label className="field"><span>{t('ai_to')}</span><input className="input" value={to} placeholder={t('ai_partner')} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="field"><span>{t('phone')}</span><input className="input" type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label className="field"><span>{t('ai_partner_share')} %</span><input className="input" type="number" value={share} onChange={(e) => setShare(e.target.value)} /></label>
        <label className="field"><span>{t('inv_note')}</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div className="row wrap" style={{ gap: 8, margin: '8px 0' }}><span className="small muted">{t('inv_layout')}</span><Seg value={layout} onChange={setLayout} options={[{ value: 'wide', label: t('inv_wide') }, { value: 'compact', label: t('inv_compact') }]} /></div>
      {!txs ? <Empty text={t('loading')} /> : !txs.length ? <Empty /> : (
        <div className="inv-scroll">
          <div className={`invoice${layout === 'compact' ? ' compact' : ''}`} ref={ref} dir={document.dir}>
            <div className="inv-head">
              <div><div className="inv-title">{t('invoice')}</div><div className="inv-muted">{kind === 'investment' ? t('investment') : t('saving_vault')}: {item.name}</div></div>
              <div style={{ textAlign: 'end' }}><div className="inv-owner">{owner}</div><div className="inv-muted">{fdate(todayStr())}</div></div>
            </div>
            <div className="inv-party">
              <div><div className="inv-muted">{t('inv_to')}</div><b>{to || '—'}</b>{phone && <div className="inv-muted" dir="ltr">{phone}</div>}</div>
              <div style={{ textAlign: 'end' }}><div className="inv-muted">{t('period')}</div><b>{fdate(first.date)}{first.date !== last.date ? ` – ${fdate(last.date)}` : ''}</b></div>
            </div>
            <table className="inv-tbl">
              <thead><tr><th>#</th><th>{t('date')}</th><th>{t('details')}</th><th style={{ textAlign: 'end' }}>{t('amount')}</th></tr></thead>
              <tbody>
                {txs.map((x, i) => {
                  const desc = [x.notes, maps.categories[x.category_id]?.name, x.wallet_id && maps.wallets[x.wallet_id]?.name].filter(Boolean).join(' · ');
                  return (
                    <tr key={x.id}>
                      <td className="inv-muted">{i + 1}</td>
                      <td className="inv-nowrap">{fdate(x.date)}{x.time && <div className="inv-muted">{ftime(x.time)}</div>}</td>
                      <td><b>{K.label(x)}</b>{desc && <div className="inv-muted">{desc}</div>}{x.reference_no && <div className="inv-muted"># {x.reference_no}</div>}</td>
                      <td style={{ textAlign: 'end' }} className="inv-nowrap">{sv(amt(x) * (K.sign(x) || 1))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="inv-sum">
              <div><span>{t('inv_prev')}</span><span className="num">{money(prevBal)}</span></div>
              {Object.entries(sums).map(([l, v]) => <div key={l}><span>{l}</span><span>{sv(v)}</span></div>)}
              <div><span>{t('ai_net')}</span><span>{sv(net)}</span></div>
              <div className="inv-grand"><span>{t('inv_balance_now')}</span><span><b className="num">{money(afterBal)}</b></span></div>
              {pct && <div><span>{t('ai_partner_share')} ({pct}%)</span><span><b className="num">{money((net * pct) / 100)}</b></span></div>}
              {capital !== null && <div><span>{t('capital')}</span><span className="num">{money(capital)}</span></div>}
              <div><span>{t('current_value')}</span><span><b className="num">{money(value)}</b>{pct && <small>{t('ai_partner_share')}: {money((value * pct) / 100)}</small>}</span></div>
            </div>
            {note && <div className="inv-note">{note}</div>}
          </div>
        </div>
      )}
    </Modal>
  );
}
