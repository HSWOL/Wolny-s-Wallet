import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { fileToDataUrl, fdatetime, money, todayStr, nowTimeStr } from '../util';
import { Modal, Field, Seg, CategorySelect, EntitySelect, WalletSelect, Lightbox, NumInput } from './ui';
import InvoiceModal from './InvoiceModal';
import EntityForm from './EntityForm';
import ReturnPreview from './ReturnPreview';
import { FAV_FIELDS } from './Favorites';
import { enqueue, isNetErr, uid } from '../offline';
import { parseSms } from '../sms';
import { listen, parseVoice, voiceSupported } from '../voice';
import { feat } from '../features';

const MAIN = ['expense', 'income', 'transfer'];
const DEBT = ['lend', 'borrow', 'repay_in', 'repay_out'];
const INV = ['invest_in', 'invest_out'];
const SAVE = ['save_in', 'save_out'];
const SEND = ['expense', 'transfer', 'lend', 'repay_out', 'invest_in', 'save_in'];

const blank = () => ({
  type: 'expense', amount: '', date: todayStr(), wallet_id: null, to_wallet_id: null, to_amount: '', person_id: null, category_id: null,
  investment_id: null, income_target: 'wallet', fee: '', fee_mode: 'debt', funding_wallet_id: null, funding_fee: '', reference_no: '', notes: '',
  due_date: '', tag_ids: [], splits: [], recurring_id: null, payment_method_id: null, time: nowTimeStr(), savings_id: null, quantity: '',
  merchant_id: null, no_bonus: 0, card_months: 1, warranty_until: '', warranty_item: '',
});

export default function TxForm() {
  const { data, maps, version, txModal, closeTx, changed, toast, toastError, saveSettings } = useApp();
  const editing = txModal?.id;
  const [f, setF] = useState(null);
  const [orig, setOrig] = useState(null);
  const [useSplit, setUseSplit] = useState(false);
  const [useFunding, setUseFunding] = useState(false);
  const [part, setPart] = useState(null); // { mode: 'i_owe' | 'they_owe', paid, person_id }
  const [uploads, setUploads] = useState([]);
  const [busy, setBusy] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [more, setMore] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [newVault, setNewVault] = useState(false);
  const [newMerchant, setNewMerchant] = useState(false);
  const [fx, setFx] = useState(false);
  const [sms, setSms] = useState(null); // null | { text, res }
  const [voice, setVoice] = useState(null); // null | { on, text, res }
  const stopVoice = React.useRef(null);
  const F = (k) => feat(data.settings, k);

  useEffect(() => {
    if (!txModal) return;
    setUploads([]); setShowHistory(false);
    if (editing) {
      api.get('/transactions/' + editing).then((tx) => {
        setOrig(tx);
        setF({ ...blank(), ...tx, amount: String(tx.amount), fee: Number(tx.fee) ? String(tx.fee) : '', funding_fee: Number(tx.funding_fee) ? String(tx.funding_fee) : '', to_amount: tx.to_amount ?? '', quantity: Number(tx.quantity) ? String(Number(tx.quantity)) : '', due_date: tx.due_date || '', reference_no: tx.reference_no || '', notes: tx.notes || '', income_target: tx.income_target || 'wallet', fee_mode: tx.fee_mode || 'debt', splits: tx.splits.map((s) => ({ ...s, amount: String(s.amount) })) });
        setUseSplit(!!tx.is_split); setUseFunding(!!tx.funding_wallet_id);
        setMore(!!(tx.reference_no || tx.fee > 0 || tx.funding_wallet_id || tx.is_split || tx.attachment_list?.length || tx.tag_ids?.length));
      }).catch((e) => { toastError(e); closeTx(); });
    } else {
      const p = Object.fromEntries(Object.entries(txModal.prefill || {}).filter(([k, v]) => v !== undefined && k !== '_auto'));
      const auto = txModal.prefill?._auto;
      setTimeout(() => { if (auto === 'sms') setSms({ text: '' }); if (auto === 'voice') startVoice(); }, 50);
      const defWallet = data.wallets.find((w) => !w.archived)?.id || null;
      setOrig(null);
      setF({ ...blank(), wallet_id: defWallet, ...p, date: p.date || todayStr(), amount: p.amount ? String(p.amount) : '', client_uid: uid() });
      setUseSplit(false); setUseFunding(false); setPart(null); setFx(false); setSms(null); setVoice(null); setMore(!!p.reference_no);
    }
  }, [txModal]); // eslint-disable-line

  // balance with the selected person just before this transaction
  const [before, setBefore] = useState(null);
  const pid = f?.person_id, pdate = f?.date, ptime = f?.time;
  useEffect(() => {
    if (!pid) { setBefore(null); return; }
    let alive = true;
    api.get(`/people/${pid}/balance-before?` + new URLSearchParams({ date: pdate || '', time: ptime ? String(ptime).slice(0, 5) : '', exclude: editing || '' }))
      .then((r) => alive && setBefore(r.balance)).catch(() => alive && setBefore(null));
    return () => { alive = false; };
  }, [pid, pdate, ptime, editing, version]); // eslint-disable-line

  const set = (p) => setF((x) => ({ ...x, ...p }));
  const splitSum = useMemo(() => (f?.splits || []).reduce((a, s) => a + Number(s.amount || 0), 0), [f]);
  if (!txModal || !f) return null;

  const isDebt = DEBT.includes(f.type);
  const isInv = INV.includes(f.type);
  const isSave = SAVE.includes(f.type);
  const vault = isSave ? maps.savings?.[f.savings_id] : null;
  const hasQty = vault && ['gold', 'silver', 'fx'].includes(vault.kind);
  const needsWallet = !(f.type === 'income' && f.income_target !== 'wallet');
  const wallet = maps.wallets[f.wallet_id];
  const toWallet = maps.wallets[f.to_wallet_id];
  const cur = wallet?.currency || data.settings.base_currency;
  const canSplit = ['expense', 'income', 'lend', 'borrow', 'repay_in', 'repay_out'].includes(f.type);
  const canFee = ['transfer', 'lend', 'borrow', 'repay_in', 'repay_out', 'invest_in'].includes(f.type);
  const feeInMain = isSave && vault && ['gold', 'silver'].includes(vault.kind);
  const canFund = SEND.includes(f.type) && f.type !== 'transfer';

  const applyVoice = (text) => {
    const r = parseVoice(text, { wallets: data.wallets, categories: data.categories, people: data.people, merchants: data.merchants || [] });
    const patch = { type: r.type, notes: r.notes };
    for (const k of ['amount', 'wallet_id', 'to_wallet_id', 'person_id', 'category_id', 'merchant_id', 'date']) if (r[k] !== undefined && r[k] !== null) patch[k] = k === 'amount' ? String(r.amount) : r[k];
    setF((x) => ({ ...x, ...patch }));
    setVoice({ on: false, text, res: r });
  };
  const startVoice = () => {
    if (!voiceSupported()) { toast(t('voice_unsupported'), 'err'); return; }
    setVoice({ on: true, text: '' });
    try {
      stopVoice.current = listen({
        lang: data.settings.language === 'en' ? 'en-US' : 'ar-EG',
        onText: (txt) => setVoice((v) => ({ ...(v || {}), on: true, text: txt })),
        onEnd: (fin) => setVoice((v) => { const txt = fin || v?.text || ''; if (txt) setTimeout(() => applyVoice(txt), 0); return { ...(v || {}), on: false, text: txt }; }),
        onError: (e) => { setVoice((v) => ({ ...(v || {}), on: false, err: e })); if (e === 'not-allowed') toast(t('voice_denied'), 'err'); },
      });
    } catch (e) { setVoice(null); toastError(e); }
  };
  const addFiles = async (files) => {
    const list = [];
    for (const file of files) list.push(await fileToDataUrl(file));
    setUploads((u) => [...u, ...list]);
  };

  const submit = async () => {
    if (useSplit && Math.abs(splitSum - Number(f.amount)) > 0.009) return toast(t('split_sum_mismatch'), 'err');
    setBusy(true);
    try {
      const body = {
        ...f,
        splits: useSplit ? f.splits : [],
        funding_wallet_id: useFunding ? f.funding_wallet_id : null,
        funding_fee: useFunding ? f.funding_fee : 0,
        uploads,
      };
      delete body.attachment_list; delete body.history;
      if (!editing && part && part.mode === 'split' && f.type === 'expense') {
        const total = Number(f.amount || 0);
        const rows = (part.people || []).filter((r) => r.person_id && Number(r.amount) > 0);
        if (!rows.length) throw new Error(t('pd_need_person'));
        const others = rows.reduce((a, r) => a + Number(r.amount), 0);
        const mine = Math.round((total - others) * 100) / 100;
        if (mine < -0.009) throw new Error(t('pd_bad_amount'));
        const label = f.notes || maps.categories[f.category_id]?.name || t('t_expense');
        const list = [];
        if (mine > 0.009) list.push({ ...body, amount: mine, splits: [], notes: `${f.notes ? f.notes + ' · ' : ''}${t('bs_my_share')} ${money(mine)} / ${money(total)}`, client_uid: uid() });
        for (const r of rows) list.push({ type: 'lend', amount: Number(r.amount), date: f.date, time: f.time, wallet_id: f.wallet_id, person_id: r.person_id, notes: `${t('bs_note')} · ${label}`, tag_ids: f.tag_ids || [], client_uid: uid() });
        for (let i = 0; i < list.length; i++) {
          try { await api.post('/transactions', list[i]); }
          catch (e) { if (!isNetErr(e)) throw e; for (const b of list.slice(i)) enqueue(b); toast('📴 ' + t('saved_offline')); closeTx(); return; }
        }
        toast(t('saved')); closeTx(); changed(); return;
      }
      if (!editing && part && f.type === 'expense') {
        const total = Number(f.amount || 0), x = Number(part.paid || 0), rest = Math.round((total - x) * 100) / 100;
        if (!part.person_id) throw new Error(t('pd_need_person'));
        if (!(x >= 0) || !(rest > 0)) throw new Error(t('pd_bad_amount'));
        const pn = maps.people[part.person_id]?.name || '';
        const label = f.notes || maps.categories[f.category_id]?.name || t('t_expense');
        // i_owe: the whole thing is my expense, the part I didn't pay is money I owe them (borrowed into the wallet so it nets out)
        // they_owe: I paid it all; my share is the expense, the rest I lent them
        const exp = { ...body, amount: part.mode === 'i_owe' ? total : x, splits: [], client_uid: uid() };
        const debt = { type: part.mode === 'i_owe' ? 'borrow' : 'lend', amount: rest, date: f.date, time: f.time, wallet_id: f.wallet_id, person_id: part.person_id, notes: `${t('pd_note')} · ${label}${pn ? ' · ' + pn : ''}`, tag_ids: f.tag_ids || [], client_uid: uid() };
        const list = part.mode === 'they_owe' && !(x > 0) ? [debt] : [exp, debt];
        for (let i = 0; i < list.length; i++) {
          try { await api.post('/transactions', list[i]); }
          catch (e) { if (!isNetErr(e)) throw e; for (const b of list.slice(i)) enqueue(b); toast('📴 ' + t('saved_offline')); closeTx(); return; }
        }
        toast(t('saved')); closeTx(); changed(); return;
      }
      if (editing) await api.put('/transactions/' + editing, body);
      else {
        body.client_uid = f.client_uid || uid();
        const fxFee = fx && f.type === 'expense' && wallet?.type === 'credit_card' ? Math.round(Number(f.amount || 0) * Number(wallet.fx_fee_pct || 0)) / 100 : 0;
        const fxBody = fxFee > 0 ? { type: 'expense', amount: fxFee, date: f.date, time: f.time, wallet_id: f.wallet_id, category_id: f.category_id, merchant_id: f.merchant_id, no_bonus: 1, notes: `${t('cc_fx_fee_tx')} ${wallet.fx_fee_pct}%${f.notes ? ' · ' + f.notes : ''}`, client_uid: uid() } : null;
        if (fxBody) { try { await api.post('/transactions', fxBody); } catch (e) { if (!isNetErr(e)) throw e; enqueue(fxBody); } }
        try { await api.post('/transactions', body); }
        catch (e) {
          if (!isNetErr(e)) throw e;
          enqueue(body); toast('📴 ' + t('saved_offline')); closeTx(); return;
        }
      }
      toast(t('saved'));
      closeTx();
      changed();
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  const addFav = async () => {
    const def = maps.categories[f.category_id]?.name || maps.people[f.person_id]?.name || maps.savings?.[f.savings_id]?.name || f.notes || t('t_' + f.type);
    const name = window.prompt(t('fav_name'), def);
    if (!name) return;
    const fav = { id: Date.now(), name: name.slice(0, 40) };
    for (const k of FAV_FIELDS) if (f[k] !== undefined && f[k] !== null && f[k] !== '' && !(Array.isArray(f[k]) && !f[k].length)) fav[k] = f[k];
    try { await saveSettings({ favorites: [...(data.settings.favorites || []), fav] }); toast('⭐ ' + t('fav_added')); } catch (e) { toastError(e); }
  };
  const remove = async () => {
    try { await api.del('/transactions/' + editing); undoToast('transactions', Number(editing)); closeTx(); changed(); } catch (e) { toastError(e); }
  };
  const removeAttachment = async (id) => {
    if (!window.confirm(t('confirm_delete'))) return;
    await api.del('/attachments/' + id);
    setOrig((o) => ({ ...o, attachment_list: o.attachment_list.filter((a) => a.id !== id) }));
    changed();
  };

  const typeGroup = MAIN.includes(f.type) ? f.type : isDebt ? 'debt' : isSave ? 'save' : 'inv';
  const qtyLabel = !vault ? t('quantity') : vault.kind === 'fx' ? `${t('units_of')} ${vault.currency}` : t('grams');
  const unitPx = hasQty && Number(f.quantity) > 0 && Number(f.amount) > 0 ? Number(f.amount) / Number(f.quantity) : null;
  const mkt = vault ? Number(vault.unit_price || 0) : 0;

  return (
    <Modal title={editing ? t('edit') : t('add_tx')} onClose={closeTx} footer={<>
      {editing && <button className="btn danger" onClick={remove} style={{ marginInlineEnd: 'auto' }}>🗑 {t('delete')}</button>}
      {editing && orig?.person_id && <button className="btn" onClick={() => setInvoice(true)}>🧾 {t('invoice')}</button>}
      <button className="btn" title={t('add_favorite')} onClick={addFav}>⭐</button>
      <button className="btn" onClick={closeTx}>{t('cancel')}</button>
      <button className="btn primary" disabled={busy} onClick={submit}>{t('save')}</button>
    </>}>
      {!editing && (F('voice') || F('sms')) && sms === null && (
        <div className="row wrap" style={{ gap: 6 }}>
          {F('voice') && <button type="button" className={`btn sm ${voice?.on ? 'danger mic-on' : 'ghost'}`} onClick={() => (voice?.on ? stopVoice.current?.() : startVoice())}>🎤 {voice?.on ? t('voice_listening') : t('voice_btn')}</button>}
          {F('sms') && <button type="button" className="btn sm ghost" onClick={async () => { let text = ''; try { text = (await navigator.clipboard?.readText?.()) || ''; } catch { /* no permission */ } setSms({ text: /\d/.test(text) ? text : '' }); }}>📩 {t('sms_paste')}</button>}
        </div>
      )}
      {!editing && voice && (voice.text || voice.err) && (
        <div className="card soft small" style={{ padding: 10 }}>
          {voice.text ? <>🎤 «{voice.text}»</> : <span className="muted">{t('voice_none')}</span>}
          {voice.res && !voice.res.amount && <div className="tiny warn">⚠ {t('sms_no_amount')}</div>}
          {voice.res && <div className="tiny muted">{t('voice_check')}</div>}
        </div>
      )}
      {!editing && sms !== null && (
          <div className="card soft col" style={{ padding: 10, gap: 8 }}>
            <textarea className="input" rows={3} placeholder={t('sms_placeholder')} value={sms.text} onChange={(e) => setSms({ ...sms, text: e.target.value })} />
            <div className="row wrap" style={{ gap: 6 }}>
              <button type="button" className="btn sm primary" disabled={!sms.text.trim()} onClick={() => {
                const r = parseSms(sms.text, { wallets: data.wallets, merchants: data.merchants || [], base: data.settings.base_currency });
                const w = maps.wallets[r.wallet_id || f.wallet_id];
                const wcur = w?.currency || data.settings.base_currency;
                const foreign = r.currency && r.currency !== wcur;
                const patch = { type: r.type };
                if (r.amount && !foreign) patch.amount = String(r.amount);
                if (r.wallet_id) patch.wallet_id = r.wallet_id;
                if (r.to_wallet_id) patch.to_wallet_id = r.to_wallet_id;
                if (r.date) patch.date = r.date;
                if (r.time) patch.time = r.time;
                if (r.merchant_id) { patch.merchant_id = r.merchant_id; const mc = maps.merchants?.[r.merchant_id]; if (mc?.category_id && !f.category_id) patch.category_id = mc.category_id; }
                const noteBits = [foreign ? `${r.currency} ${r.amount}` : '', !r.merchant_id && r.merchant ? r.merchant : ''].filter(Boolean);
                if (noteBits.length) patch.notes = [f.notes, ...noteBits].filter(Boolean).join(' · ');
                set(patch);
                if (foreign && w?.type === 'credit_card' && Number(w.fx_fee_pct) > 0) setFx(true);
                setSms({ ...sms, res: r, foreign });
              }}>🔍 {t('sms_parse')}</button>
              <button type="button" className="btn sm ghost" onClick={() => setSms(null)}>✕</button>
            </div>
            {sms.res && <div className="tiny muted">
              {sms.res.amount ? `${t('amount')}: ${sms.res.amount} ${sms.res.currency || ''}` : `⚠ ${t('sms_no_amount')}`}
              {sms.res.wallet_id ? ` · ${maps.wallets[sms.res.wallet_id]?.name}` : sms.res.last4 ? ` · ⚠ ${t('sms_no_wallet')} (${sms.res.last4})` : ''}
              {sms.foreign ? ` · ⚠ ${t('sms_foreign')}` : ''}
              {sms.res.merchant && !sms.res.merchant_id && <> · <button type="button" className="btn sm" onClick={() => setNewMerchant({ name: sms.res.merchant })}>+ {t('merchant_new')}: {sms.res.merchant}</button></>}
            </div>}
          </div>
        )}
      <Seg big value={typeGroup} onChange={(g) => set({ type: g === 'debt' ? 'lend' : g === 'inv' ? 'invest_in' : g === 'save' ? 'save_in' : g })} options={[
        { value: 'expense', label: t('t_expense') }, { value: 'income', label: t('t_income') }, { value: 'transfer', label: t('ts_transfer') },
        { value: 'debt', label: t('r_debts') }, { value: 'inv', label: t('investment') }, { value: 'save', label: t('t_group_save') },
      ]} />
      {isDebt && <>
        <Seg value={['lend', 'repay_out'].includes(f.type) ? 'lend' : 'borrow'} onChange={(type) => set({ type })} options={[{ value: 'lend', label: '↑ ' + t('d_out') }, { value: 'borrow', label: '↓ ' + t('d_in') }]} />
        <div className="small muted">{['lend', 'repay_out'].includes(f.type) ? t('d_out_hint') : t('d_in_hint')}</div>
      </>}
      {isInv && <Seg value={f.type} onChange={(type) => set({ type })} options={INV.map((x) => ({ value: x, label: t('t_' + x) }))} />}
      {isSave && <>
        <Seg value={f.type} onChange={(type) => set({ type })} options={[{ value: 'save_in', label: '🏦 ' + t('ts_save_in') }, { value: 'save_out', label: '🏧 ' + t('ts_save_out') }]} />
        <div className="grid g2 keep">
          <Field label={t('saving_vault')}>
            {(data.savings || []).length ? <EntitySelect items={data.savings.filter((x) => !x.archived || x.id === f.savings_id)} value={f.savings_id} onChange={(v) => set({ savings_id: v })} emptyLabel={t('pick')} />
              : <button type="button" className="btn" onClick={() => setNewVault(true)}>+ {t('add')} {t('saving_vault')}</button>}
          </Field>
          {hasQty && <Field label={qtyLabel}><NumInput value={f.quantity} onChange={(v) => set({ quantity: v })} /></Field>}
        </div>
        {vault && hasQty && mkt > 0 && (
          <div className="bal-box">
            <div><span className="muted small">{vault.kind === 'fx' ? t('market_price') : t('price_per_gram')} · {t('market_price')}</span><div className="num"><b>{money(mkt)}</b></div></div>
            {unitPx !== null ? <div><span className="muted small">{t('buy_price_hint')}</span><div className={`num ${f.type === 'save_in' ? (unitPx > mkt ? 'neg' : 'pos') : (unitPx < mkt ? 'neg' : 'pos')}`}><b>{money(unitPx)}</b></div></div>
              : Number(f.quantity) > 0 && <div><button type="button" className="btn sm" onClick={() => set({ amount: String(Math.round(Number(f.quantity) * mkt * 100) / 100) })}>= {money(Number(f.quantity) * mkt)}</button></div>}
          </div>
        )}
      </>}

      <div className={feeInMain ? 'grid g2 keep' : 'grid'}>
        <Field label={`${t('amount')} (${cur})`}><NumInput className="amt-input" value={f.amount} onChange={(v) => set({ amount: v })} autoFocus={!editing && !window.matchMedia('(pointer: coarse)').matches} /></Field>
        {feeInMain && <Field label={`${t('workmanship')} (${cur})`}><NumInput value={f.fee} onChange={(v) => set({ fee: v })} /></Field>}
      </div>
      <div className="grid g2 keep">
        <Field label={t('date')}><input type="date" className="input" value={f.date} onChange={(e) => set({ date: e.target.value })} /></Field>
        <Field label={t('time')}><input type="time" className="input" value={f.time ? String(f.time).slice(0, 5) : ''} onChange={(e) => set({ time: e.target.value })} /></Field>
      </div>
      {f.type === 'save_in' && vault && <ReturnPreview vault={vault} amount={f.amount} date={f.date} rate={f.rate} />}
      {!editing && f.type === 'expense' && (
        <div className="part-debt">
          <label className="check"><input type="checkbox" checked={!!part} onChange={(e) => setPart(e.target.checked ? { mode: 'i_owe', paid: '', person_id: null } : null)} />🤝 {t('pd_toggle')}</label>
          {part && part.mode === 'split' && (() => {
            const total = Number(f.amount || 0);
            const ppl = part.people || [];
            const others = ppl.reduce((a, r) => a + (Number(r.amount) || 0), 0);
            const mine = Math.round((total - others) * 100) / 100;
            const setRow = (i, p) => { const l = [...ppl]; l[i] = { ...l[i], ...p }; setPart({ ...part, people: l }); };
            const equal = () => { const k = ppl.length + 1; const each = Math.floor((total / k) * 100) / 100; setPart({ ...part, people: ppl.map((r) => ({ ...r, amount: String(each) })) }); };
            return <>
              <Seg value={part.mode} onChange={(mode) => setPart({ ...part, mode })} options={[{ value: 'i_owe', label: t('pd_i_owe') }, { value: 'they_owe', label: t('pd_they_owe') }, ...(F('bill_split') ? [{ value: 'split', label: t('bs_split') }] : [])]} />
              {ppl.map((r, i) => (
                <div key={i} className="row" style={{ gap: 6 }}>
                  <div style={{ flex: 2 }}><EntitySelect items={data.people} value={r.person_id} onChange={(v) => setRow(i, { person_id: v })} /></div>
                  <div style={{ flex: 1 }}><NumInput value={r.amount} onChange={(v) => setRow(i, { amount: v })} /></div>
                  <button type="button" className="btn sm ghost" onClick={() => setPart({ ...part, people: ppl.filter((_, j) => j !== i) })}>✕</button>
                </div>
              ))}
              <div className="row wrap" style={{ gap: 6 }}>
                <button type="button" className="btn sm" onClick={() => setPart({ ...part, people: [...ppl, { person_id: null, amount: '' }] })}>+ {t('person')}</button>
                {total > 0 && ppl.length > 0 && <button type="button" className="btn sm" onClick={equal}>➗ {t('bs_equal')} ({ppl.length + 1})</button>}
              </div>
              {total > 0 && <div className="small">{t('bs_total')} <b className="num">{money(total)}</b> · {t('bs_my_share')} <b className={`num ${mine < 0 ? 'neg' : ''}`}>{money(mine)}</b> · <span className="pos">{t('bs_others')}: <b className="num">{money(others)}</b></span></div>}
            </>;
          })()}
          {part && part.mode !== 'split' && (() => {
            const total = Number(f.amount || 0), x = Number(part.paid || 0), rest = Math.max(0, Math.round((total - x) * 100) / 100);
            const pn = maps.people[part.person_id]?.name || t('person');
            return <>
              <Seg value={part.mode} onChange={(mode) => setPart({ ...part, mode, people: part.people || [{ person_id: null, amount: '' }, { person_id: null, amount: '' }] })} options={[{ value: 'i_owe', label: t('pd_i_owe') }, { value: 'they_owe', label: t('pd_they_owe') }, ...(F('bill_split') ? [{ value: 'split', label: t('bs_split') }] : [])]} />
              <div className="grid g2 keep">
                <Field label={part.mode === 'i_owe' ? t('pd_paid_now') : t('pd_my_share')}><NumInput value={part.paid} onChange={(v) => setPart({ ...part, paid: v })} /></Field>
                <Field label={t('person')}><EntitySelect items={data.people} value={part.person_id} onChange={(v) => setPart({ ...part, person_id: v })} /></Field>
              </div>
              {total > 0 && <div className="small">{part.mode === 'i_owe'
                ? <>{t('pd_sum_i_owe_1')} <b className="num">{money(total)}</b> · {t('pd_sum_wallet')} <b className="num">{money(x)}</b> · <span className="neg">{t('you_owe')} {pn}: <b className="num">{money(rest)}</b></span></>
                : <>{t('pd_sum_they_1')} <b className="num">{money(total)}</b> · {t('pd_sum_expense')} <b className="num">{money(x)}</b> · <span className="pos">{t('they_owe')} {pn}: <b className="num">{money(rest)}</b></span></>}</div>}
            </>;
          })()}
        </div>
      )}

      {f.type === 'expense' && (F('warranty') || f.warranty_until) && (
        <div className="part-debt">
          <label className="check"><input type="checkbox" checked={!!f.warranty_until} onChange={(e) => { if (!e.target.checked) return set({ warranty_until: '', warranty_item: '' }); const d = new Date((f.date || todayStr()) + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1); set({ warranty_until: d.toISOString().slice(0, 10) }); }} />🛡️ {t('w_has_warranty')}</label>
          {f.warranty_until && (
            <div className="grid g2 keep">
              <Field label={t('w_item')}><input className="input" value={f.warranty_item || ''} placeholder={t('w_item_ph')} onChange={(e) => set({ warranty_item: e.target.value })} /></Field>
              <Field label={t('w_until')}>
                <div className="row" style={{ gap: 6 }}>
                  <select className="input" style={{ width: 'auto' }} value="" onChange={(e) => { const m = Number(e.target.value); if (!m) return; const d = new Date((f.date || todayStr()) + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + m); set({ warranty_until: d.toISOString().slice(0, 10) }); }}>
                    <option value="">{t('w_period')}</option>{[6, 12, 18, 24, 36, 60].map((m) => <option key={m} value={m}>{m} {t('months')}</option>)}
                  </select>
                  <input type="date" className="input" value={String(f.warranty_until).slice(0, 10)} onChange={(e) => set({ warranty_until: e.target.value })} />
                </div>
              </Field>
              <div className="tiny muted span-all">{t('w_hint')}</div>
            </div>
          )}
        </div>
      )}

      {f.type === 'income' && (
        <Field label={t('income_target')}>
          <Seg value={f.income_target} onChange={(v) => set({ income_target: v })} options={[{ value: 'wallet', label: t('target_wallet') }, { value: 'capital', label: t('target_capital') }, { value: 'receivable', label: t('target_receivable') }, ...((data.savings || []).length ? [{ value: 'savings', label: t('target_savings') }] : [])]} />
        </Field>
      )}
      {f.type === 'income' && (f.income_target === 'savings' || f.savings_id) && (data.savings || []).length > 0 && (
        <Field label={t('saving_vault')}><EntitySelect items={data.savings.filter((x) => !x.archived || x.id === f.savings_id)} value={f.savings_id} onChange={(v) => set({ savings_id: v })} emptyLabel={t('pick')} /></Field>
      )}

      <div className="grid g2 keep">
        {needsWallet && <Field label={f.type === 'transfer' ? t('from') : t('wallet')}><WalletSelect value={f.wallet_id} onChange={(v) => set({ wallet_id: v })} /></Field>}
        {needsWallet && SEND.includes(f.type) && data.payment_methods?.length > 0 && (
          <Field label={t('payment_method')}>
            <select className="input" value={f.payment_method_id || ''} onChange={(e) => set({ payment_method_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t('none')}</option>
              {data.payment_methods.filter((m) => m.active || m.id === f.payment_method_id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </Field>
        )}
        {f.type === 'transfer' && <Field label={t('to_wallet')}><WalletSelect value={f.to_wallet_id} onChange={(v) => set({ to_wallet_id: v })} exclude={f.wallet_id} /></Field>}
        {f.type === 'transfer' && toWallet && wallet && toWallet.currency !== wallet.currency && (
          <Field label={`${t('to_amount')} (${toWallet.currency})`}><NumInput value={f.to_amount} onChange={(v) => set({ to_amount: v })} /></Field>
        )}
        {['expense', 'income'].includes(f.type) && <Field label={t('category')}><CategorySelect kind={f.type} value={f.category_id} onChange={(v) => set({ category_id: v })} /></Field>}
        {['expense', 'income'].includes(f.type) && (F('merchants') || f.merchant_id) && (
          <Field label={t('merchant')}>
            <div className="row" style={{ gap: 6 }}>
              <EntitySelect items={(data.merchants || [])} value={f.merchant_id} emptyLabel={t('none')} onChange={(v) => { const m = maps.merchants?.[v]; set({ merchant_id: v, ...(m?.category_id && !f.category_id ? { category_id: m.category_id } : {}) }); }} />
              <button type="button" className="btn sm" title={t('merchant_new')} onClick={() => setNewMerchant(true)}>+</button>
            </div>
          </Field>
        )}
        {f.type === 'expense' && wallet?.type === 'credit_card' && F('credit_cards') && (
          <div className="span-all card soft" style={{ padding: 10 }}>
            <div className="row wrap" style={{ gap: 14, alignItems: 'center' }}>
              <span className="small">💳 {wallet.name}</span>
              {Number(wallet.bonus_per) > 0 && <label className="check"><input type="checkbox" checked={!!f.no_bonus} onChange={(e) => set({ no_bonus: e.target.checked ? 1 : 0 })} />{t('cc_no_bonus')}</label>}
              <label className="row small" style={{ gap: 6 }}>{t('cc_installments')}
                <select className="input" style={{ width: 'auto' }} value={f.card_months || 1} onChange={(e) => set({ card_months: Number(e.target.value) })}>
                  {[1, 3, 6, 9, 12, 18, 24, 36, 48, 60].map((n) => <option key={n} value={n}>{n === 1 ? t('cc_one_pay') : `${n} ${t('months')}`}</option>)}
                </select>
              </label>
              {!editing && Number(wallet.fx_fee_pct) > 0 && <label className="check"><input type="checkbox" checked={fx} onChange={(e) => setFx(e.target.checked)} />🌍 {t('cc_foreign')} (+{wallet.fx_fee_pct}%)</label>}
            </div>
            {f.card_months > 1 && Number(f.amount) > 0 && <div className="tiny muted" style={{ marginTop: 6 }}>{t('cc_inst_hint')}: {money(Math.round((Number(f.amount) / f.card_months) * 100) / 100, cur)} × {f.card_months}</div>}
            {fx && Number(f.amount) > 0 && <div className="tiny muted" style={{ marginTop: 6 }}>{t('cc_fx_fee_tx')}: {money(Math.round(Number(f.amount) * Number(wallet.fx_fee_pct)) / 100, cur)}</div>}
            {Number(wallet.bonus_per) > 0 && !f.no_bonus && Number(f.amount) >= Number(wallet.bonus_per) && <div className="tiny pos" style={{ marginTop: 6 }}>🎁 +{money(Math.floor(Number(f.amount) / Number(wallet.bonus_per)) * Number(wallet.bonus_value || 0), cur)}</div>}
          </div>
        )}
        {(isDebt || (f.type === 'income' && f.income_target === 'receivable')) && <Field label={t('person')}><EntitySelect items={data.people} value={f.person_id} onChange={(v) => set({ person_id: v })} /></Field>}
        {f.person_id && before !== null && (isDebt || f.income_target === 'receivable') && (() => {
          const amt = Number(f.amount || 0) * (Number(f.rate) || 1);
          const feeToPerson = isDebt && Number(f.fee) > 0 && f.fee_mode !== 'wallet' ? Number(f.fee) : 0;
          const delta = (['lend', 'repay_out'].includes(f.type) || f.type === 'income' ? amt : -amt) + feeToPerson;
          const after = Math.round((before + delta) * 100) / 100;
          const show = (v) => Math.abs(v) < 0.005 ? <span className="muted">{t('settled')}</span> : <span className={v > 0 ? 'pos' : 'neg'}><b className="num">{money(Math.abs(v))}</b> {v > 0 ? t('owes_you_short') : t('you_owe_short')}</span>;
          return (
            <div className="bal-box span-all">
              <div><span className="muted small">{t('balance_before')}</span><div>{show(before)}</div></div>
              {amt > 0 && <div><span className="muted small">{t('balance_after_this')}</span><div>{show(after)}</div></div>}
            </div>
          );
        })()}
        {(isInv || f.type === 'income' || f.type === 'expense') && (
          <Field label={t('investment') + (isInv || f.income_target === 'capital' ? '' : ` (${t('none')}?)`)}>
            <EntitySelect items={data.investments.filter((i) => i.status !== 'closed' || i.id === f.investment_id)} value={f.investment_id} onChange={(v) => set({ investment_id: v })} emptyLabel={isInv ? t('pick') : t('none')} />
          </Field>
        )}
        {['lend', 'borrow'].includes(f.type) && <Field label={t('due_date')}><input type="date" className="input" value={f.due_date} onChange={(e) => set({ due_date: e.target.value })} /></Field>}
      </div>
      {f.type === 'income' && f.investment_id && f.income_target === 'wallet' && <div className="notice small">💡 {t('target_capital')}? {t('income_target')} ↑</div>}

      <Field label={t('notes')}><textarea className="input" rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>

      {data.tags.length > 0 && (
        <Field label={t('tags')}>
          <div className="chips">
            {data.tags.map((tg) => {
              const on = f.tag_ids.includes(tg.id);
              return <span key={tg.id} className={`chip btnlike ${on ? 'on' : ''}`} onClick={() => set({ tag_ids: on ? f.tag_ids.filter((x) => x !== tg.id) : [...f.tag_ids, tg.id] })}><span className="dot" style={{ background: tg.color || 'var(--accent)' }} />{tg.name}</span>;
            })}
          </div>
        </Field>
      )}

      <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(!more)}>{more ? '▾' : '▸'} {t('advanced')}</button>
      {more && (
        <div className="col" style={{ gap: 14 }}>
          <div className="grid g2 keep">
            <Field label={t('reference_no')}><input className="input" value={f.reference_no} onChange={(e) => set({ reference_no: e.target.value })} /></Field>
            {(canFee || (isSave && !feeInMain)) && <Field label={`${t('fee')} (${cur})`}><NumInput value={f.fee} onChange={(v) => set({ fee: v })} /></Field>}
          </div>
          {canFee && Number(f.fee) > 0 && isDebt && (
            <Field label={t('fee_mode')}><Seg value={f.fee_mode} onChange={(v) => set({ fee_mode: v })} options={[{ value: 'debt', label: t('fee_debt') }, { value: 'wallet', label: t('fee_wallet') }]} /></Field>
          )}

          {canFund && needsWallet && (
            <div className="card flat" style={{ padding: 12 }}>
              <label className="check"><input type="checkbox" checked={useFunding} onChange={(e) => setUseFunding(e.target.checked)} />{t('funding')}</label>
              {useFunding && (
                <div className="col" style={{ marginTop: 10 }}>
                  <div className="small muted">{t('funding_hint')}</div>
                  <div className="grid g2">
                    <Field label={t('funding_wallet')}><WalletSelect value={f.funding_wallet_id} onChange={(v) => set({ funding_wallet_id: v })} exclude={f.wallet_id} /></Field>
                    <Field label={t('funding_fee')}><NumInput value={f.funding_fee} onChange={(v) => set({ funding_fee: v })} /></Field>
                  </div>
                </div>
              )}
            </div>
          )}

          {canSplit && (
            <div className="card flat" style={{ padding: 12 }}>
              <label className="check"><input type="checkbox" checked={useSplit} onChange={(e) => { setUseSplit(e.target.checked); if (e.target.checked && !f.splits.length) set({ splits: [{ label: '', category_id: null, wallet_id: null, amount: '' }, { label: '', category_id: null, wallet_id: null, amount: '' }] }); }} />✂ {t('split')}</label>
              {useSplit && (
                <div className="col" style={{ marginTop: 10, gap: 8 }}>
                  <div className="small muted">{t('split_hint')}</div>
                  {f.splits.map((s, i) => (
                    <div key={i} className="split-row">
                      <input className="input" placeholder={t('split_label')} value={s.label || ''} onChange={(e) => { const sp = [...f.splits]; sp[i] = { ...s, label: e.target.value }; set({ splits: sp }); }} />
                      <WalletSelect value={s.wallet_id} emptyLabel={`↺ ${wallet?.name || t('wallet')}`} onChange={(v) => { const sp = [...f.splits]; sp[i] = { ...s, wallet_id: v }; set({ splits: sp }); }} />
                      <NumInput placeholder={t('amount')} value={s.amount} onChange={(v) => { const sp = [...f.splits]; sp[i] = { ...s, amount: v }; set({ splits: sp }); }} />
                      <button type="button" className="btn ghost icon" onClick={() => set({ splits: f.splits.filter((_, j) => j !== i) })}>✕</button>
                    </div>
                  ))}
                  <div className="row between">
                    <button type="button" className="btn sm" onClick={() => set({ splits: [...f.splits, { label: '', category_id: null, wallet_id: null, amount: '' }] })}>+ {t('split_add')}</button>
                    <span className={`small num ${Math.abs(Number(f.amount || 0) - splitSum) > 0.009 ? 'neg' : 'pos'}`}>{t('split_remaining')}: {money(Number(f.amount || 0) - splitSum, cur)}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          <Field label={t('attachments')}>
            <div className="thumbs">
              {orig?.attachment_list?.map((a) => (
                <div key={a.id} className="thumb">
                  {a.mime?.startsWith('image/') ? <img src={`/api/attachments/${a.id}`} alt="" onClick={() => setLightbox(`/api/attachments/${a.id}`)} /> : <a href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">📄 {a.name}</a>}
                  <button type="button" className="x" onClick={() => removeAttachment(a.id)}>✕</button>
                </div>
              ))}
              {uploads.map((u, i) => (
                <div key={'u' + i} className="thumb">
                  {u.mime.startsWith('image/') ? <img src={u.data} alt="" onClick={() => setLightbox(u.data)} /> : <span>📄 {u.name}</span>}
                  <button type="button" className="x" onClick={() => setUploads(uploads.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              <label className="thumb" style={{ cursor: 'pointer', borderStyle: 'dashed' }}>
                <span>📷<br />{t('add_images')}</span>
                <input type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} />
              </label>
            </div>
          </Field>
        </div>
      )}

      {editing && orig?.history?.length > 0 && (
        <div>
          <button type="button" className="btn ghost sm" onClick={() => setShowHistory(!showHistory)}>🕘 {t('history')} ({orig.history.length})</button>
          {showHistory && (
            <div className="col small" style={{ marginTop: 8 }}>
              {orig.history.map((h) => <div key={h.id} className="row between"><span>{t('a_' + h.action, h.action)}</span><span className="muted">{fdatetime(h.created_at)}</span></div>)}
            </div>
          )}
        </div>
      )}
      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
      {newVault && <EntityForm entity="savings" onClose={() => setNewVault(false)} onSaved={(row) => row?.id && set({ savings_id: row.id })} />}
      {newMerchant && <EntityForm entity="merchants" preset={{ ...(f.category_id ? { category_id: f.category_id } : {}), ...(typeof newMerchant === 'object' ? newMerchant : {}) }} onClose={() => setNewMerchant(false)} onSaved={(row) => row?.id && set({ merchant_id: row.id })} />}
      {invoice && orig?.person_id && <InvoiceModal personId={orig.person_id} ids={[orig.id]} onClose={() => setInvoice(false)} />}
    </Modal>
  );
}
