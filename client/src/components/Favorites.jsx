import React, { useState } from 'react';
import { t } from '../i18n';
import { useApp } from '../store';
import { money, todayStr, nowTimeStr } from '../util';
import { typeIcon } from './ui';

export const FAV_FIELDS = ['type', 'amount', 'wallet_id', 'to_wallet_id', 'category_id', 'person_id', 'investment_id', 'savings_id', 'payment_method_id', 'income_target', 'notes', 'tag_ids'];

export function favPrefill(fav) {
  const p = { date: todayStr(), time: nowTimeStr() };
  for (const k of FAV_FIELDS) if (fav[k] !== undefined && fav[k] !== null && fav[k] !== '') p[k] = fav[k];
  return p;
}

// One-tap favourites: a row of buttons that opens a ready-filled transaction (just press Save).
export default function Favorites() {
  const { data, openTx, saveSettings, toast } = useApp();
  const [edit, setEdit] = useState(false);
  const favs = data.settings.favorites || [];
  if (!favs.length) return null;
  const remove = async (id) => { await saveSettings({ favorites: favs.filter((f) => f.id !== id) }); toast(t('deleted')); };
  const move = async (i, d) => {
    const arr = [...favs]; const j = i + d; if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]]; await saveSettings({ favorites: arr });
  };
  return (
    <div className="card fav-card">
      <div className="row between" style={{ marginBottom: 8 }}>
        <b className="small">⚡ {t('favorites')}</b>
        <button className="btn ghost sm" onClick={() => setEdit(!edit)}>{edit ? t('done') : '✎'}</button>
      </div>
      <div className="fav-row">
        {favs.map((f, i) => (
          <div key={f.id} className="fav-wrap">
            <button className="fav-btn" onClick={() => !edit && openTx(favPrefill(f))}>
              <span className="fav-ico">{f.icon || typeIcon(f.type)}</span>
              <span className="fav-name">{f.name}</span>
              {Number(f.amount) > 0 && <span className="fav-amt num">{money(Number(f.amount))}</span>}
            </button>
            {edit && <div className="fav-tools"><button onClick={() => move(i, -1)}>‹</button><button onClick={() => remove(f.id)}>✕</button><button onClick={() => move(i, 1)}>›</button></div>}
          </div>
        ))}
      </div>
    </div>
  );
}
