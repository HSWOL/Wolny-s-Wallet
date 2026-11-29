import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { t } from '../i18n';
import { useApp, undoToast } from '../store';
import { money } from '../util';
import { Empty, Seg } from '../components/ui';
import EntityForm from '../components/EntityForm';
import TxList from '../components/TxList';
import EntityReport from '../components/EntityReport';

export function Categories() {
  const { data } = useApp();
  const nav = useNavigate();
  const [kind, setKind] = useState('expense');
  const [form, setForm] = useState(null);
  const roots = data.categories.filter((c) => !c.parent_id && (c.kind === kind || c.kind === 'both'));
  const kids = (id) => data.categories.filter((c) => c.parent_id === id);
  const row = (c, depth) => (
    <div key={c.id} className="tx" onClick={() => nav('/categories/' + c.id)} style={{ paddingInlineStart: 6 + depth * 28 }}>
      <span className="dot" style={{ background: c.color || 'var(--muted)', width: 12, height: 12 }} />
      <div className="grow"><div className="main-line">{depth ? '↳ ' : ''}{c.name}</div><div className="meta">{c.tx_count} {t('transactions')}{c.monthly_budget ? ` · ${t('monthly_budget')}: ${money(c.monthly_budget)}` : ''}</div></div>
      {!depth && <button className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setForm({ preset: { parent_id: c.id, kind: c.kind } }); }}>+ {t('subcategory')}</button>}
      <button className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setForm({ item: c }); }}>✎</button>
    </div>
  );
  return (
    <>
      <div className="page-head"><h1>{t('categories')}</h1><button className="btn primary" onClick={() => setForm({ preset: { kind } })}>+ {t('add')}</button></div>
      <div style={{ marginBottom: 12 }}><Seg value={kind} onChange={setKind} options={[{ value: 'expense', label: t('expenses') }, { value: 'income', label: t('incomes') }]} /></div>
      <div className="card">
        {!roots.length ? <Empty /> : roots.map((c) => <React.Fragment key={c.id}>{row(c, 0)}{kids(c.id).map((k) => row(k, 1))}</React.Fragment>)}
      </div>
      {form && <EntityForm entity="categories" item={form.item} preset={form.preset} onClose={() => setForm(null)} />}
    </>
  );
}

export function CategoryDetail() {
  const { id } = useParams();
  const { maps, data, openTx, changed, toast, toastError } = useApp();
  const nav = useNavigate();
  const [edit, setEdit] = useState(null);
  const c = maps.categories[id];
  if (!c) return <Empty />;
  const parent = maps.categories[c.parent_id];
  const subs = data.categories.filter((x) => x.parent_id === c.id);
  const del = async () => {
    if (!window.confirm(t('confirm_delete'))) return;
    try { await api.del('/categories/' + id); undoToast('categories', Number(id)); await changed(); nav('/categories'); } catch (e) { toastError(e); }
  };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="page-head">
        <div><div className="sub">{t('category')} · {t('kind_' + c.kind)}{parent ? ` · ${parent.name}` : ''}</div><h1 className="row"><span className="dot" style={{ background: c.color || 'var(--muted)', width: 14, height: 14 }} />{c.name}</h1></div>
        <div className="row wrap">
          <button className="btn primary" onClick={() => openTx({ type: c.kind === 'income' ? 'income' : 'expense', category_id: c.id })}>+ {t('add_tx')}</button>
          {!c.parent_id && <button className="btn" onClick={() => setEdit({ preset: { parent_id: c.id, kind: c.kind } })}>+ {t('subcategory')}</button>}
          <button className="btn" onClick={() => setEdit({ item: c })}>✎ {t('edit')}</button>
          <button className="btn danger" onClick={del}>🗑</button>
        </div>
      </div>
      {subs.length > 0 && <div className="chips">{subs.map((s) => <span key={s.id} className="chip btnlike" onClick={() => nav('/categories/' + s.id)}>{s.name}</span>)}</div>}
      <EntityReport filter={{ category_id: c.id }} extra={(r) => {
        const b = r.budgets.find((x) => x.id === c.id);
        return b ? <div className="stat"><span className="label">{t('monthly_budget')}</span><span className={`value num ${b.pct >= 100 ? 'neg' : ''}`}>{b.pct}%</span><span className="tiny muted num">{money(b.spent)} / {money(b.budget)}</span></div> : null;
      }} />
      <TxList preset={{ category_id: c.id }} lock={{ category_id: true }} title={t('transactions')} exportName={`category-${c.name}`} />
      {edit && <EntityForm entity="categories" item={edit.item} preset={edit.preset} onClose={() => setEdit(null)} />}
    </div>
  );
}
