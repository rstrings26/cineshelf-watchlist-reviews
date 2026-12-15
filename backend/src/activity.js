const { col, capabilities } = require('./db');

// The live feed. Every public shelf action is written to the "activity" collection.
// On a replica set (Atlas) a MongoDB CHANGE STREAM pushes each new row to every open browser.
// On a plain single server, which has no change streams, we fall back to a light 2 second poll.

async function logActivity(entry, session) {
  await col('activity').insertOne({ ...entry, at: new Date() }, { session });
}

const shape = (d) => ({
  id: String(d._id),
  type: d.type,
  user: d.user,
  movieId: String(d.movieId),
  title: d.title,
  year: d.year || null,
  posterUrl: d.posterUrl || '',
  rating: d.rating || null,
  at: d.at
});

async function recent(limit = 12) {
  const rows = await col('activity').find().sort({ at: -1 }).limit(limit).toArray();
  return rows.map(shape);
}

// First start on an empty feed: fill it from the latest public entries so it is never blank.
async function backfill() {
  if (await col('activity').estimatedDocumentCount()) return;
  const rows = await col('watchlist').aggregate([
    { $match: { isPublic: true, status: 'watched' } },
    { $sort: { updatedAt: -1 } },
    { $limit: 10 },
    { $lookup: { from: 'movies', localField: 'movieId', foreignField: '_id', as: 'm' } },
    { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u' } },
    { $unwind: '$m' },
    { $unwind: '$u' }
  ]).toArray();
  if (!rows.length) return;
  const now = Date.now();
  await col('activity').insertMany(rows.reverse().map((e, i) => ({
    type: e.review ? 'reviewed' : 'watched',
    user: e.u.name.split(' ')[0], userId: e.userId, movieId: e.movieId,
    title: e.m.title, year: e.m.year, posterUrl: e.m.posterUrl, rating: e.rating,
    at: new Date(now - (rows.length - i) * 11 * 60 * 1000)
  })));
}

// ---- pushing new rows to the browsers (Server-Sent Events) ----
const clients = new Set();
let stream = null;
let poller = null;
let lastSeen = new Date();

function send(doc) {
  const data = `data: ${JSON.stringify(shape(doc))}\n\n`;
  for (const res of clients) res.write(data);
}

function startChangeStream() {
  try {
    stream = col('activity').watch([{ $match: { operationType: 'insert' } }]);
  } catch { stream = null; return; }
  stream.on('change', (change) => send(change.fullDocument));
  stream.on('error', () => {
    stream = null;
    if (clients.size) setTimeout(ensureWatcher, 3000);
  });
}

function startPolling() {
  lastSeen = new Date();
  poller = setInterval(async () => {
    try {
      const rows = await col('activity').find({ at: { $gt: lastSeen } }).sort({ at: 1 }).toArray();
      for (const d of rows) { lastSeen = d.at; send(d); }
    } catch { /* database restarting: try again on the next tick */ }
  }, 2000);
}

function ensureWatcher() {
  if (stream || poller) return;
  if (capabilities().changeStreams) startChangeStream(); else startPolling();
}

function stopWatcher() {
  if (stream) { stream.close().catch(() => {}); stream = null; }
  if (poller) { clearInterval(poller); poller = null; }
}

const MAX_CLIENTS = 200;

function subscribe(req, res) {
  if (clients.size >= MAX_CLIENTS) { res.status(503).end(); return; }
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',   // no-transform keeps compression from buffering the stream
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  res.write(`retry: 3000\n\n`);
  clients.add(res);
  ensureWatcher();
  const beat = setInterval(() => res.write(': ping\n\n'), 25000);   // keeps proxies from closing an idle stream
  req.on('close', () => {
    clearInterval(beat);
    clients.delete(res);
    if (!clients.size) stopWatcher();
  });
}

const mode = () => (capabilities().changeStreams ? 'change-stream' : 'polling');

module.exports = { logActivity, recent, backfill, subscribe, mode };
