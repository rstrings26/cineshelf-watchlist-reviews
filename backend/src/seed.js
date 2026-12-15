// Fills the database with a starter catalogue, demo accounts and sample activity.
//   node src/seed.js            seeds only when the database is empty
//   node src/seed.js --reset    wipes users, films and watchlists first
const { ObjectId } = require('mongodb');
const config = require('./config');
const { connect, col, close } = require('./db');
const { hashPassword } = require('./middleware/auth');
const { recomputeMovieStats } = require('./movieStats');
const movieRows = require('./data/movies');
const crypto = require('crypto');
let posters = {};
try { posters = require('./data/posters.json'); } catch { /* posters are optional */ }

// Development accounts (documented in the README). Never use these on a public server.
const ADMIN = { name: 'CineShelf Admin', email: 'admin@cineshelf.dev', password: 'Admin@12345' };
const DEMO = { name: 'Demo Viewer', email: 'demo@cineshelf.dev', password: 'Demo@12345' };
const COMMUNITY = ['Aisha Khan', 'Bilal Ahmed', 'Sara Malik', 'Omar Farooq', 'Zainab Ali', 'Hamza Sheikh', 'Maryam Noor', 'Usman Tariq', 'Fatima Raza']
  .map((name) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@cineshelf.dev`, password: 'Demo@12345' }));

// Small deterministic random generator so every seed run produces the same data.
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261214);
const pick = (list) => list[Math.floor(rand() * list.length)];
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const daysAgo = (n) => new Date(Date.now() - n * 24 * 3600 * 1000);

const REVIEWS = {
  low: ['Never quite got going for me.', 'Looks great, but I was waiting for it to end.', 'Good idea, uneven execution.', 'Not as good as everyone says.'],
  mid: ['Solid watch, though I probably will not rewatch it.', 'Strong first half, a little long overall.', 'Enjoyable, with a few moments that really stood out.', 'Worth seeing once for the performances.'],
  high: ['Rewatched it last weekend and it still holds up.', 'Beautifully made. I noticed new details the second time.', 'Easily one of my favourites. Watch it on the biggest screen you have.', 'The ending stayed with me for days.', 'Everything works: story, music and cast.']
};
const tier = (r) => (r <= 4 ? 'low' : r <= 7 ? 'mid' : 'high');

// A hand-made watchlist so the demo account's statistics page looks real.
const DEMO_ENTRIES = [
  ['Inception', 'watched', 9, 'Dreams inside dreams, and it never loses the plot. The score is half the film.', true, 62],
  ['Interstellar', 'watched', 9, 'The docking scene alone is worth the runtime. Cried at the bookshelf.', true, 48],
  ['The Dark Knight', 'watched', 10, 'The interrogation scene is perfect. Ledger carries the whole film.', true, 40],
  ['Parasite', 'watched', 9, 'Starts as a comedy and quietly turns into something much darker.', false, 33],
  ['Whiplash', 'watched', 8, 'Exhausting in the best way. I watched the last ten minutes holding my breath.', false, 27],
  ['3 Idiots', 'watched', 9, 'Funny and warm. I recommend it to anyone who is stuck in the wrong degree.', true, 21],
  ['The Shawshank Redemption', 'watched', 10, 'Patient, hopeful and never preachy.', true, 90],
  ['Spirited Away', 'watched', 8, 'Every frame feels hand-made. The bathhouse is unforgettable.', false, 75],
  ['The Grand Budapest Hotel', 'watched', 7, 'Gorgeous to look at, and funnier than it first seems.', false, 120],
  ['Joker', 'watched', 6, 'Brilliant performance, but I wanted a little more from the story.', false, 150],
  ['Get Out', 'watched', 8, 'Tense, clever and full of details you spot on a second viewing.', false, 15],
  ['Dangal', 'watched', 8, 'The wrestling scenes are thrilling and the family story lands.', false, 9],
  ['Coco', 'watched', 9, 'Went in for the animation, stayed for the music, left in tears.', true, 5],
  ['Fight Club', 'watched', 7, null, false, 200],
  ['The Matrix', 'watching', null, null, false, null],
  ['Dune', 'watching', null, null, false, null],
  ['Oppenheimer', 'plan', null, null, false, null],
  ['Everything Everywhere All at Once', 'plan', null, null, false, null],
  ['Joyland', 'plan', null, null, false, null],
  ['Mad Max: Fury Road', 'plan', null, null, false, null]
];

// Seeds an already-connected database. Returns false when it already has data (and reset is off).
async function seed({ reset = false } = {}) {
  if (reset) {
    await Promise.all(['watchlist', 'movies', 'users'].map((n) => col(n).deleteMany({})));
    console.log('Existing data removed.');
  } else if (await col('movies').estimatedDocumentCount()) {
    console.log('Database already has data. Use "npm run reset" to start over.');
    return false;
  }
  // On a public server the admin password comes from ADMIN_PASSWORD (or is random and printed once),
  // and the shared demo password is only used when DEMO_LOGIN=true.
  if (config.prod) {
    ADMIN.password = config.adminPassword || crypto.randomBytes(9).toString('base64url') + 'a1';
    if (!config.demoLogin) { const r = crypto.randomBytes(12).toString('base64url') + 'a1'; DEMO.password = r; COMMUNITY.forEach((c) => { c.password = r; }); }
  }

  const now = new Date();
  const people = [{ ...ADMIN, role: 'admin' }, { ...DEMO, role: 'member' }, ...COMMUNITY.map((c) => ({ ...c, role: 'member' }))];
  // scrypt is deliberately slow, so hash the shared demo password once and reuse it.
  const sharedHash = hashPassword(DEMO.password);
  const users = people.map((p, i) => ({
    _id: new ObjectId(),
    name: p.name,
    email: p.email,
    passwordHash: p.password === DEMO.password ? sharedHash : hashPassword(p.password),
    role: p.role,
    createdAt: daysAgo(300 - i * 20)
  }));
  await col('users').insertMany(users);

  const movies = movieRows.map(([title, year, director, runtime, genres, cast, synopsis], i) => ({
    _id: new ObjectId(), title, year, director, runtime, genres, cast, synopsis,
    ...(posters[`${title}|${year}`] ? { posterUrl: posters[`${title}|${year}`] } : {}),
    ratingAvg: 0, ratingCount: 0, watchedCount: 0, listCount: 0, reviewCount: 0,
    // Deterministic "how well loved is it" used only to bias the sample ratings.
    _quality: 6.3 + ((i * 37) % 28) / 10,
    createdAt: now
  }));
  await col('movies').insertMany(movies.map(({ _quality, ...m }) => m));
  const byTitle = new Map(movies.map((m) => [m.title, m]));

  const entries = [];
  const community = users.slice(2);

  // Community activity
  for (const user of community) {
    const count = 14 + Math.floor(rand() * 9);
    const chosen = [...movies].sort(() => rand() - 0.5).slice(0, count);
    for (const m of chosen) {
      const roll = rand();
      const status = roll < 0.72 ? 'watched' : roll < 0.86 ? 'watching' : 'plan';
      const when = daysAgo(Math.floor(rand() * 330));
      const entry = { userId: user._id, movieId: m._id, status, isPublic: rand() < 0.92, favorite: false, createdAt: when, updatedAt: when };
      if (status === 'watched') {
        entry.rating = clamp(Math.round(m._quality + (rand() - 0.5) * 3.2), 1, 10);
        entry.watchedOn = new Date(Date.UTC(when.getUTCFullYear(), when.getUTCMonth(), when.getUTCDate()));
        entry.favorite = entry.rating >= 9 && rand() < 0.5;
        if (rand() < 0.55) entry.review = pick(REVIEWS[tier(entry.rating)]);
      }
      entries.push(entry);
    }
  }

  // Demo account
  const demo = users[1];
  for (const [title, status, rating, review, favorite, ago] of DEMO_ENTRIES) {
    const m = byTitle.get(title);
    const when = daysAgo(ago === null ? 3 : ago);
    const entry = { userId: demo._id, movieId: m._id, status, isPublic: true, favorite, createdAt: when, updatedAt: when };
    if (status === 'watched') {
      entry.watchedOn = new Date(Date.UTC(when.getUTCFullYear(), when.getUTCMonth(), when.getUTCDate()));
      if (rating) entry.rating = rating;
      if (review) entry.review = review;
    }
    entries.push(entry);
  }

  // "Helpful" votes from other members on public reviews
  const everyone = users.map((u) => u._id);
  for (const e of entries) {
    if (!e.review || !e.isPublic) continue;
    const likers = everyone.filter((id) => String(id) !== String(e.userId) && rand() < 0.22);
    if (likers.length) e.likes = likers;
  }

  await col('watchlist').insertMany(entries);
  for (const m of movies) await recomputeMovieStats(m._id);

  console.log(`Seeded ${users.length} users, ${movies.length} films and ${entries.length} watchlist entries into "${config.dbName}".`);
  console.log(`  Admin: ${ADMIN.email} / ${ADMIN.password}`);
  if (!config.prod || config.demoLogin) console.log(`  Demo : ${DEMO.email} / ${DEMO.password}`);
  return true;
}

module.exports = { seed };

if (require.main === module) {
  (async () => {
    await connect();
    await seed({ reset: process.argv.includes('--reset') });
    await close();
  })().catch((e) => { console.error(e); process.exit(1); });
}
