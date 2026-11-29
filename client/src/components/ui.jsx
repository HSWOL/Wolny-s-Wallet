import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n';
import { money, PERIODS, periodRange, curLabel } from '../util';
import { useApp } from '../store';

const modalStack = [];
let ignorePops = 0;
let modalSeq = 0;
// Modals render on <body>, close with Escape, the ✕, a tap outside, the phone's back gesture,
// and (for sheets) a swipe down.
export function Modal({ title, onClose, children, footer, wide, sheet }) {
  const key = useRef('m' + (++modalSeq));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const box = useRef(null);
  const wrap = useRef(null);
  const drag = useRef(null);
  useEffect(() => {
    const me = key.current;
    modalStack.push(me);
    try { window.history.pushState({ ...(window.history.state || {}), modal: me }, ''); } catch { /* ignore */ }
    const onKey = (e) => { if (e.key === 'Escape' && modalStack[modalStack.length - 1] === me && closeRef.current) { e.stopImmediatePropagation(); closeRef.current(); } };
    const onPop = () => {
      if (ignorePops > 0) { ignorePops--; return; }
      if (modalStack[modalStack.length - 1] === me && closeRef.current) closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPop);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
      modalStack.splice(modalStack.indexOf(me), 1);
      if (!modalStack.length) document.body.style.overflow = '';
      // closed from the UI: drop the history entry we added (unless the app navigated meanwhile)
      if (window.history.state?.modal === me) { ignorePops++; window.history.back(); }
    };
  }, []);

  const onTouchStart = (e) => {
    if (!sheet) return;
    const scroller = box.current?.querySelector('.modal-body');
    const atTop = (!scroller || scroller.scrollTop <= 0) && (!wrap.current || wrap.current.scrollTop <= 0);
    const fromHead = e.target.closest('.modal-head, .sheet-handle');
    if (!fromHead && !atTop) return;
    drag.current = { y: e.touches[0].clientY, dy: 0 };
  };
  const onTouchMove = (e) => {
    if (!drag.current || !box.current) return;
    const dy = e.touches[0].clientY - drag.current.y;
    drag.current.dy = dy;
    if (dy > 0) { box.current.style.transform = `translateY(${dy}px)`; box.current.style.transition = 'none'; }
  };
  const onTouchEnd = () => {
    if (!drag.current || !box.current) return;
    const { dy } = drag.current;
    drag.current = null;
    box.current.style.transition = 'transform .18s ease';
    if (dy > 90) { box.current.style.transform = 'translateY(100%)'; setTimeout(() => closeRef.current && closeRef.current(), 160); }
    else box.current.style.transform = '';
  };

  const node = (
    <div ref={wrap} className={`modal-wrap${sheet ? ' sheet-wrap' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose && onClose()}>
      <div ref={box} className={`modal ${wide ? 'wide' : ''} ${sheet ? 'sheet' : ''}`} role="dialog" aria-modal="true" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        {sheet && <div className="sheet-handle" aria-hidden />}
        <div className="modal-head"><h2>{title}</h2><button type="button" className="btn ghost icon" onClick={() => onClose && onClose()} aria-label={t('close')}>✕</button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
  return createPortal(node, document.body);
}

export const Field = ({ label, children, className = '' }) => <label className={`field ${className}`}><span>{label}</span>{children}</label>;

export function Seg({ value, onChange, options, big }) {
  return <div className={`seg${big ? ' big' : ''}`}>{options.map((o) => <button type="button" key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}

export function MultiSelect({ options, value = [], onChange, placeholder }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef();
  useEffect(() => {
    const h = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const vals = value.map(String);
  const toggle = (v) => onChange(vals.includes(String(v)) ? value.filter((x) => String(x) !== String(v)) : [...value, v]);
  const label = vals.length ? options.filter((o) => vals.includes(String(o.value))).map((o) => o.label).join('، ') : placeholder || t('all');
  const shown = options.filter((o) => !q || String(o.label).toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="ms" ref={ref}>
      <button type="button" className="ms-btn" onClick={() => setOpen(!open)}>{label}</button>
      {open && (
        <div className="ms-pop">
          {options.length > 8 && <input className="input" style={{ marginBottom: 6 }} placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />}
          {vals.length > 0 && <button type="button" className="btn sm ghost" onClick={() => onChange([])}>{t('clear_filters')}</button>}
          {shown.map((o) => (
            <label key={o.value} style={{ paddingInlineStart: 8 + (o.depth || 0) * 16 }}>
              <input type="checkbox" checked={vals.includes(String(o.value))} onChange={() => toggle(o.value)} />
              {o.color && <span className="dot" style={{ background: o.color }} />}{o.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function Stat({ label, value, sub, cls = '', onClick }) {
  return (
    <div className={`card stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <span className="label">{label}</span>
      <span className={`value num ${cls}`}>{value}</span>
      {sub && <span className="small muted">{sub}</span>}
    </div>
  );
}

export const Empty = ({ text }) => <div className="empty">{text || t('empty')}</div>;
export const Money = ({ v, cur, plus, cls }) => <span className={`num ${cls ?? (Number(v) < 0 ? 'neg' : '')}`}>{money(v, cur, { plus })}</span>;

export function categoryOptions(categories, kind) {
  const roots = categories.filter((c) => !c.parent_id && (!kind || c.kind === kind || c.kind === 'both'));
  const out = [];
  const walk = (c, depth) => {
    out.push({ value: c.id, label: c.name, depth, color: c.color });
    categories.filter((x) => x.parent_id === c.id).forEach((x) => walk(x, depth + 1));
  };
  roots.forEach((c) => walk(c, 0));
  return out;
}

export function CategorySelect({ value, onChange, kind, allowEmpty = true }) {
  const { data } = useApp();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const cats = data.categories;
  const cur = cats.find((c) => c.id === value);
  const parent = cur?.parent_id ? cats.find((c) => c.id === cur.parent_id) : null;
  const roots = cats.filter((c) => !c.parent_id && (!kind || c.kind === kind || c.kind === 'both'));
  const ql = q.trim().toLowerCase();
  const hit = (c) => !ql || c.name.toLowerCase().includes(ql);
  const pick = (id) => { onChange(id); setOpen(false); setQ(''); };
  const dot = (c) => <span className="dot" style={{ background: c?.color || 'var(--muted)' }} />;
  return (
    <>
      <button type="button" className="input cat-trigger" onClick={() => setOpen(true)}>
        {cur ? (
          <span className="row" style={{ gap: 6, minWidth: 0 }}>
            {dot(parent || cur)}
            {parent && <span className="muted">{parent.name}</span>}
            {parent && <span className="muted">›</span>}
            <b style={{ fontWeight: 600 }}>{cur.name}</b>
          </span>
        ) : <span className="muted">{t('pick')}</span>}
        <span className="muted" aria-hidden>▾</span>
      </button>
      {open && (
        <Modal sheet title={t('category')} onClose={() => { setOpen(false); setQ(''); }} footer={<button type="button" className="btn primary" style={{ flex: 1 }} onClick={() => { setOpen(false); setQ(''); }}>{t('done')}</button>}>
          <input className="input" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="cat-list">
            {allowEmpty && !ql && <button type="button" className={`cat-none${value == null ? ' on' : ''}`} onClick={() => pick(null)}>{t('none')}</button>}
            {roots.map((r) => {
              const kids = cats.filter((c) => c.parent_id === r.id);
              const shownKids = kids.filter((k) => hit(k) || hit(r));
              if (!hit(r) && !shownKids.length) return null;
              return (
                <div key={r.id} className="cat-group" style={{ '--c': r.color || 'var(--accent)' }}>
                  <button type="button" className={`cat-parent${value === r.id ? ' on' : ''}`} onClick={() => pick(r.id)}>
                    <span className="cat-swatch" />
                    <span className="grow">{r.name}</span>
                    {kids.length > 0 && <span className="tiny muted">{kids.length} {t('subcategories')}</span>}
                    {value === r.id && <span>✓</span>}
                  </button>
                  {shownKids.length > 0 && (
                    <div className="cat-kids">
                      {shownKids.map((k) => <button type="button" key={k.id} className={`cat-kid${value === k.id ? ' on' : ''}`} onClick={() => pick(k.id)}>{k.name}</button>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Modal>
      )}
    </>
  );
}

export function EntitySelect({ items, value, onChange, allowEmpty = true, emptyLabel, render }) {
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      {allowEmpty && <option value="">{emptyLabel || t('pick')}</option>}
      {items.map((x) => <option key={x.id} value={x.id}>{render ? render(x) : x.name}</option>)}
    </select>
  );
}

export function WalletSelect({ value, onChange, allowEmpty = true, emptyLabel, exclude }) {
  const { data } = useApp();
  const items = data.wallets.filter((w) => (!w.archived || w.id === value) && w.id !== exclude);
  return <EntitySelect items={items} value={value} onChange={onChange} allowEmpty={allowEmpty} emptyLabel={emptyLabel} render={(w) => `${w.name} (${money(w.balance, w.currency)})`} />;
}

export function PeriodPicker({ value, onChange }) {
  // value: { period, from, to }
  const set = (period) => {
    if (period === 'custom') return onChange({ ...value, period });
    onChange({ period, ...periodRange(period) });
  };
  return (
    <div className="row wrap">
      <select className="input" style={{ width: 'auto' }} value={value.period} onChange={(e) => set(e.target.value)}>
        {PERIODS.map((p) => <option key={p} value={p}>{t('p_' + p)}</option>)}
      </select>
      {value.period === 'custom' && (
        <>
          <input type="date" className="input" style={{ width: 'auto' }} value={value.from || ''} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <span className="muted">→</span>
          <input type="date" className="input" style={{ width: 'auto' }} value={value.to || ''} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </>
      )}
    </div>
  );
}

export function Lightbox({ src, onClose }) {
  if (!src) return null;
  return <div className="lightbox" onClick={onClose}><img src={src} alt="" /></div>;
}

export function ChartTip({ active, payload, label, labelFormatter, cur }) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="tt">
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{labelFormatter ? labelFormatter(label) : label}</div>
      {payload.map((p) => (
        <div key={p.dataKey + p.name} className="row" style={{ gap: 6 }}>
          <span className="dot" style={{ background: p.color || p.fill }} />
          <span className="muted">{p.name}</span>
          <span className="num" style={{ marginInlineStart: 'auto' }}>{money(p.value, cur)}</span>
        </div>
      ))}
    </div>
  );
}

export const typeClass = (type) => ({ expense: 'expense', income: 'income', transfer: 'transfer', lend: 'debt', borrow: 'debt', repay_in: 'debt', repay_out: 'debt', invest_in: 'invest', invest_out: 'invest', save_in: 'save', save_out: 'save' })[type];
export const typeIcon = (type) => ({ expense: '↑', income: '↓', transfer: '⇄', lend: '🤝', borrow: '🤲', repay_in: '💵', repay_out: '💸', invest_in: '📈', invest_out: '📤', save_in: '🏦', save_out: '🏧' })[type];
export const curOpt = (c) => `${c} – ${curLabel(c)}`;

export function useConfirm() {
  return (msg) => window.confirm(msg);
}
