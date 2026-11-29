// Shared helpers to turn a DOM node into an image/PDF and send it (WhatsApp / share sheet / download).
import { t } from './i18n';

export function waPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('01') && d.length === 11) d = '2' + d; // Egyptian mobile
  return d;
}

export const safeName = (s) => String(s || 'file').replace(/[\\/:*?"<>|\s]+/g, '-');

// Render an off-screen copy at a fixed width so phones get the same document as desktop.
export async function nodeToPng(node, width = 760) {
  const { toPng } = await import('html-to-image');
  const holder = document.createElement('div');
  holder.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;`;
  const clone = node.cloneNode(true);
  clone.style.cssText = `width:${width}px;max-width:none;padding:${width < 700 ? 22 : 28}px;font-size:${width < 700 ? 16 : 14}px;margin:0;background:#fff;color:#0f172a;`;
  clone.classList.add('doc-light');
  holder.appendChild(clone);
  document.body.appendChild(holder);
  try {
    await new Promise((r) => requestAnimationFrame(r));
    return await toPng(clone, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true, width, height: clone.scrollHeight });
  } finally { holder.remove(); }
}

export async function nodeToFile(node, kind, name, width = 760) {
  const png = await nodeToPng(node, width);
  if (kind === 'png') {
    const blob = await (await fetch(png)).blob();
    return new File([blob], safeName(name) + '.png', { type: 'image/png' });
  }
  const { jsPDF } = await import('jspdf');
  const img = new Image(); img.src = png; await img.decode();
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
  const m = 24, w = pw - m * 2, h = (img.height * w) / img.width;
  let y = 0;
  while (y < h) {
    if (y > 0) pdf.addPage();
    pdf.addImage(png, 'PNG', m, m - y, w, h);
    y += ph - m * 2;
  }
  return new File([pdf.output('blob')], safeName(name) + '.pdf', { type: 'application/pdf' });
}

export function downloadFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// Phones: system share sheet with the file attached (lets you pick WhatsApp or WhatsApp Business).
// Desktop: download the file, then open WhatsApp (desktop app / web) on the contact with the text.
// Returns 'shared' | 'fallback'.
export async function sendWhatsApp(file, { phone, text } = {}) {
  // some apps drop the text when a file is attached, so keep it on the clipboard to paste
  if (text) { try { await navigator.clipboard?.writeText(text); } catch { /* ignore */ } }
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name, text: text || '' });
      return 'shared';
    } catch (e) { if (e?.name === 'AbortError') return 'shared'; }
  }
  downloadFile(file);
  const ph = waPhone(phone);
  window.open(`https://wa.me/${ph}?text=${encodeURIComponent(text || '')}`, '_blank', 'noopener');
  return 'fallback';
}

export const attachHint = () => t('inv_attach_hint');
