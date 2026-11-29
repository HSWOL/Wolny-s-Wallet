import React from 'react';
import { t } from '../i18n';
import { Seg } from './ui';

// What goes into a statement (person / marketer). Saved in settings.statement_options.
export const STMT_DEFAULTS = { mode: 'detailed', notes: true, category: true, splits: true, reference: true, time: false, running: true, phone: true };
export const STMT_TOGGLES = ['running', 'notes', 'category', 'splits', 'reference', 'time', 'phone'];
export const stmtOpts = (settings) => ({ ...STMT_DEFAULTS, ...(settings?.statement_options || {}) });

export default function StatementOptions({ value, onChange }) {
  const v = { ...STMT_DEFAULTS, ...(value || {}) };
  return (
    <div className="col" style={{ gap: 10 }}>
      <Seg value={v.mode} onChange={(mode) => onChange({ ...v, mode })} options={[{ value: 'detailed', label: t('stmt_detailed') }, { value: 'summary', label: t('stmt_summary') }]} />
      <div className="tiny muted">{v.mode === 'detailed' ? t('stmt_detailed_hint') : t('stmt_summary_hint')}</div>
      {v.mode === 'detailed' && (
        <div className="row wrap" style={{ gap: '6px 16px' }}>
          {STMT_TOGGLES.map((k) => (
            <label key={k} className="check"><input type="checkbox" checked={!!v[k]} onChange={(e) => onChange({ ...v, [k]: e.target.checked })} />{t('stmt_' + k)}</label>
          ))}
        </div>
      )}
    </div>
  );
}
