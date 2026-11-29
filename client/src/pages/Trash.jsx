import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { t } from '../i18n';
import { useApp } from '../store';
import { fdatetime, money, fdate } from '../util';
import { Empty, Seg } from '../components/ui';

export default function Trash() {
  const { version, changed, toast } = useApp();
  const [rows, setRows] = useState(null);
  const [fil, setFil] = useState('all');
  useEffect(() => { api.get('/trash').then(setRows); }, [version]);
  const restore = async (x) => { await api.post('/trash/restore', { entity: x.entity, id: x.id }); toast(t('saved')); changed(); };
  const purge = async (x) => { if (!window.confirm(t('confirm_purge'))) return; await api.del(`/trash/${x.entity}/${x.id}`); changed(); };
  const empty = async () => { if (!window.confirm(t('confirm_purge'))) return; await api.del('/trash'); changed(); };
  const entities = [...new Set((rows || []).map((x) => x.entity))];
  const list = (rows || []).filter((x) => fil === 'all' || x.entity === fil);
  return (
    <>
      <div className="page-head"><h1>🗑️ {t('trash')}</h1>{rows?.length > 0 && <button className="btn danger" onClick={empty}>{t('empty_trash')}</button>}</div>
      {entities.length > 1 && <div style={{ marginBottom: 12 }}><Seg value={fil} onChange={setFil} options={[{ value: 'all', label: t('all') }, ...entities.map((e) => ({ value: e, label: t('e_' + e) }))]} /></div>}
      <div className="card">
        {!rows ? <Empty text={t('loading')} /> : !list.length ? <Empty /> : (
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>{t('entity')}</th><th>{t('name')}</th><th className="hide-m">{t('deleted')}</th><th></th></tr></thead>
            <tbody>{list.map((x) => (
              <tr key={x.entity + x.id}>
                <td className="small">{t('e_' + x.entity)}</td>
                <td>{x.entity === 'transactions' ? <>{t('t_' + x.type)} · <span className="num">{money(x.amount, x.currency)}</span> <span className="tiny muted">{fdate(x.date)} {x.notes}</span></> : x.label}</td>
                <td className="hide-m small muted">{fdatetime(x.deleted_at)}</td>
                <td className="nowrap"><button className="btn sm" onClick={() => restore(x)}>↩ {t('restore_item')}</button> <button className="btn sm ghost danger" onClick={() => purge(x)}>{t('purge')}</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </>
  );
}
