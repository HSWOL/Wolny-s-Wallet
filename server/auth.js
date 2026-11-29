const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { q, one } = require('./db');

let secret = process.env.JWT_SECRET || null;
async function getSecret() {
  if (secret) return secret;
  const row = await one("SELECT v FROM settings WHERE k='jwt_secret'");
  if (row) secret = JSON.parse(row.v);
  else {
    secret = crypto.randomBytes(48).toString('hex');
    await q("INSERT INTO settings (k,v) VALUES ('jwt_secret',?)", [JSON.stringify(secret)]);
  }
  return secret;
}

const attempts = new Map();
function tooMany(ip) {
  const a = attempts.get(ip) || { c: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60 * 1000) { attempts.delete(ip); return false; }
  return a.c >= 8;
}
function fail(ip) {
  const a = attempts.get(ip) || { c: 0, t: Date.now() };
  a.c++; attempts.set(ip, a);
}

const COOKIE = 'ww_session';
const cookieOpts = (req) => ({ httpOnly: true, sameSite: 'lax', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', maxAge: 30 * 24 * 3600 * 1000, path: '/' });

async function login(req, res) {
  const ip = req.headers['x-forwarded-for'] || req.ip;
  if (tooMany(ip)) return res.status(429).json({ error: 'too_many_attempts' });
  const { username, password } = req.body || {};
  const u = await one('SELECT * FROM users WHERE username=?', [String(username || '').trim()]);
  if (!u || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    fail(ip);
    return res.status(401).json({ error: 'invalid_credentials' });
  }
  attempts.delete(ip);
  const token = jwt.sign({ uid: u.id, v: u.password_hash.slice(-10) }, await getSecret(), { expiresIn: '30d' });
  res.cookie(COOKIE, token, cookieOpts(req));
  await require('./applock').grant(req, res);
  res.json({ ok: true, username: u.username });
}

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies[COOKIE];
    if (!token) return res.status(401).json({ error: 'unauthorized' });
    const p = jwt.verify(token, await getSecret());
    const u = await one('SELECT id, username, password_hash FROM users WHERE id=?', [p.uid]);
    if (!u || u.password_hash.slice(-10) !== p.v) return res.status(401).json({ error: 'unauthorized' });
    req.user = { id: u.id, username: u.username };
    next();
  } catch {
    res.status(401).json({ error: 'unauthorized' });
  }
}

function logout(req, res) {
  res.clearCookie(COOKIE, { path: '/' });
  res.clearCookie('ww_unlock', { path: '/' });
  res.json({ ok: true });
}

async function changePassword(req, res) {
  const { current, password, username } = req.body || {};
  const u = await one('SELECT * FROM users WHERE id=?', [req.user.id]);
  if (!bcrypt.compareSync(String(current || ''), u.password_hash)) return res.status(400).json({ error: 'wrong_password' });
  const newName = (username || u.username).trim();
  if (password && String(password).length < 8) return res.status(400).json({ error: 'password_too_short' });
  const hash = password ? bcrypt.hashSync(String(password), 10) : u.password_hash;
  await q('UPDATE users SET username=?, password_hash=? WHERE id=?', [newName, hash, u.id]);
  const token = jwt.sign({ uid: u.id, v: hash.slice(-10) }, await getSecret(), { expiresIn: '30d' });
  res.cookie(COOKIE, token, cookieOpts(req));
  res.json({ ok: true, username: newName });
}

module.exports = { login, logout, requireAuth, changePassword, getSecret };
