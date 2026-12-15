const express = require('express');
const { ObjectId } = require('mongodb');
const { col } = require('../db');
const { HttpError, ah, bad, GENRES, qstr, qint, oid, text, integer, page, escapeRegex, dateOnly } = require('../util');
const { optionalAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

const SORTS = {
  popular: { listCount: -1, ratingAvg: -1, title: 1 },
  rating: { ratingAvg: -1, ratingCount: -1, title: 1 },
  newest: { year: -1, title: 1 },
  oldest: { year: 1, title: 1 },
  title: { title: 1 }
};

function serialize(m, mine) {
  return {
    id: String(m._id),
    title: m.title,
    year: m.year,
    director: m.director,
    genres: m.genres,
    cast: m.cast || [],
    runtime: m.runtime,
    synopsis: m.synopsis || '',
    posterUrl: m.posterUrl || null,
    ratingAvg: m.ratingAvg || 0,
    ratingCount: m.ratingCount || 0,
    watchedCount: m.watchedCount || 0,
    listCount: m.listCount || 0,
    reviewCount: m.reviewCount || 0,
    mine: mine || null
  };
}

async function mineFor(user, movieIds) {
  if (!user || !movieIds.length) return new Map();
  const rows = await col('watchlist')
    .find({ userId: user._id, movieId: { $in: movieIds } }, { projection: { movieId: 1, status: 1, rating: 1, favorite: 1 } })
    .toArray();
  return new Map(rows.map((r) => [String(r.movieId), { status: r.status, rating: r.rating || null, favorite: !!r.favorite }]));
}

// GET /api/movies?q=&genre=&year=&minRating=&sort=&page=&limit=
router.get('/', optionalAuth, ah(async (req, res) => {
  const q = qstr(req.query.q, 80);
  const genre = qstr(req.query.genre, 30);
  const year = qint(req.query.year, { min: 1888, max: 2100 });
  const minRating = qint(req.query.minRating, { min: 0, max: 10 });
  const sortKey = qstr(req.query.sort, 12) || (q ? 'relevance' : 'popular');
  if (sortKey !== 'relevance' && !SORTS[sortKey]) throw bad('Unknown sort option.');
  const { page: pageNo, limit, skip } = page(req);

  const base = {};
  if (genre) base.genres = genre;
  if (year !== null) base.year = year;
  if (minRating) base.ratingAvg = { $gte: minRating };

  async function run(filter, useText) {
    const sort = useText && sortKey === 'relevance' ? { score: { $meta: 'textScore' } } : SORTS[sortKey] || SORTS.popular;
    const projection = useText ? { score: { $meta: 'textScore' } } : undefined;
    const [data, total] = await Promise.all([
      col('movies').find(filter, { projection }).sort(sort).skip(skip).limit(limit).toArray(),
      col('movies').countDocuments(filter)
    ]);
    return { data, total };
  }

  let result;
  if (q) {
    // 1) Whole-word search through the MongoDB text index (ranked by relevance).
    result = await run({ ...base, $text: { $search: q } }, true);
    // 2) If nothing matches, fall back to partial matching so "incep" still finds "Inception".
    if (result.total === 0) {
      const rx = new RegExp(escapeRegex(q), 'i');
      result = await run({ ...base, $or: [{ title: rx }, { director: rx }, { cast: rx }] }, false);
    }
  } else {
    result = await run(base, false);
  }

  const mine = await mineFor(req.user, result.data.map((m) => m._id));
  res.json({
    data: result.data.map((m) => serialize(m, mine.get(String(m._id)))),
    page: pageNo,
    limit,
    total: result.total,
    totalPages: Math.max(1, Math.ceil(result.total / limit))
  });
}));

// Values for the filter drop-downs.
router.get('/meta/facets', ah(async (req, res) => {
  const [genres, years] = await Promise.all([
    col('movies').aggregate([
      { $unwind: '$genres' },
      { $group: { _id: '$genres', count: { $sum: 1 } } },
      { $sort: { _id: 1 } }
    ]).toArray(),
    col('movies').aggregate([{ $group: { _id: null, min: { $min: '$year' }, max: { $max: '$year' } } }]).toArray()
  ]);
  res.json({
    genres: genres.map((g) => ({ name: g._id, count: g.count })),
    allGenres: GENRES,
    years: years[0] ? { min: years[0].min, max: years[0].max } : null
  });
}));

// GET /api/movies/meta/random?genre=Comedy,Drama&count=10 : random films for "spin the reel".
// The first film in the list is the winner; the rest are only used for the spinning animation.
router.get('/meta/random', optionalAuth, ah(async (req, res) => {
  const genres = qstr(req.query.genre, 120).split(',').map((g) => g.trim()).filter(Boolean).slice(0, 6);
  if (genres.some((g) => !GENRES.includes(g))) throw bad('Unknown genre.');
  const count = qint(req.query.count, { min: 1, max: 16, fallback: 1 });
  const match = genres.length ? { genres: { $in: genres } } : {};
  const rows = await col('movies').aggregate([{ $match: match }, { $sample: { size: count } }]).toArray();
  if (!rows.length) throw new HttpError(404, 'No films match that mood yet.');
  const mine = await mineFor(req.user, rows.map((m) => m._id));
  res.json({ data: rows.map((m) => serialize(m, mine.get(String(m._id)))) });
}));

router.get('/:id', optionalAuth, ah(async (req, res) => {
  const _id = oid(req.params.id, 'film id');
  const movie = await col('movies').findOne({ _id });
  if (!movie) throw new HttpError(404, 'Film not found.');

  const [mineRow, spread, related] = await Promise.all([
    req.user ? col('watchlist').findOne({ userId: req.user._id, movieId: _id }) : null,
    col('watchlist').aggregate([
      { $match: { movieId: _id, rating: { $exists: true } } },
      { $group: { _id: '$rating', count: { $sum: 1 } } }
    ]).toArray(),
    col('movies').find({ _id: { $ne: _id }, genres: { $in: movie.genres } })
      .sort({ ratingAvg: -1, ratingCount: -1 }).limit(6).toArray()
  ]);

  const distribution = Array.from({ length: 10 }, (_, i) => ({
    rating: i + 1,
    count: (spread.find((s) => s._id === i + 1) || {}).count || 0
  }));

  res.json({
    ...serialize(movie),
    distribution,
    related: related.map((m) => serialize(m)),
    mine: mineRow ? {
      status: mineRow.status,
      rating: mineRow.rating || null,
      review: mineRow.review || '',
      isPublic: mineRow.isPublic !== false,
      favorite: !!mineRow.favorite,
      watchedOn: dateOnly(mineRow.watchedOn),
      notes: mineRow.notes || ''
    } : null
  });
}));

// GET /api/movies/:id/reviews?sort=recent|helpful&page=
router.get('/:id/reviews', optionalAuth, ah(async (req, res) => {
  const movieId = oid(req.params.id, 'film id');
  const sort = qstr(req.query.sort, 10) || 'recent';
  if (!['recent', 'helpful'].includes(sort)) throw bad('Unknown sort option.');
  const { page: pageNo, limit, skip } = page(req, 8, 30);

  const [out] = await col('watchlist').aggregate([
    { $match: { movieId, isPublic: true, review: { $exists: true } } },
    { $addFields: { likeCount: { $size: { $ifNull: ['$likes', []] } } } },
    { $sort: sort === 'helpful' ? { likeCount: -1, updatedAt: -1 } : { updatedAt: -1 } },
    {
      $facet: {
        data: [
          { $skip: skip },
          { $limit: limit },
          { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u', pipeline: [{ $project: { name: 1 } }] } },
          { $unwind: '$u' }
        ],
        total: [{ $count: 'n' }]
      }
    }
  ]).toArray();

  const me = req.user ? String(req.user._id) : null;
  const total = out.total[0] ? out.total[0].n : 0;
  res.json({
    data: out.data.map((e) => ({
      id: String(e._id),
      user: { id: String(e.userId), name: e.u.name },
      rating: e.rating || null,
      review: e.review,
      watchedOn: dateOnly(e.watchedOn),
      updatedAt: e.updatedAt,
      likes: e.likeCount,
      likedByMe: me ? (e.likes || []).some((l) => String(l) === me) : false,
      mine: me === String(e.userId)
    })),
    page: pageNo,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
}));

// ---------- admin: manage the catalogue ----------
function parseMovie(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Send the film details as JSON.');
  const genres = Array.isArray(body.genres) ? [...new Set(body.genres)] : null;
  if (!genres || genres.length < 1 || genres.length > 5 || genres.some((g) => !GENRES.includes(g))) {
    throw bad(`Choose 1 to 5 genres from: ${GENRES.join(', ')}.`);
  }
  let cast = [];
  if (body.cast !== undefined && body.cast !== null) {
    const list = Array.isArray(body.cast) ? body.cast : typeof body.cast === 'string' ? body.cast.split(',') : null;
    if (!list || list.length > 10) throw bad('Cast must be a list of at most 10 names.');
    cast = list.map((c) => text(c, 'Cast member', { max: 60 }));
  }
  const movie = {
    title: text(body.title, 'Title', { max: 120 }),
    year: integer(body.year, 'Year', { min: 1888, max: new Date().getFullYear() + 2 }),
    director: text(body.director, 'Director', { max: 80 }),
    genres,
    cast,
    runtime: integer(body.runtime, 'Runtime (minutes)', { min: 1, max: 600 }),
    synopsis: text(body.synopsis, 'Synopsis', { max: 800, optional: true }) || ''
  };
  const poster = text(body.posterUrl, 'Poster link', { max: 300, optional: true });
  if (poster) {
    if (!/^(https?:\/\/\S+|\/posters\/[\w.-]+)$/i.test(poster)) throw bad('Poster link must start with http:// or https://.');
    movie.posterUrl = poster;
  }
  return movie;
}

router.post('/', ...requireAdmin, ah(async (req, res) => {
  const movie = {
    ...parseMovie(req.body),
    ratingAvg: 0, ratingCount: 0, watchedCount: 0, listCount: 0, reviewCount: 0, createdAt: new Date()
  };
  try {
    const { insertedId } = await col('movies').insertOne(movie);
    movie._id = insertedId;
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'A film with this title and year already exists.');
    throw e;
  }
  res.status(201).json(serialize(movie));
}));

router.put('/:id', ...requireAdmin, ah(async (req, res) => {
  const _id = oid(req.params.id, 'film id');
  const changes = parseMovie(req.body);
  const $set = { ...changes };
  const update = { $set };
  if (!changes.posterUrl) update.$unset = { posterUrl: '' };
  try {
    const updated = await col('movies').findOneAndUpdate({ _id }, update, { returnDocument: 'after' });
    if (!updated) throw new HttpError(404, 'Film not found.');
    res.json(serialize(updated));
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'A film with this title and year already exists.');
    throw e;
  }
}));

router.delete('/:id', ...requireAdmin, ah(async (req, res) => {
  const _id = oid(req.params.id, 'film id');
  const { deletedCount } = await col('movies').deleteOne({ _id });
  if (!deletedCount) throw new HttpError(404, 'Film not found.');
  // Remove every user's watchlist entry for this film so nothing points at a missing film.
  const { deletedCount: entries } = await col('watchlist').deleteMany({ movieId: _id });
  res.json({ message: 'Film deleted.', removedWatchlistEntries: entries });
}));

module.exports = router;
module.exports.serialize = serialize;
