import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AppProvider } from './store';
import './styles.css';
import { installEnterSave } from './enterSave';
installEnterSave();

createRoot(document.getElementById('root')).render(
  <BrowserRouter><AppProvider><App /></AppProvider></BrowserRouter>
);
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));

// Phones: tables turn into stacked rows, so every cell carries its column name.
const labelTables = () => {
  for (const tbl of document.querySelectorAll('table.tbl')) {
    const heads = [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) continue;
    for (const tr of tbl.querySelectorAll('tbody tr')) {
      [...tr.children].forEach((td, i) => { if (heads[i] && td.getAttribute('data-label') !== heads[i]) td.setAttribute('data-label', heads[i]); });
    }
  }
};
let labelTimer = null;
new MutationObserver(() => { clearTimeout(labelTimer); labelTimer = setTimeout(labelTables, 60); }).observe(document.body, { childList: true, subtree: true });

// Phones: tapping anything that isn't a text field closes the keyboard.
const isText = (el) => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file', 'range', 'color'].includes(el.type)) || el.isContentEditable);
document.addEventListener('pointerdown', (e) => {
  const a = document.activeElement;
  if (isText(a) && !isText(e.target) && !e.target.closest('label.field input, label.field textarea')) a.blur();
}, true);
document.addEventListener('focusin', (e) => {
  // opening a dropdown / picker should never leave the keyboard up
  if (e.target.tagName === 'SELECT') { const a = document.activeElement; if (isText(a) && a !== e.target) a.blur(); }
});
