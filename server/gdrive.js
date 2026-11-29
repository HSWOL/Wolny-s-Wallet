// Daily backup to the owner's Google Drive (OAuth 2.0, drive.file scope: the app only sees files it creates).
const crypto = require('crypto');
const { q } = require('./db');
const L = require('./ledger');

const KEY = 'gdrive';
const SCOPE = 'https://www.googleapis.com/auth/drive.file openid email';
const FOLDER_NAME = "Wolny's Wallet Backups";
const REPORT_FOLDER = "Wolny's Wallet Daily Reports";

async function getCfg() {
  const s = await L.getSettings();
  return { enabled: false, hour: 3, keep: 30, report_enabled: false, report_hour: 22, report_keep: 30, ...(s[KEY] || {}) };
}
async function saveCfg(cfg) {
  await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [KEY, JSON.stringify(cfg)]);
}
function publicStatus(cfg) {
  return {
    configured: !!(cfg.client_id && cfg.client_secret),
    client_id: cfg.client_id || '',
    connected: !!cfg.refresh_token,
    email: cfg.email || null,
    enabled: !!cfg.enabled,
    hour: cfg.hour ?? 3,
    keep: cfg.keep ?? 30,
    last_run: cfg.last_run || null,
    last_status: cfg.last_status || null,
    last_file: cfg.last_file || null,
    report_enabled: !!cfg.report_enabled,
    report_hour: cfg.report_hour ?? 22,
    report_keep: cfg.report_keep ?? 30,
    report_last_run: cfg.report_last_run || null,
    report_last_status: cfg.report_last_status || null,
    report_last_file: cfg.report_last_file || null,
  };
}
function redirectUri(req) {
  const host = req.get('host');
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? req.protocol : 'https'}://${host}/api/gdrive/callback`;
}

async function authUrl(req) {
  const cfg = await getCfg();
  if (!cfg.client_id) throw new Error('gdrive_not_configured');
  cfg.oauth_state = crypto.randomBytes(16).toString('hex');
  cfg.redirect_uri = redirectUri(req);
  await saveCfg(cfg);
  const p = new URLSearchParams({
    client_id: cfg.client_id, redirect_uri: cfg.redirect_uri, response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state: cfg.oauth_state,
  });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p.toString();
}

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('google_token: ' + (j.error_description || j.error || r.status));
  return j;
}

async function handleCallback(code, state) {
  const cfg = await getCfg();
  if (!state || state !== cfg.oauth_state) throw new Error('gdrive_bad_state');
  const tok = await tokenRequest({ code, client_id: cfg.client_id, client_secret: cfg.client_secret, redirect_uri: cfg.redirect_uri, grant_type: 'authorization_code' });
  if (tok.refresh_token) cfg.refresh_token = tok.refresh_token;
  if (tok.id_token) {
    try { cfg.email = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString()).email || null; } catch { /* ignore */ }
  }
  delete cfg.oauth_state;
  cfg.enabled = true;
  cfg.folder_id = null;
  await saveCfg(cfg);
}

async function accessToken(cfg) {
  if (!cfg.refresh_token) throw new Error('gdrive_not_connected');
  const tok = await tokenRequest({ client_id: cfg.client_id, client_secret: cfg.client_secret, refresh_token: cfg.refresh_token, grant_type: 'refresh_token' });
  return tok.access_token;
}

async function gfetch(token, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { authorization: 'Bearer ' + token, ...(opts.headers || {}) } });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(`google_drive ${r.status}: ${t.slice(0, 200)}`); }
  return r.status === 204 ? null : r.json();
}

async function ensureFolder(token, cfg, key = 'folder_id', name = FOLDER_NAME) {
  if (cfg[key]) {
    try { const f = await gfetch(token, `https://www.googleapis.com/drive/v3/files/${cfg[key]}?fields=id,trashed`); if (f && !f.trashed) return cfg[key]; } catch { /* recreate */ }
  }
  const f = await gfetch(token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }),
  });
  cfg[key] = f.id;
  return f.id;
}

async function upload(token, folder, name, mime, buf) {
  const boundary = 'wwb' + crypto.randomBytes(8).toString('hex');
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [folder], mimeType: mime })}\r\n--${boundary}\r\nContent-Type: ${mime}\r\n\r\n`),
    buf,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  return gfetch(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size', {
    method: 'POST', headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body,
  });
}
async function prune(token, folder, keep) {
  const list = await gfetch(token, `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(`'${folder}' in parents and trashed=false`)}&orderBy=createdTime desc&fields=files(id,name)&pageSize=500`);
  for (const f of (list.files || []).slice(Math.max(1, Number(keep) || 30))) await gfetch(token, `https://www.googleapis.com/drive/v3/files/${f.id}`, { method: 'DELETE' }).catch(() => {});
}

// Daily PDF snapshot (wallets, debts, savings, investments) into its own folder, keeping the newest N.
async function runReport() {
  const cfg = await getCfg();
  try {
    const token = await accessToken(cfg);
    const folder = await ensureFolder(token, cfg, 'report_folder_id', REPORT_FOLDER);
    const pdf = await require('./report').buildReportPdf(await L.loadAll());
    const name = `wolnys-wallet-report-${L.today()}-${L.nowTime().replace(':', '')}.pdf`;
    const up = await upload(token, folder, name, 'application/pdf', pdf);
    await prune(token, folder, cfg.report_keep);
    Object.assign(cfg, { report_last_run: new Date().toISOString(), report_last_day: L.today(), report_last_status: 'ok', report_last_file: up.name });
    await saveCfg(cfg);
    return { ok: true, file: up.name };
  } catch (e) {
    Object.assign(cfg, { report_last_run: new Date().toISOString(), report_last_day: L.today(), report_last_status: 'error: ' + e.message });
    await saveCfg(cfg);
    throw e;
  }
}

async function runBackup(buildBackup) {
  const cfg = await getCfg();
  try {
    const token = await accessToken(cfg);
    const folder = await ensureFolder(token, cfg);
    const data = await buildBackup({ attachments: true });
    const name = `wolnys-wallet-backup-${L.today()}-${L.nowTime().replace(':', '')}.json`;
    const up = await upload(token, folder, name, 'application/json', Buffer.from(JSON.stringify(data)));
    await prune(token, folder, cfg.keep); // keep only the newest N backups
    Object.assign(cfg, { last_run: new Date().toISOString(), last_day: L.today(), last_status: 'ok', last_file: up.name });
    await saveCfg(cfg);
    return { ok: true, file: up.name };
  } catch (e) {
    Object.assign(cfg, { last_run: new Date().toISOString(), last_day: L.today(), last_status: 'error: ' + e.message });
    await saveCfg(cfg);
    throw e;
  }
}

function startGdriveScheduler(buildBackup) {
  const tick = async () => {
    try {
      const cfg = await getCfg();
      if (!cfg.refresh_token) return;
      const hourNow = Number(L.nowTime().slice(0, 2));
      if (cfg.enabled && cfg.last_day !== L.today() && hourNow >= Number(cfg.hour ?? 3)) {
        await runBackup(buildBackup).then(() => console.log('gdrive backup done')).catch((e) => console.error('gdrive backup', e.message));
      }
      const c2 = await getCfg();
      if (c2.report_enabled && c2.report_last_day !== L.today() && hourNow >= Number(c2.report_hour ?? 22)) {
        await runReport().then(() => console.log('gdrive report done')).catch((e) => console.error('gdrive report', e.message));
      }
    } catch (e) { console.error('gdrive', e.message); }
  };
  setInterval(tick, 15 * 60 * 1000);
  setTimeout(tick, 60 * 1000);
}

module.exports = { KEY, getCfg, saveCfg, publicStatus, authUrl, handleCallback, runBackup, runReport, startGdriveScheduler, redirectUri };
