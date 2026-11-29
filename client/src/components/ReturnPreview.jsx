import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, fdate } from '../util';

// Shown under a savings deposit before saving: from which day returns count, and how much will be recorded.
export default function ReturnPreview({ vault, amount, date, rate }) {
  const { maps } = useApp();
  const [p, setP] = useState(null);
  const ok = vault && vault.payout && Number(vault.rate_pct) > 0 && Number(amount) > 0 && date;
  useEffect(() => {
    if (!ok) { setP(null); return; }
    let live = true;
    const h = setTimeout(() => api.post(`/savings/${vault.id}/preview`, { amount: Number(amount), date, rate: rate || 1 }).then((r) => live && setP(r)).catch(() => live && setP(null)), 350);
    return () => { live = false; clearTimeout(h); };
  }, [ok, vault?.id, vault?.rate_pct, vault?.payout, vault?.payout_target, amount, date, rate]);
  if (!ok || !p?.ok) return null;
  const where = p.compound ? t('rp_to_vault') : `${t('rp_to_wallet')} ${maps.wallets[vault.payout_wallet_id]?.name || ''}`;
  const daily = p.payout === 'daily';
  return (
    <div className="rp-box">
      <div className="rp-title">💰 {t('rp_title')} · {Number(p.rate_pct)}% {t('po_' + p.payout)}</div>
      {p.days > 0 ? (
        <div>{t('rp_from')} <b>{fdate(p.date)}</b> {t('rp_until_today')} = <b className="num">{p.days}</b> {t('rp_days')}</div>
      ) : <div>{daily ? t('rp_starts_tomorrow') : t('rp_starts_today')}</div>}
      {p.earned > 0 ? (
        <div className="rp-amt">{t('rp_will_record')}: <b className="num pos">{money(p.earned)}</b>{!daily && p.payouts > 1 ? <span className="muted small"> ({p.payouts} {t('rp_payouts')})</span> : null}</div>
      ) : !daily && p.days > 0 ? <div className="muted small">{t('rp_period_not_done')}</div> : null}
      {p.next && <div className="small">{t('next_payout')}: <b>{fdate(p.next.date)}</b> · <b className="num">{money(p.next.amount)}</b></div>}
      <div className="tiny muted">{where}{daily ? ` · ${p.compound ? t('rp_compound') : t('rp_simple')}` : ''}</div>
      {!p.auto && <div className="tiny warn">⚠️ {t('rp_not_auto')}</div>}
    </div>
  );
}
