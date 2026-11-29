import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate } from '../util';
import { Empty, Seg, Field, CategorySelect } from '../components/ui';
import { LinesChart } from '../components/charts';

const EV_ICON = { recurring: '🔁', card: '💳', debt_in: '⬇️', debt_out: '⬆️' };

// Cash-flow forecast: where your cash will be in 30/60/90 days, from what's already known.
export function Forecast() {
  const { version, toastError } = useApp();
  const nav = useNavigate();
  const [days, setDays] = useState(90);
  const [f, setF] = useState(null);
  useEffect(() => { api.get('/forecast?days=' + days).then(setF).catch(toastError); }, [days, version]); // eslint-disable-line
  const link = (e) => (e.kind === 'recurring' ? '/recurring' : e.kind === 'card' ? '/wallets/' + e.id : '/people/' + e.id);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🔮 {t('forecast')}</h1><div className="sub">{t('forecast_hint')}</div></div>
        <Seg value={days} onChange={setDays} options={[30, 60, 90, 180].map((d) => ({ value: d, label: `${d} ${t('days')}` }))} />
      </div>
      {!f ? <Empty text={t('loading')} /> : (<>
        <div className="kpi-row">
          <div className="card stat"><span className="label">{t('fc_now')}</span><span className="value num">{money(f.start)}</span></div>
          <div className="card stat"><span className="label">{t('fc_in')}</span><span className="value num pos">{money(f.inflow)}</span></div>
          <div className="card stat"><span className="label">{t('fc_out')}</span><span className="value num neg">{money(f.outflow)}</span></div>
          <div className="card stat"><span className="label">{t('fc_end')} · {days} {t('days')}</span><span className={`value num ${f.end < 0 ? 'neg' : ''}`}>{money(f.end)}</span></div>
          <div className={`card stat${f.low.balance < 0 ? ' cc-overdue' : ''}`}><span className="label">{f.low.balance < 0 ? '⚠️ ' : ''}{t('fc_low')}</span><span className={`value num ${f.low.balance < 0 ? 'neg' : ''}`}>{money(f.low.balance)}</span><span className="tiny muted">{fdate(f.low.date)}</span></div>
        </div>
        <div className="card">
          <LinesChart area group="day" data={f.series} series={[{ key: 'balance', name: t('fc_balance'), color: 'var(--accent)' }]} height={260} />
        </div>
        <div className="card">
          <div className="card-head"><h3>{t('fc_events')}</h3><span className="tiny muted">{f.events.length}</span></div>
          {!f.events.length ? <Empty text={t('fc_none')} /> : f.events.map((e, i) => (
            <div key={i} className="row between clickable" style={{ padding: '7px 0', borderTop: i ? '1px solid var(--border)' : 0 }} onClick={() => nav(link(e))}>
              <span>{EV_ICON[e.kind]} {e.label} <span className="tiny muted">· {t('fc_' + e.kind)}</span></span>
              <span className="row" style={{ gap: 10 }}><span className="tiny muted">{fdate(e.date)}</span><b className={`num ${e.amount < 0 ? 'neg' : 'pos'}`}>{money(e.amount, undefined, { plus: true })}</b></span>
            </div>
          ))}
        </div>
      </>)}
    </div>
  );
}

const H_MONTHS = { ar: ['محرم', 'صفر', 'ربيع الأول', 'ربيع الآخر', 'جمادى الأولى', 'جمادى الآخرة', 'رجب', 'شعبان', 'رمضان', 'شوال', 'ذو القعدة', 'ذو الحجة'], en: ['Muharram', 'Safar', 'Rabi I', 'Rabi II', 'Jumada I', 'Jumada II', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qi'dah", 'Dhu al-Hijjah'] };

export function Zakat() {
  const { version, toastError, toast, saveSettings, openTx, lang } = useApp();
  const nav = useNavigate();
  const [z, setZ] = useState(null);
  useEffect(() => { api.get('/zakat').then(setZ).catch(toastError); }, [version]); // eslint-disable-line
  if (!z) return <Empty text={t('loading')} />;
  const cfg = z.settings;
  const months = H_MONTHS[lang === 'en' ? 'en' : 'ar'];
  const save = async (patch) => { try { await saveSettings({ zakat: { ...cfg, ...patch } }); setZ(await api.get('/zakat')); toast(t('saved')); } catch (e) { toastError(e); } };
  const pay = async () => {
    let cat = z.category_id;
    if (!cat) { try { cat = (await api.post('/categories', { name: t('zakat'), kind: 'expense' })).id; await save({ category_id: cat }); } catch (e) { return toastError(e); } }
    openTx({ type: 'expense', amount: z.remaining || z.due || '', category_id: cat, notes: t('zakat') + (z.hijri_today ? ` ${z.hijri_today.y}` : '') });
  };
  const LABEL = { cash: t('cash'), savings: t('savings'), receivables: t('receivables'), investments: t('investments'), payables: t('payables') };
  const TOG = { receivables: 'include_receivables', investments: 'include_investments', payables: 'deduct_payables' };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🌙 {t('zakat')}</h1><div className="sub">{t('zakat_hint')}</div></div>
        <button className="btn primary" onClick={pay}>✓ {t('zakat_record')}</button>
      </div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('zakat_base')}</span><span className="value num">{money(z.base)}</span></div>
        <div className="card stat"><span className="label">{t('nisab')} ({z.nisab_grams} {t('gram')} {cfg.basis === 'silver' ? t('silver') : t('gold24')})</span><span className="value num">{z.nisab === null ? '—' : money(z.nisab)}</span>{z.gram_price ? <span className="tiny muted">{money(z.gram_price)} / {t('gram')}</span> : <span className="tiny warn">{t('zakat_no_price')}</span>}</div>
        <div className="card stat"><span className="label">{t('zakat_due')} (2.5%)</span><span className={`value num ${z.due ? 'neg' : ''}`}>{z.nisab !== null && z.base < z.nisab ? <span className="small muted">{t('zakat_below')}</span> : money(z.due)}</span></div>
        <div className="card stat"><span className="label">{t('zakat_paid')}</span><span className="value num pos">{money(z.paid)}</span>{z.due > 0 && <span className="tiny muted">{t('remaining')}: {money(z.remaining)}</span>}</div>
        <div className="card stat"><span className="label">{t('zakat_date')}</span><span className="value num">{z.next_date ? fdate(z.next_date) : '—'}</span>{z.days_left !== null && <span className="tiny muted">{z.days_left} {t('days')}</span>}</div>
      </div>
      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h3>{t('zakat_breakdown')}</h3></div>
          {z.items.map((x) => (
            <div key={x.key} className="row between" style={{ padding: '7px 0', borderTop: '1px solid var(--border)', opacity: x.on ? 1 : 0.5 }}>
              <span>{TOG[x.key] ? <label className="check"><input type="checkbox" checked={x.on} onChange={(e) => save({ [TOG[x.key]]: e.target.checked })} />{LABEL[x.key]}</label> : LABEL[x.key]}</span>
              <b className={`num ${x.amount < 0 ? 'neg' : ''}`}>{money(x.amount)}</b>
            </div>
          ))}
          <div className="row between" style={{ padding: '8px 0', borderTop: '2px solid var(--border)' }}><b>{t('zakat_base')}</b><b className="num">{money(z.base)}</b></div>
        </div>
        <div className="card col" style={{ gap: 10 }}>
          <div className="card-head"><h3>⚙️ {t('settings')}</h3></div>
          <Field label={t('zakat_anniv')}>
            <div className="row" style={{ gap: 6 }}>
              <select className="input" value={cfg.hijri_day || ''} onChange={(e) => save({ hijri_day: Number(e.target.value) || null })}><option value="">—</option>{Array.from({ length: 30 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
              <select className="input" value={cfg.hijri_month || ''} onChange={(e) => save({ hijri_month: Number(e.target.value) || null })}><option value="">—</option>{months.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}</select>
            </div>
            {z.hijri_today && <div className="tiny muted">{t('today')}: {z.hijri_today.d} {months[z.hijri_today.m - 1]} {z.hijri_today.y}</div>}
          </Field>
          <Field label={t('nisab_basis')}><Seg value={cfg.basis || 'gold'} onChange={(v) => save({ basis: v })} options={[{ value: 'gold', label: `${t('gold24')} (85 ${t('gram')})` }, { value: 'silver', label: `${t('silver')} (595 ${t('gram')})` }]} /></Field>
          <Field label={t('zakat_category')}><CategorySelect kind="expense" value={z.category_id} onChange={(v) => save({ category_id: v })} /></Field>
          <div className="tiny muted">{t('zakat_note')}</div>
        </div>
      </div>
      {z.history.length > 0 && (
        <div className="card">
          <div className="card-head"><h3>{t('zakat_history')}</h3></div>
          {z.history.map((h) => <div key={h.id} className="row between clickable" style={{ padding: '6px 0' }} onClick={() => nav('/categories/' + z.category_id)}><span>{fdate(h.date)}{h.notes ? ` · ${h.notes}` : ''}</span><b className="num">{money(h.amount)}</b></div>)}
        </div>
      )}
    </div>
  );
}
