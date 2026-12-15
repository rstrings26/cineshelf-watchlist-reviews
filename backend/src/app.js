const path = require('path');
const express = require('express');
const compression = require('compression');
const config = require('./config');
const { ping, isReady, capabilities } = require('./db');

const app = express();
app.disable('x-powered-by');
// Behind Railway's proxy: use the real visitor address for the sign-in rate limit.
if (config.prod) app.set('trust proxy', 1);
app.use(compression());
app.use(express.json({ limit: '50kb' }));

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin'
  });
  next();
});

// Very small in-memory limiter for sign-in and sign-up: 30 attempts per 15 minutes per address.
const attempts = new Map();
app.use('/api/auth', (req, res, next) => {
  if (req.method !== 'POST') return next();
  const now = Date.now();
  const entry = attempts.get(req.ip);
  if (!entry || now > entry.reset) attempts.set(req.ip, { count: 1, reset: now + 15 * 60 * 1000 });
  else if (++entry.count > 30) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
  next();
});

app.get('/api/health', async (req, res) => {
  try {
    await ping();
    res.json({ status: 'ok', mongodb: 'reachable', demoLogin: config.demoLogin, ...capabilities() });
  } catch {
    res.status(503).json({ status: 'degraded', mongodb: 'unreachable', demoLogin: config.demoLogin });
  }
});

// While the database is still starting (or unreachable) answer clearly instead of crashing.
app.use('/api', (req, res, next) => {
  if (req.path === '/health' || isReady()) return next();
  res.status(503).json({ error: 'The database is starting up. Please try again in a moment.' });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/movies', require('./routes/movies'));
app.use('/api/watchlist', require('./routes/watchlist'));
app.use('/api/reviews', require('./routes/reviews'));
app.use('/api/stats', require('./routes/stats'));
app.use('/api/discover', require('./routes/discover'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint not found.' }));

// The website itself (frontend folder), so one command serves everything.
const frontend = path.join(__dirname, '..', '..', 'frontend');
// Posters and fonts never change under the same name, so browsers may keep them for a month.
// Scripts and styles are revalidated (cheap 304) so updates show up straight away.
app.use(express.static(frontend, {
  etag: true,
  setHeaders(res, file) {
    if (/[\\/](posters|fonts)[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
    else res.setHeader('Cache-Control', 'no-cache');
  }
}));
app.get('*', (req, res) => res.sendFile(path.join(frontend, 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, details: err.details });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON in request body.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large.' });
  if (err.code === 121) return res.status(400).json({ error: 'The database rejected this data as invalid.' });

  console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}:`, err.name, err.message);
  const dbDown = /Server ?Selection|Network|Topology/.test(err.name);
  res.status(dbDown ? 503 : 500).json({ error: dbDown ? 'Database is temporarily unavailable.' : 'Something went wrong on our side.' });
});

module.exports = app;
