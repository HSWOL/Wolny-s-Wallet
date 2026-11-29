import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { fdatetime } from '../util';
import { Empty } from '../components/ui';

const ICON = { recurring: '🔁', debt: '🤝', low_balance: '⚠️', budget: '📉', duplicates: '👯', codes: '🔢', summary: '📊', backup: '💾', goal: '🎯' };

export default function Notifications() {
  const { version, refresh, toast } = useApp();
  const nav = useNavigate();
  const [rows, setRows] = useState(null);
  const load = () => api.get('/notifications').then((r) => { setRows(r); refresh(); });
  useEffect(() => { load(); }, [version]); // eslint-disable-line
  const open = async (n) => { if (!n.read_at) await api.post(`/notifications/${n.id}/read`); if (n.link) nav(n.link); else load(); };
  return (
    <>
      <div className="page-head"><h1>🔔 {t('notifications')}</h1>
        <div className="row wrap">
          <button className="btn" onClick={async () => { const r = await api.post('/notifications/check'); toast(`+${r.created}`); load(); }}>↻ {t('check_now')}</button>
          <button className="btn" onClick={async () => { await api.post('/notifications/read-all'); load(); }}>✓ {t('mark_all_read')}</button>
          <button className="btn" onClick={async () => { await api.del('/notifications'); load(); }}>🧹 {t('clear_read')}</button>
          <button className="btn" onClick={() => nav('/settings/notifications')}>⚙</button>
        </div>
      </div>
      <div className="card">
        {!rows ? <Empty text={t('loading')} /> : !rows.length ? <Empty text={t('no_notifications')} /> : rows.map((n) => (
          <div key={n.id} className="tx" onClick={() => open(n)} style={{ opacity: n.read_at ? 0.6 : 1 }}>
            <div className="ic invest">{ICON[n.type] || '🔔'}</div>
            <div className="grow"><div className="main-line">{!n.read_at && <span className="dot" style={{ background: 'var(--neg)', marginInlineEnd: 6 }} />}{n.title}</div><div className="meta">{n.body}</div></div>
            <span className="tiny muted nowrap">{fdatetime(n.created_at)}</span>
          </div>
        ))}
      </div>
    </>
  );
}
