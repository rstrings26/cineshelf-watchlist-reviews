const express = require('express');
const { col, withTx } = require('../db');
const { HttpError, ah, bad, qstr, oid, text, integer, page, dateOnly } = require('../util');
const { requireAuth } = require('../middleware/auth');
const { recomputeMovieStats } = require('../movieStats');
const { serialize } = require('./movies');
const { logActivity } = require('../activity');

const router = express.Router();
router.use(requireAuth);

const STATUSES = ['plan', 'watching', 'watched'];

const SORTS = {
  recent: { updatedAt: -1 },
  rating: { rating: -1, updatedAt: -1 },
  title: { 'movie.title': 1 },
  year: { 'movie.year': -1 }
};

function entryOut(e) {
  return {
    status: e.status,
    rating: e.rating || null,
    review: e.review || '',
    isPublic: e.isPublic !== false,
    favorite: !!e.favorite,
    watchedOn: dateOnly(e.watchedOn),
    notes: e.notes || '',
    likes: (e.likes || []).length,
    updatedAt: e.updatedAt
  };
}

// GET /api/watchlist?status=&favorite=true&sort=&page=
router.get('/', ah(async (req, res) => {
  const status = qstr(req.query.status, 10);
  if (status && !STATUSES.includes(status)) throw bad('Unknown status.');
  const sortKey = qstr(req.query.sort, 10) || 'recent';
  if (!SORTS[sortKey]) throw bad('Unknown sort option.');
  const { page: pageNo, limit, skip } = page(req, 12, 48);

  const match = { userId: req.user._id };
  if (status) match.status = status;
  if (req.query.favorite === 'true') match.favorite = true;

  const [out] = await col('watchlist').aggregate([
    { $match: match },
    { $lookup: { from: 'movies', localField: 'movieId', foreignField: '_id', as: 'movie' } },
    { $unwind: '$movie' },
    { $sort: SORTS[sortKey] },
    { $facet: { data: [{ $skip: skip }, { $limit: limit }], total: [{ $count: 'n' }] } }
  ]).toArray();

  const total = out.total[0] ? out.total[0].n : 0;
  res.json({
    data: out.data.map((e) => ({ ...serialize(e.movie), entry: entryOut(e) })),
    page: pageNo,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
}));

// Counts for the tabs (All / Plan / Watching / Watched / Favourites).
router.get('/counts', ah(async (req, res) => {
  const rows = await col('watchlist').aggregate([
    { $match: { userId: req.user._id } },
    { $group: { _id: '$status', n: { $sum: 1 }, favorites: { $sum: { $cond: ['$favorite', 1, 0] } } } }
  ]).toArray();
  const counts = { all: 0, plan: 0, watching: 0, watched: 0, favorites: 0 };
  for (const r of rows) {
    counts[r._id] = r.n;
    counts.all += r.n;
    counts.favorites += r.favorites;
  }
  res.json(counts);
}));

// PUT /api/watchlist/:movieId : create or update this user's entry for a film.
// The shelf entry, the film's rating totals and the live-feed line are saved in ONE transaction:
// either all three are stored or none are (on a replica set such as Atlas).
router.put('/:movieId', ah(async (req, res) => {
  const movieId = oid(req.params.movieId, 'film id');
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Send the entry as JSON.');

  const { saved, existing } = await withTx(async (session) => {
    const movie = await col('movies').findOne({ _id: movieId }, { projection: { title: 1, year: 1, posterUrl: 1 }, session });
    if (!movie) throw new HttpError(404, 'Film not found.');

    const existing = await col('watchlist').findOne({ userId: req.user._id, movieId }, { session });
    const status = body.status !== undefined ? body.status : existing && existing.status;
    if (!STATUSES.includes(status)) throw bad(`Status must be one of: ${STATUSES.join(', ')}.`);

    const now = new Date();
    const $set = { status, updatedAt: now };
    const $unset = {};

    if (body.favorite !== undefined) {
      if (typeof body.favorite !== 'boolean') throw bad('Favourite must be true or false.');
      $set.favorite = body.favorite;
    }
    if (body.isPublic !== undefined) {
      if (typeof body.isPublic !== 'boolean') throw bad('Public must be true or false.');
      $set.isPublic = body.isPublic;
    }
    if (body.notes !== undefined) {
      const notes = text(body.notes, 'Notes', { max: 500, optional: true });
      if (notes) $set.notes = notes; else $unset.notes = '';
    }

    if (status === 'watched') {
      if (body.rating !== undefined) {
        if (body.rating === null) $unset.rating = '';
        else $set.rating = integer(body.rating, 'Rating', { min: 1, max: 10 });
      }
      if (body.review !== undefined) {
        const review = text(body.review, 'Review', { max: 1500, optional: true });
        if (review) $set.review = review; else { $unset.review = ''; $unset.likes = ''; }
      }
      if (body.watchedOn !== undefined || !(existing && existing.watchedOn)) {
        let when = now;
        if (body.watchedOn) {
          if (typeof body.watchedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.watchedOn)) throw bad('Date watched must look like 2026-03-21.');
          when = new Date(`${body.watchedOn}T00:00:00.000Z`);
          if (Number.isNaN(when.getTime())) throw bad('Date watched is not a real date.');
          if (when.getTime() > now.getTime() + 24 * 3600 * 1000) throw bad('Date watched cannot be in the future.');
        }
        $set.watchedOn = when;
      }
    } else {
      // Rating and review only make sense after watching.
      const wantsRating = body.rating !== undefined && body.rating !== null;
      const wantsReview = typeof body.review === 'string' && body.review.trim() !== '';
      if (wantsRating || wantsReview) throw bad('You can rate and review a film only after marking it as watched.');
      Object.assign($unset, { rating: '', review: '', watchedOn: '', likes: '' });
    }

    for (const key of Object.keys($unset)) delete $set[key];
    const update = { $set, $setOnInsert: { userId: req.user._id, movieId, createdAt: now } };
    // New entries are public by default (the same field cannot be in both $set and $setOnInsert).
    if (!existing && $set.isPublic === undefined) update.$setOnInsert.isPublic = true;
    if (Object.keys($unset).length) update.$unset = $unset;

    const saved = await col('watchlist').findOneAndUpdate(
      { userId: req.user._id, movieId }, update, { upsert: true, returnDocument: 'after', session }
    );
    await recomputeMovieStats(movieId, session);

    // What shows up in the live feed (public entries only).
    const before = existing || {};
    const reviewChanged = (saved.review || '') !== (before.review || '');
    const ratingChanged = (saved.rating || null) !== (before.rating || null);
    let type = null;
    if (status === 'watched' && (before.status !== 'watched' || reviewChanged || ratingChanged)) {
      type = saved.review && (reviewChanged || before.status !== 'watched') ? 'reviewed' : 'watched';
    } else if (status !== before.status) type = status;
    if (type && saved.isPublic !== false) {
      await logActivity({
        type, user: req.user.name.split(' ')[0], userId: req.user._id, movieId,
        title: movie.title, year: movie.year, posterUrl: movie.posterUrl, rating: saved.rating
      }, session);
    }
    return { saved, existing };
  });

  res.status(existing ? 200 : 201).json(entryOut(saved));
}));

router.delete('/:movieId', ah(async (req, res) => {
  const movieId = oid(req.params.movieId, 'film id');
  await withTx(async (session) => {
    const { deletedCount } = await col('watchlist').deleteOne({ userId: req.user._id, movieId }, { session });
    if (!deletedCount) throw new HttpError(404, 'This film is not on your watchlist.');
    await recomputeMovieStats(movieId, session);
  });
  res.json({ message: 'Removed from your watchlist.' });
}));

module.exports = router;
