import React, { useState } from 'react';
import { t } from '../i18n';
import { useApp } from '../store';
import { nodeToFile, downloadFile, sendWhatsApp } from '../share';

// Download / WhatsApp buttons for any document rendered in the page (statement, report...).
export default function ShareBar({ docRef, fileName, phone, text, disabled, print = true, width = 760 }) {
  const { toast, toastError } = useApp();
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    if (!docRef.current) return;
    setBusy(true);
    try { await fn(); } catch (e) { if (e?.name !== 'AbortError') toastError(e); } finally { setBusy(false); }
  };
  const save = (kind) => run(async () => downloadFile(await nodeToFile(docRef.current, kind, fileName, width)));
  const wa = (kind) => run(async () => {
    const file = await nodeToFile(docRef.current, kind, fileName, width);
    if ((await sendWhatsApp(file, { phone, text })) === 'fallback') toast(t('inv_attach_hint'));
  });
  const off = busy || disabled;
  return (
    <div className="row wrap share-bar" style={{ gap: 8 }}>
      <button type="button" className="btn primary" disabled={off} onClick={() => wa('pdf')}>🟢 {t('send_whatsapp')} (PDF)</button>
      <button type="button" className="btn primary" disabled={off} onClick={() => wa('png')}>🟢 {t('send_whatsapp')} ({t('image')})</button>
      <button type="button" className="btn" disabled={off} onClick={() => save('pdf')}>⬇ PDF</button>
      <button type="button" className="btn" disabled={off} onClick={() => save('png')}>⬇ {t('image')}</button>
      {print && <button type="button" className="btn ghost" disabled={off} onClick={() => window.print()}>🖨</button>}
      {busy && <span className="tiny muted">{t('preparing')}</span>}
    </div>
  );
}
