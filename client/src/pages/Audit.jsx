import React, { useEffect, useState } from 'react';
import { api, qs } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { fdatetime } from '../util';
import { Empty, Field } from '../components/ui';

const ENT = ['transactions', 'wallets', 'people', 'categories', 'tags', 'investments', 'goals', 'recurring', 'codes', 'settings', 'attachments'];
const ACT = ['create', 'update', 'delete', 'restore', 'purge', 'pay', 'unpay', 'skip'];

function Diff({ before, after }) {
  let b = null, a = null;
  try { b = before ? JSON.parse(before) : null; } catch {}
  try { a = after ? JSON.parse(after) : null; } catch {}
  if (b && a && typeof b === 'object' && typeof a === 'object') {
    const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !['updated_at', 'created_at'].includes(k) && JSON.stringify(b[k]) !== JSON.stringify(a[k]));
    if (!keys.length) return null;
    return <div className="diff">{keys.map((k) => `${k}: ${JSON.stringify(b[k])} → ${JSON.stringify(a[k])}`).join('\n')}</div>;
  }
  const v = b || a;
  return v ? <div className="diff">{JSON.stringify(v, null, 1).slice(0, 800)}</div> : null;
}

export default function Audit() {
  const { version } = useApp();
  const [f, setF] = useState({ entity: '', action: '', from: '', to: '' });
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => { api.get('/audit' + qs({ ...f, limit: 500 })).then(setRows); }, [JSON.stringify(f), version]);
  return (
    <>
      <div className="page-head"><h1>🕘 {t('audit')}</h1></div>
      <div className="filter-panel" style={{ marginBottom: 14 }}>
        <Field label={t('entity')}><select className="input" value={f.entity} onChange={(e) => setF({ ...f, entity: e.target.value })}><option value="">{t('all')}</option>{ENT.map((x) => <option key={x} value={x}>{t('e_' + x)}</option>)}</select></Field>
        <Field label={t('actions')}><select className="input" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}><option value="">{t('all')}</option>{ACT.map((x) => <option key={x} value={x}>{t('a_' + x)}</option>)}</select></Field>
        <Field label={t('from')}><input type="date" className="input" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
        <Field label={t('to')}><input type="date" className="input" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
      </div>
      <div className="card">
        {!rows ? <Empty text={t('loading')} /> : !rows.length ? <Empty /> : rows.map((r) => (
          <div key={r.id} style={{ borderBottom: '1px solid var(--border)', padding: '9px 4px' }}>
            <div className="row between clickable" onClick={() => setOpen(open === r.id ? null : r.id)}>
              <div><b>{t('a_' + r.action, r.action)}</b> · {t('e_' + r.entity, r.entity)} {r.entity_id ? `#${r.entity_id}` : ''} <span className="muted small">{r.summary}</span></div>
              <span className="tiny muted nowrap">{fdatetime(r.created_at)}</span>
            </div>
            {open === r.id && <Diff before={r.before_json} after={r.after_json} />}
          </div>
        ))}
      </div>
    </>
  );
}
