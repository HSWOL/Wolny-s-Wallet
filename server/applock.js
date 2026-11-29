// App lock: Face ID / fingerprint (WebAuthn platform authenticator) with a PIN fallback.
// When the lock is on, every API call needs a short-lived "unlocked" cookie that slides with use,
// so the app locks itself after N idle minutes. Logging in with the password also unlocks.
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { q } = require('./db');
const L = require('./ledger');

const KEY = 'applock'; // secret part (pin hash, credentials) — never sent to the client or put in backups
const COOKIE = 'ww_unlock';
const RP_NAME = "Wolny's Wallet";

async function getSecretCfg() {
  const s = await L.getSettings();
  return { credentials: [], ...(s[KEY] || {}) };
}
async function saveSecretCfg(cfg) {
  await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [KEY, JSON.stringify(cfg)]);
}
async function publicCfg() {
  const s = await L.getSettings();
  return { enabled: false, timeout_min: 5, privacy_on_open: false, ...(s.lock || {}) };
}

let secret = null;
async function getSecret() {
  if (secret) return secret;
  const s = await L.getSettings();
  secret = 'unlock:' + (process.env.JWT_SECRET || s.jwt_secret || 'x');
  return secret;
}
const cookieOpts = (req, minutes) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', maxAge: minutes * 60 * 1000, path: '/' });

async function grant(req, res) {
  const cfg = await publicCfg();
  const min = Math.max(1, Number(cfg.timeout_min) || 5);
  const token = jwt.sign({ uid: req.user?.id || 0 }, await getSecret(), { expiresIn: min * 60 });
  res.cookie(COOKIE, token, cookieOpts(req, min));
}

// middleware: runs after requireAuth
const OPEN = ['/lock/', '/auth/', '/health'];
async function requireUnlocked(req, res, next) {
  try {
    if (OPEN.some((p) => req.path.startsWith(p))) return next();
    const cfg = await publicCfg();
    if (!cfg.enabled) return next();
    const sc = await getSecretCfg();
    if (!sc.pin_hash && !sc.credentials.length) return next(); // nothing to unlock with
    const tok = req.cookies[COOKIE];
    if (tok) {
      try { jwt.verify(tok, await getSecret()); await grant(req, res); return next(); } catch { /* expired */ }
    }
    res.status(423).json({ error: 'locked' });
  } catch (e) { next(e); }
}

const rpID = (req) => String(req.get('host') || '').split(':')[0];
const origin = (req) => {
  const host = req.get('host');
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? req.protocol : 'https'}://${host}`;
};

let pinFails = 0;
function routes(r) {
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const sw = () => require('@simplewebauthn/server');

  r.get('/lock/status', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    const cfg = await publicCfg();
    res.json({ ...cfg, has_pin: !!sc.pin_hash, pin_len: sc.pin_len || null, credentials: sc.credentials.map((c) => ({ id: c.id, name: c.name, created_at: c.created_at })) });
  }));

  r.put('/lock/config', wrap(async (req, res) => {
    const b = req.body || {};
    const cfg = await publicCfg();
    const next = { ...cfg };
    if (b.enabled !== undefined) next.enabled = !!b.enabled;
    if (b.timeout_min !== undefined) next.timeout_min = Math.min(240, Math.max(1, Number(b.timeout_min) || 5));
    if (b.privacy_on_open !== undefined) next.privacy_on_open = !!b.privacy_on_open;
    const sc = await getSecretCfg();
    if (next.enabled && !sc.pin_hash) return res.status(400).json({ error: 'pin_required' });
    await q('INSERT INTO settings (k,v) VALUES (?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', ['lock', JSON.stringify(next)]);
    await grant(req, res);
    res.json(next);
  }));

  r.put('/lock/pin', wrap(async (req, res) => {
    const pin = String((req.body || {}).pin || '');
    if (!/^\d{4,8}$/.test(pin)) return res.status(400).json({ error: 'pin_invalid' });
    const sc = await getSecretCfg();
    sc.pin_hash = bcrypt.hashSync(pin, 10);
    sc.pin_len = pin.length;
    await saveSecretCfg(sc);
    await grant(req, res);
    res.json({ ok: true });
  }));

  r.post('/lock/pin', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    if (!sc.pin_hash) return res.status(400).json({ error: 'pin_not_set' });
    if (bcrypt.compareSync(String((req.body || {}).pin || ''), sc.pin_hash)) {
      pinFails = 0;
      await grant(req, res);
      return res.json({ ok: true });
    }
    pinFails++;
    if (pinFails >= 5) { // too many wrong PINs: sign out, the password is needed again
      pinFails = 0;
      res.clearCookie('ww_session', { path: '/' });
      return res.status(401).json({ error: 'pin_locked_out' });
    }
    res.status(400).json({ error: 'pin_wrong', left: 5 - pinFails });
  }));

  r.post('/lock/register/options', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    const opts = await sw().generateRegistrationOptions({
      rpName: RP_NAME, rpID: rpID(req), userName: req.user.username, userDisplayName: req.user.username,
      userID: new TextEncoder().encode('ww-user-' + req.user.id),
      attestationType: 'none',
      excludeCredentials: sc.credentials.map((c) => ({ id: c.id, transports: c.transports })),
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    });
    sc.challenge = opts.challenge;
    await saveSecretCfg(sc);
    res.json(opts);
  }));

  r.post('/lock/register/verify', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    const v = await sw().verifyRegistrationResponse({
      response: req.body.response, expectedChallenge: sc.challenge, expectedOrigin: origin(req), expectedRPID: rpID(req), requireUserVerification: true,
    });
    if (!v.verified) return res.status(400).json({ error: 'webauthn_failed' });
    const c = v.registrationInfo.credential;
    sc.credentials = sc.credentials.filter((x) => x.id !== c.id);
    sc.credentials.push({ id: c.id, publicKey: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports || req.body.response?.response?.transports || [], name: String(req.body.name || '').slice(0, 60) || 'Device', created_at: new Date().toISOString() });
    delete sc.challenge;
    await saveSecretCfg(sc);
    await grant(req, res);
    res.json({ ok: true });
  }));

  r.post('/lock/auth/options', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    if (!sc.credentials.length) return res.status(400).json({ error: 'no_credentials' });
    const opts = await sw().generateAuthenticationOptions({
      rpID: rpID(req), userVerification: 'required',
      allowCredentials: sc.credentials.map((c) => ({ id: c.id, transports: c.transports })),
    });
    sc.challenge = opts.challenge;
    await saveSecretCfg(sc);
    res.json(opts);
  }));

  r.post('/lock/auth/verify', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    const resp = req.body.response || {};
    const cred = sc.credentials.find((c) => c.id === resp.id);
    if (!cred || !sc.challenge) return res.status(400).json({ error: 'webauthn_failed' });
    const v = await sw().verifyAuthenticationResponse({
      response: resp, expectedChallenge: sc.challenge, expectedOrigin: origin(req), expectedRPID: rpID(req), requireUserVerification: true,
      credential: { id: cred.id, publicKey: new Uint8Array(Buffer.from(cred.publicKey, 'base64url')), counter: cred.counter, transports: cred.transports },
    });
    delete sc.challenge;
    if (!v.verified) { await saveSecretCfg(sc); return res.status(400).json({ error: 'webauthn_failed' }); }
    cred.counter = v.authenticationInfo.newCounter;
    await saveSecretCfg(sc);
    pinFails = 0;
    await grant(req, res);
    res.json({ ok: true });
  }));

  r.delete('/lock/credentials/:id', wrap(async (req, res) => {
    const sc = await getSecretCfg();
    sc.credentials = sc.credentials.filter((c) => c.id !== req.params.id);
    await saveSecretCfg(sc);
    res.json({ ok: true });
  }));

  r.post('/lock/now', (req, res) => { res.clearCookie(COOKIE, { path: '/' }); res.json({ ok: true }); });
}

module.exports = { KEY, routes, requireUnlocked, grant };
