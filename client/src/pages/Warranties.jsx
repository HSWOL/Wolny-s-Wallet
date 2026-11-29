import React, { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate, todayStr } from '../util';
import { Empty, Seg, Lightbox } from '../components/ui';

// Devices / purchases with a warranty: what's still covered, what ends soon, and the invoice photo.
export default function Warranties() {
  const { maps, editTx, openTx, version, toastError } = useApp();
  const [rows, setRows] = useState(null);
  const [fil, setFil] = useState('active');
  const [img, setImg] = useState(null);
  useEffect(() => { api.get('/transactions' + qs({ type: 'expense', has_warranty: '1', limit: 5000 })).then((r) => setRows(r.items.filter((x) => x.warranty_until))).catch(toastError); }, [version]); // eslint-disable-line
  const today = todayStr();
  const left = (d) => Math.round((Date.parse(String(d).slice(0, 10)) - Date.parse(today)) / 86400000);
  const list = (rows || []).filter((x) => (fil === 'all' ? true : fil === 'active' ? left(x.warranty_until) >= 0 : left(x.warranty_until) < 0))
    .sort((a, b) => (a.warranty_until < b.warranty_until ? -1 : 1));
  const active = (rows || []).filter((x) => left(x.warranty_until) >= 0);
  const soon = active.filter((x) => left(x.warranty_until) <= 30);
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><h1>🛡️ {t('warranties')}</h1><div className="sub">{t('w_page_hint')}</div></div>
        <button className="btn primary" onClick={() => openTx({ type: 'expense', warranty_until: new Date(Date.parse(today) + 365 * 86400000).toISOString().slice(0, 10) })}>+ {t('add')}</button>
      </div>
      <div className="kpi-row">
        <div className="card stat"><span className="label">{t('w_active')}</span><span className="value num pos">{active.length}</span></div>
        <div className="card stat"><span className="label">{t('w_soon')}</span><span className={`value num ${soon.length ? 'warn' : ''}`}>{soon.length}</span></div>
        <div className="card stat"><span className="label">{t('w_value')}</span><span className="value num">{money(active.reduce((a, x) => a + Number(x.amount) * Number(x.rate || 1), 0))}</span></div>
      </div>
      <Seg value={fil} onChange={setFil} options={[{ value: 'active', label: t('w_active') }, { value: 'expired', label: t('w_expired') }, { value: 'all', label: t('all') }]} />
      {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty text={t('w_empty')} /> : (
        <div className="grid g3">
          {list.map((x) => {
            const d = left(x.warranty_until);
            const name = x.warranty_item || x.notes || maps.categories[x.category_id]?.name || t('t_expense');
            const pct = (() => { const tot = Date.parse(String(x.warranty_until).slice(0, 10)) - Date.parse(x.date); return tot > 0 ? Math.max(0, Math.min(100, Math.round(((Date.parse(today) - Date.parse(x.date)) / tot) * 100))) : 100; })();
            return (
              <div key={x.id} className="card clickable" onClick={() => editTx(x.id)} style={{ borderTop: `4px solid ${d < 0 ? 'var(--muted)' : d <= 30 ? 'var(--warn)' : 'var(--pos)'}` }}>
                <div className="row between"><b>{name}</b>{x.attachments > 0 && <span className="chip" onClick={(e) => { e.stopPropagation(); api.get('/transactions/' + x.id).then((tx) => { const a = tx.attachment_list?.find((y) => y.mime?.startsWith('image/')); if (a) setImg(`/api/attachments/${a.id}`); else if (tx.attachment_list?.[0]) window.open(`/api/attachments/${tx.attachment_list[0].id}`, '_blank'); }); }}>🧾 {t('w_invoice')}</span>}</div>
                <div className="small muted" style={{ margin: '4px 0' }}>{fdate(x.date)} · {money(x.amount, x.currency)}{x.merchant_id && maps.merchants?.[x.merchant_id] ? ` · ${maps.merchants[x.merchant_id].name}` : ''}</div>
                <div className={`progress ${d < 0 ? '' : d <= 30 ? 'near' : ''}`}><div style={{ width: pct + '%' }} /></div>
                <div className={`small ${d < 0 ? 'muted' : d <= 30 ? 'warn' : 'pos'}`} style={{ marginTop: 6 }}>{d < 0 ? `${t('w_ended')} ${fdate(x.warranty_until)}` : `${t('w_until')} ${fdate(x.warranty_until)} · ${d} ${t('days')}`}</div>
              </div>
            );
          })}
        </div>
      )}
      <Lightbox src={img} onClose={() => setImg(null)} />
    </div>
  );
}
