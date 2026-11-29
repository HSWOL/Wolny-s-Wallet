// Pressing Enter in a field triggers the main action (save / add / confirm) of the dialog or card it is in.
import { t } from './i18n';

const SKIP_TYPES = ['button', 'submit', 'reset', 'file', 'range', 'color', 'search'];
const visible = (b) => b && !b.disabled && b.offsetParent !== null;

function findAction(el) {
  const modal = el.closest('.modal');
  if (modal) {
    if (modal.classList.contains('sheet')) return null; // pickers: Enter is for searching
    const marked = modal.querySelector('[data-enter]');
    if (visible(marked)) return marked;
    const prim = [...modal.querySelectorAll('.modal-foot .btn.primary')].filter(visible);
    return prim.length === 1 ? prim[0] : null;
  }
  // outside dialogs: the nearest "save"/"add" button sharing a row, field or card with the input
  const words = [t('save'), t('add'), t('confirm')].filter(Boolean);
  for (let n = el.parentElement, depth = 0; n && depth < 5 && !n.classList.contains('content'); n = n.parentElement, depth++) {
    const btns = [...n.querySelectorAll('button')].filter(visible);
    if (!btns.length) continue;
    const marked = btns.find((b) => b.hasAttribute('data-enter'));
    if (marked) return marked;
    const hit = btns.filter((b) => words.some((w) => b.textContent.trim().replace(/^[^\p{L}]+/u, '').startsWith(w)));
    if (hit.length === 1) return hit[0];
    if (n.classList.contains('card')) return null;
  }
  return null;
}

export function installEnterSave() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.defaultPrevented || e.keyCode === 229) return;
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || SKIP_TYPES.includes(el.type)) return;
    if (el.form || el.closest('[data-noenter]') || el.getAttribute('inputmode') === 'numeric' && el.closest('.lock-wrap')) return;
    const btn = findAction(el);
    if (!btn) return;
    e.preventDefault();
    el.blur(); // commit pending onChange/onBlur handlers first
    setTimeout(() => btn.click(), 0);
  });
}
