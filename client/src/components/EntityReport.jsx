import React, { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, periodRange } from '../util';
import { PeriodPicker, Seg, Empty } from './ui';
import { BarsChart, Donut, LinesChart } from './charts';

// Report block for a detail page. filter: {wallet_id|person_id|category_id|investment_id|tag_id}
export default function EntityReport({ filter, kind = 'flow', walletId, extra }) {
  const { version, toastError } = useApp();
  const [period, setPeriod] = useState({ period: '6m', ...periodRange('6m') });
  const [group, setGroup] = useState('month');
  const [r, setR] = useState(null);
  useEffect(() => {
    api.get('/reports' + qs({ ...filter, from: period.from, to: period.to, group })).then(setR).catch(toastError);
  }, [JSON.stringify(filter), period.from, period.to, group, version]); // eslint-disable-line
  return (
    <div className="card">
      <div className="row wrap between" style={{ marginBottom: 12 }}>
        <h3>📊 {t('reports')}</h3>
        <div className="row wrap">
          <PeriodPicker value={period} onChange={setPeriod} />
          <Seg value={group} onChange={setGroup} options={['day', 'week', 'month', 'year'].map((g) => ({ value: g, label: t('g_' + g) }))} />
        </div>
      </div>
      {!r ? <Empty text={t('loading')} /> : (
        <div className="col" style={{ gap: 16 }}>
          <div className="kpi-row">
            <div className="stat"><span className="label">{t('incomes')}</span><span className="value num pos">{money(r.totals.income)}</span></div>
            <div className="stat"><span className="label">{t('expenses')}</span><span className="value num neg">{money(r.totals.expense)}</span></div>
            <div className="stat"><span className="label">{t('net')}</span><span className="value num">{money(r.totals.net)}</span></div>
            <div className="stat"><span className="label">{t('count')}</span><span className="value num">{r.totals.count}</span></div>
            {extra && extra(r)}
          </div>
          {kind === 'debt' ? (
            <BarsChart group={r.group} data={r.series} series={[{ key: 'lent', name: t('lent'), color: '#d97706' }, { key: 'repaid_in', name: t('repaid_in'), color: 'var(--pos)' }, { key: 'borrowed', name: t('borrowed'), color: '#7c3aed' }, { key: 'repaid_out', name: t('repaid_out'), color: 'var(--neg)' }]} />
          ) : kind === 'wallet' ? (
            <LinesChart area group={r.group} data={r.networth.map((x) => ({ period: x.period, balance: x.wallets[walletId] }))} series={[{ key: 'balance', name: t('balance'), color: 'var(--accent)' }]} />
          ) : (
            <BarsChart group={r.group} data={r.series} series={[{ key: 'income', name: t('incomes'), color: 'var(--pos)' }, { key: 'expense', name: t('expenses'), color: 'var(--neg)' }]} />
          )}
          {kind === 'wallet' && <BarsChart group={r.group} data={r.series} series={[{ key: 'income', name: t('incomes'), color: 'var(--pos)' }, { key: 'expense', name: t('expenses'), color: 'var(--neg)' }]} height={200} />}
          {r.expense_by_category.length > 0 && kind !== 'debt' && (
            <div><div className="section-title">{t('expenses')} · {t('by_category')}</div>
              <Donut data={r.expense_by_category.map((c) => ({ name: c.id === 'fees' ? t('fees') : c.name || t('uncategorized'), value: c.amount, color: c.color }))} /></div>
          )}
          {r.income_by_category.length > 0 && kind !== 'debt' && (
            <div><div className="section-title">{t('incomes')} · {t('by_category')}</div>
              <Donut data={r.income_by_category.map((c) => ({ name: c.name || t('uncategorized'), value: c.amount, color: c.color }))} /></div>
          )}
        </div>
      )}
    </div>
  );
}
