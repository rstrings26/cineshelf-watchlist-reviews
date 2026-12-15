// Integration tests. They need MongoDB running (scripts\start-mongo.ps1) and use their own
// database called "cineshelf_test", which is emptied first and dropped at the end.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { connect, col, close } = require('../src/db');
const { hashPassword } = require('../src/middleware/auth');
const { recomputeMovieStats } = require('../src/movieStats');

const URI = process.env.MONGODB_URI || 'mongodb://localhost:27117';
let server, base;
const tokens = {};
const ids = {};

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json };
}

before(async () => {
  const database = await connect(URI, 'cineshelf_test');
  await Promise.all(['watchlist', 'movies', 'users'].map((n) => database.collection(n).deleteMany({})));
  await col('users').insertOne({ name: 'Test Admin', email: 'admin@test.dev', passwordHash: hashPassword('Admin12345'), role: 'admin', createdAt: new Date() });
  const movie = (title, year, genres) => ({
    title, year, director: 'Test Director', genres, cast: ['A Actor'], runtime: 100, synopsis: 'x',
    ratingAvg: 0, ratingCount: 0, watchedCount: 0, listCount: 0, reviewCount: 0, createdAt: new Date()
  });
  const r = await col('movies').insertMany([movie('Inception', 2010, ['Sci-Fi', 'Thriller']), movie('Interstellar', 2014, ['Sci-Fi', 'Drama']), movie('Casablanca', 1942, ['Drama', 'Romance'])]);
  ids.inception = String(r.insertedIds[0]);
  ids.interstellar = String(r.insertedIds[1]);
  ids.casablanca = String(r.insertedIds[2]);

  const app = require('../src/app');
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await col('users').drop().catch(() => {});
  await require('../src/db').col('movies').drop().catch(() => {});
  await require('../src/db').col('watchlist').drop().catch(() => {});
  await close();
});

test('health check reports MongoDB as reachable', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.mongodb, 'reachable');
});

test('registration validates input and rejects duplicates', async () => {
  assert.equal((await call('POST', '/api/auth/register', { body: { name: 'Ali', email: 'ali@test.dev', password: 'short' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { body: { name: 'Ali', email: 'ali@test.dev', password: 'onlyletters' } })).status, 400);
  assert.equal((await call('POST', '/api/auth/register', { body: { name: 'Ali', email: 'not-an-email', password: 'Passw0rd123' } })).status, 400);

  const ok = await call('POST', '/api/auth/register', { body: { name: 'Ali', email: 'ali@test.dev', password: 'Passw0rd123' } });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.role, 'member');
  assert.equal(ok.body.user.passwordHash, undefined);
  tokens.ali = ok.body.token;

  const dup = await call('POST', '/api/auth/register', { body: { name: 'Ali Again', email: 'ALI@test.dev', password: 'Passw0rd123' } });
  assert.equal(dup.status, 409);

  const stored = await col('users').findOne({ email: 'ali@test.dev' });
  assert.ok(!stored.passwordHash.includes('Passw0rd123'), 'password must be hashed');

  const sara = await call('POST', '/api/auth/register', { body: { name: 'Sara', email: 'sara@test.dev', password: 'Passw0rd123' } });
  tokens.sara = sara.body.token;
});

test('login works, wrong password and missing token are rejected', async () => {
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'ali@test.dev', password: 'WrongPass1' } })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { body: { email: 'nobody@test.dev', password: 'Passw0rd123' } })).status, 401);
  const admin = await call('POST', '/api/auth/login', { body: { email: 'admin@test.dev', password: 'Admin12345' } });
  assert.equal(admin.status, 200);
  tokens.admin = admin.body.token;
  assert.equal((await call('GET', '/api/auth/me')).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { token: tokens.ali })).body.user.email, 'ali@test.dev');
  assert.equal((await call('GET', '/api/auth/me', { token: 'garbage' })).status, 401);
});

test('catalogue: list, search, filter, paginate', async () => {
  const all = await call('GET', '/api/movies');
  assert.equal(all.body.total, 3);
  assert.equal((await call('GET', '/api/movies?q=inception')).body.data[0].title, 'Inception');
  assert.equal((await call('GET', '/api/movies?q=incep')).body.data[0].title, 'Inception', 'partial words fall back to regex');
  assert.equal((await call('GET', '/api/movies?genre=Drama')).body.total, 2);
  assert.equal((await call('GET', '/api/movies?year=1942')).body.data[0].title, 'Casablanca');
  const paged = await call('GET', '/api/movies?limit=2&page=2&sort=title');
  assert.equal(paged.body.data.length, 1);
  assert.equal(paged.body.totalPages, 2);
  assert.equal((await call('GET', '/api/movies/' + ids.inception)).body.title, 'Inception');
  assert.equal((await call('GET', '/api/movies/not-an-id')).status, 400);
  assert.equal((await call('GET', '/api/movies/aaaaaaaaaaaaaaaaaaaaaaaa')).status, 404);
});

test('query strings cannot carry MongoDB operators', async () => {
  assert.equal((await call('GET', '/api/movies?q[$ne]=x')).status, 400);
  assert.equal((await call('GET', '/api/movies?genre[$gt]=')).status, 400);
  assert.equal((await call('GET', '/api/movies?sort=bogus')).status, 400);
});

test('only admins can change the catalogue', async () => {
  const film = { title: 'New Film', year: 2024, director: 'D', genres: ['Drama'], runtime: 90, cast: ['X', 'Y'], synopsis: 'ok' };
  assert.equal((await call('POST', '/api/movies', { body: film })).status, 401);
  assert.equal((await call('POST', '/api/movies', { token: tokens.ali, body: film })).status, 403);
  const created = await call('POST', '/api/movies', { token: tokens.admin, body: film });
  assert.equal(created.status, 201);
  ids.newFilm = created.body.id;
  assert.equal((await call('POST', '/api/movies', { token: tokens.admin, body: film })).status, 409);
  assert.equal((await call('POST', '/api/movies', { token: tokens.admin, body: { ...film, title: 'Bad', genres: ['Nonsense'] } })).status, 400);
  assert.equal((await call('POST', '/api/movies', { token: tokens.admin, body: { ...film, title: 'Bad2', posterUrl: 'javascript:alert(1)' } })).status, 400);
  const edited = await call('PUT', '/api/movies/' + ids.newFilm, { token: tokens.admin, body: { ...film, runtime: 95 } });
  assert.equal(edited.body.runtime, 95);
});

test('watchlist needs sign-in and checks its input', async () => {
  assert.equal((await call('GET', '/api/watchlist')).status, 401);
  const put = (movie, body, token = tokens.ali) => call('PUT', `/api/watchlist/${movie}`, { token, body });

  assert.equal((await put(ids.inception, { rating: 8 })).status, 400, 'status is required for a new entry');
  assert.equal((await put(ids.inception, { status: 'plan', rating: 8 })).status, 400, 'cannot rate before watching');
  assert.equal((await put(ids.inception, { status: 'finished' })).status, 400);
  assert.equal((await put('aaaaaaaaaaaaaaaaaaaaaaaa', { status: 'plan' })).status, 404);

  const planned = await put(ids.inception, { status: 'plan' });
  assert.equal(planned.status, 201);
  assert.equal(planned.body.isPublic, true);

  assert.equal((await put(ids.inception, { status: 'watched', rating: 11 })).status, 400);
  assert.equal((await put(ids.inception, { status: 'watched', rating: 7.5 })).status, 400);
  assert.equal((await put(ids.inception, { status: 'watched', watchedOn: '2999-01-01' })).status, 400);

  const watched = await put(ids.inception, { status: 'watched', rating: 9, review: 'Loved the ending.', favorite: true, watchedOn: '2026-03-01' });
  assert.equal(watched.status, 200);
  assert.equal(watched.body.rating, 9);
  assert.equal(watched.body.watchedOn, '2026-03-01');
  assert.equal(watched.body.favorite, true);
});

test('film ratings are recomputed when entries change', async () => {
  const put = (movie, body, token) => call('PUT', `/api/watchlist/${movie}`, { token, body });
  await put(ids.inception, { status: 'watched', rating: 5, review: 'It was fine.' }, tokens.sara);

  let film = (await call('GET', '/api/movies/' + ids.inception)).body;
  assert.equal(film.ratingCount, 2);
  assert.equal(film.ratingAvg, 7);
  assert.equal(film.listCount, 2);
  assert.equal(film.distribution.find((d) => d.rating === 9).count, 1);
  assert.equal(film.distribution.find((d) => d.rating === 5).count, 1);

  // Moving back to "plan" removes the rating and review.
  await put(ids.inception, { status: 'plan' }, tokens.sara);
  film = (await call('GET', '/api/movies/' + ids.inception)).body;
  assert.equal(film.ratingCount, 1);
  assert.equal(film.ratingAvg, 9);

  const mine = (await call('GET', '/api/movies/' + ids.inception, { token: tokens.sara })).body.mine;
  assert.equal(mine.status, 'plan');
  assert.equal(mine.rating, null);
});

test('reviews: public list, helpful votes, privacy, moderation', async () => {
  let list = await call('GET', `/api/movies/${ids.inception}/reviews`, { token: tokens.sara });
  assert.equal(list.body.total, 1);
  assert.equal(list.body.data[0].user.name, 'Ali');
  const reviewId = list.body.data[0].id;

  assert.equal((await call('POST', `/api/reviews/${reviewId}/like`)).status, 401);
  const own = await call('POST', `/api/reviews/${reviewId}/like`, { token: tokens.ali });
  assert.equal(own.status, 400, 'cannot like your own review');

  const liked = await call('POST', `/api/reviews/${reviewId}/like`, { token: tokens.sara });
  assert.deepEqual([liked.body.liked, liked.body.likes], [true, 1]);
  const again = await call('POST', `/api/reviews/${reviewId}/like`, { token: tokens.sara });
  assert.deepEqual([again.body.liked, again.body.likes], [false, 0]);

  // A private review is not listed.
  await call('PUT', `/api/watchlist/${ids.inception}`, { token: tokens.ali, body: { status: 'watched', isPublic: false } });
  list = await call('GET', `/api/movies/${ids.inception}/reviews`);
  assert.equal(list.body.total, 0);
  await call('PUT', `/api/watchlist/${ids.inception}`, { token: tokens.ali, body: { status: 'watched', isPublic: true } });

  assert.equal((await call('DELETE', `/api/admin/reviews/${reviewId}`, { token: tokens.ali })).status, 403);
  assert.equal((await call('DELETE', `/api/admin/reviews/${reviewId}`, { token: tokens.admin })).status, 200);
  list = await call('GET', `/api/movies/${ids.inception}/reviews`);
  assert.equal(list.body.total, 0);
  const entry = (await call('GET', '/api/movies/' + ids.inception, { token: tokens.ali })).body.mine;
  assert.equal(entry.rating, 9, 'moderation keeps the rating');
});

test('watchlist listing, counts and personal statistics', async () => {
  await call('PUT', `/api/watchlist/${ids.interstellar}`, { token: tokens.ali, body: { status: 'watched', rating: 7, watchedOn: '2026-04-02' } });
  await call('PUT', `/api/watchlist/${ids.casablanca}`, { token: tokens.ali, body: { status: 'plan' } });

  const counts = (await call('GET', '/api/watchlist/counts', { token: tokens.ali })).body;
  assert.deepEqual(counts, { all: 3, plan: 1, watching: 0, watched: 2, favorites: 1 });

  const watchedOnly = await call('GET', '/api/watchlist?status=watched&sort=rating', { token: tokens.ali });
  assert.equal(watchedOnly.body.total, 2);
  assert.equal(watchedOnly.body.data[0].title, 'Inception');
  assert.equal(watchedOnly.body.data[0].entry.rating, 9);
  assert.equal((await call('GET', '/api/watchlist?status=bogus', { token: tokens.ali })).status, 400);

  const stats = (await call('GET', '/api/stats/me', { token: tokens.ali })).body;
  assert.equal(stats.totals.watched, 2);
  assert.equal(stats.totals.plan, 1);
  assert.equal(stats.totals.favorites, 1);
  assert.equal(stats.totals.averageRating, 8);
  assert.equal(stats.totals.hours, 3.3);
  assert.equal(stats.genres[0].name, 'Sci-Fi');
  assert.equal(stats.genres[0].count, 2);
  assert.equal(stats.months.length, 12);
  assert.equal(stats.ratingDistribution.find((r) => r.rating === 7).count, 1);
  assert.equal(stats.topRated[0].title, 'Inception');

  const community = await call('GET', '/api/stats/community');
  assert.equal(community.status, 200);
  assert.equal(community.body.totals.movies, 4);
});

test('admin endpoints are protected and report totals', async () => {
  assert.equal((await call('GET', '/api/admin/overview', { token: tokens.ali })).status, 403);
  const overview = await call('GET', '/api/admin/overview', { token: tokens.admin });
  assert.equal(overview.body.movies, 4);
  assert.equal(overview.body.members, 2);
  const users = await call('GET', '/api/admin/users', { token: tokens.admin });
  assert.equal(users.body.total, 3);
  assert.equal(users.body.data.find((u) => u.email === 'ali@test.dev').films, 3);
  assert.equal(users.body.data[0].passwordHash, undefined);
});

test('removing an entry and deleting a film clean up related data', async () => {
  assert.equal((await call('DELETE', `/api/watchlist/${ids.casablanca}`, { token: tokens.ali })).status, 200);
  assert.equal((await call('DELETE', `/api/watchlist/${ids.casablanca}`, { token: tokens.ali })).status, 404);
  assert.equal((await call('GET', '/api/movies/' + ids.casablanca)).body.listCount, 0);

  const del = await call('DELETE', '/api/movies/' + ids.interstellar, { token: tokens.admin });
  assert.equal(del.status, 200);
  assert.equal(del.body.removedWatchlistEntries, 1);
  assert.equal(await col('watchlist').countDocuments({ movieId: new (require('mongodb').ObjectId)(ids.interstellar) }), 0);
});

test('MongoDB itself rejects invalid documents (schema validation)', async () => {
  const { ObjectId } = require('mongodb');
  await assert.rejects(col('watchlist').insertOne({
    userId: new ObjectId(), movieId: new ObjectId(), status: 'finished', createdAt: new Date(), updatedAt: new Date()
  }), (e) => e.code === 121);
  await assert.rejects(col('watchlist').insertOne({
    userId: new ObjectId(), movieId: new ObjectId(), status: 'watched', rating: 42, createdAt: new Date(), updatedAt: new Date()
  }), (e) => e.code === 121);
  await assert.rejects(col('users').insertOne({ name: 'x', email: 'a@b.co', passwordHash: 'h', role: 'superuser', createdAt: new Date() }), (e) => e.code === 121);
  // and the unique index stops a second entry for the same user and film
  const entry = await col('watchlist').findOne({});
  await assert.rejects(col('watchlist').insertOne({ ...entry, _id: new ObjectId() }), (e) => e.code === 11000);
  await recomputeMovieStats(entry.movieId);
});

test('live feed logs public shelf actions; recommendations answer', async () => {
  await col('activity').deleteMany({});
  const put = (movie, body, token) => call('PUT', `/api/watchlist/${movie}`, { token, body });
  await put(ids.inception, { status: 'plan', isPublic: false }, tokens.ali);       // start from a known state
  await put(ids.casablanca, { status: 'plan', isPublic: false }, tokens.ali);
  await col('activity').deleteMany({});
  await put(ids.inception, { status: 'watched', rating: 9, review: 'Loved it.', isPublic: true }, tokens.ali);
  await put(ids.casablanca, { status: 'watched', rating: 8, isPublic: false }, tokens.ali);   // private: must not appear
  const feed = await call('GET', '/api/discover/activity');
  assert.equal(feed.status, 200);
  assert.equal(feed.body.data.length, 1);
  assert.equal(feed.body.data[0].title, 'Inception');
  assert.equal(feed.body.data[0].type, 'reviewed');

  const similar = await call('GET', `/api/discover/similar/${ids.inception}`);
  assert.equal(similar.status, 200);
  assert.ok(Array.isArray(similar.body.data));
  assert.equal((await call('GET', '/api/discover/for-you')).status, 401);
  const mine = await call('GET', '/api/discover/for-you', { token: tokens.ali });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.data.every((m) => m.id !== ids.inception && m.id !== ids.casablanca));
});
