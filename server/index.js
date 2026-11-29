const path = require('path');
const fs = require('fs');
// Optional local .env (never committed)
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}
const express = require('express');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const { migrate } = require('./schema');
const { startScheduler } = require('./notify');

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression());
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});
app.use('/api/restore', (req, res, next) => next());
app.use('/api', (req, res, next) => (req.path === '/restore' ? next() : express.json({ limit: '40mb' })(req, res, next)));

let ready = false;
let bootError = null;
app.use('/api', (req, res, next) => {
  if (bootError) return res.status(503).json({ error: 'db_unavailable', detail: bootError });
  if (!ready) return res.status(503).json({ error: 'starting' });
  next();
});
app.get('/adhan/:n.mp3', (req, res, next) => require('./prayer').audio(req, res).catch(next));
app.use('/api', require('./api'));
app.use('/api', (err, req, res, next) => {
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || 'server_error' });
});

const dist = path.join(__dirname, '..', 'dist');
app.use(express.static(dist, {
  index: false,
  setHeaders: (res, file) => {
    if (file.endsWith('sw.js') || file.endsWith('.html') || file.endsWith('manifest.webmanifest')) res.setHeader('Cache-Control', 'no-cache');
    else if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  },
}));
app.get('*', (req, res) => {
  const file = path.join(dist, 'index.html');
  if (fs.existsSync(file)) { res.setHeader('Cache-Control', 'no-cache'); return res.sendFile(file); }
  res.status(200).send("Wolny's Wallet server is running. Frontend build not found.");
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Wolny's Wallet on :${port}`));

(async function boot(attempt = 1) {
  try {
    await migrate();
    ready = true; bootError = null;
    startScheduler();
    require('./gdrive').startGdriveScheduler(require('./api').buildBackup);
    require('./prices').startPriceScheduler();
    require('./prayer').startPrayerScheduler();
    const runPay = () => require('./api').runPayouts().then((n) => n && console.log('payouts', n)).catch((e) => console.error('payouts', e.message));
    setTimeout(runPay, 30 * 1000); setInterval(runPay, 60 * 60 * 1000);
    console.log('DB ready');
  } catch (e) {
    console.error('DB boot failed', e.message);
    bootError = e.code || e.message;
    if (attempt < 30) setTimeout(() => boot(attempt + 1), 5000 * Math.min(attempt, 6));
  }
})();
