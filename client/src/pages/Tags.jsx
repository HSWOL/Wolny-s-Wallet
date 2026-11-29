import React from 'react';
import { useParams } from 'react-router-dom';
import { t } from '../i18n';
import { useApp } from '../store';
import { Empty } from '../components/ui';
import TxList from '../components/TxList';
import EntityReport from '../components/EntityReport';

export function TagDetail() {
  const { id } = useParams();
  const { maps } = useApp();
  const tg = maps.tags[id];
  if (!tg) return <Empty />;
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head"><div><div className="sub">{t('tag')}</div><h1 className="row"><span className="dot" style={{ background: tg.color || 'var(--accent)', width: 14, height: 14 }} />{tg.name}</h1></div></div>
      <EntityReport filter={{ tag_id: tg.id }} />
      <TxList preset={{ tag_id: tg.id }} lock={{ tag_id: true }} title={t('transactions')} exportName={`tag-${tg.name}`} />
    </div>
  );
}
