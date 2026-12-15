const express = require('express');
const { col } = require('../db');
const { ah } = require('../util');
const { requireAuth } = require('../middleware/auth');
const { serialize } = require('./movies');

const router = express.Router();

// GET /api/stats/me : the signed-in member's personal statistics (one aggregation, many facets).
router.get('/me', requireAuth, ah(async (req, res) => {
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1));

  const [out] = await col('watchlist').aggregate([
    { $match: { userId: req.user._id } },
    { $lookup: { from: 'movies', localField: 'movieId', foreignField: '_id', as: 'm' } },
    { $unwind: '$m' },
    {
      $facet: {
        status: [{ $group: { _id: '$status', n: { $sum: 1 } } }],
        favorites: [{ $match: { favorite: true } }, { $count: 'n' }],
        watched: [
          { $match: { status: 'watched' } },
          {
            $group: {
              _id: null,
              films: { $sum: 1 },
              minutes: { $sum: '$m.runtime' },
              ratingSum: { $sum: { $ifNull: ['$rating', 0] } },
              rated: { $sum: { $cond: [{ $ifNull: ['$rating', false] }, 1, 0] } },
              reviews: { $sum: { $cond: [{ $ifNull: ['$review', false] }, 1, 0] } }
            }
          }
        ],
        genres: [
          { $match: { status: 'watched' } },
          { $unwind: '$m.genres' },
          { $group: { _id: '$m.genres', count: { $sum: 1 }, avgRating: { $avg: '$rating' } } },
          { $sort: { count: -1, _id: 1 } },
          { $limit: 8 }
        ],
        ratings: [
          { $match: { rating: { $exists: true } } },
          { $group: { _id: '$rating', count: { $sum: 1 } } }
        ],
        months: [
          { $match: { status: 'watched', watchedOn: { $gte: since } } },
          { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$watchedOn' } }, count: { $sum: 1 } } }
        ],
        decades: [
          { $match: { status: 'watched' } },
          { $group: { _id: { $subtract: ['$m.year', { $mod: ['$m.year', 10] }] }, count: { $sum: 1 } } },
          { $sort: { _id: 1 } }
        ],
        directors: [
          { $match: { status: 'watched' } },
          { $group: { _id: '$m.director', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $limit: 5 }
        ],
        topRated: [
          { $match: { rating: { $exists: true } } },
          { $sort: { rating: -1, updatedAt: -1 } },
          { $limit: 5 },
          { $project: { rating: 1, movieId: 1, title: '$m.title', year: '$m.year' } }
        ]
      }
    }
  ]).toArray();

  const byStatus = Object.fromEntries(out.status.map((s) => [s._id, s.n]));
  const w = out.watched[0] || { films: 0, minutes: 0, ratingSum: 0, rated: 0, reviews: 0 };

  // Fill months with no films so the chart always shows 12 bars.
  const monthCounts = new Map(out.months.map((m) => [m._id, m.count]));
  const months = [];
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth() + i, 1));
    const key = d.toISOString().slice(0, 7);
    months.push({ month: key, count: monthCounts.get(key) || 0 });
  }

  res.json({
    totals: {
      watched: w.films,
      plan: byStatus.plan || 0,
      watching: byStatus.watching || 0,
      favorites: out.favorites[0] ? out.favorites[0].n : 0,
      hours: Math.round((w.minutes / 60) * 10) / 10,
      averageRating: w.rated ? Math.round((w.ratingSum / w.rated) * 100) / 100 : null,
      reviewsWritten: w.reviews
    },
    genres: out.genres.map((g) => ({ name: g._id, count: g.count, avgRating: g.avgRating ? Math.round(g.avgRating * 10) / 10 : null })),
    ratingDistribution: Array.from({ length: 10 }, (_, i) => ({
      rating: i + 1,
      count: (out.ratings.find((r) => r._id === i + 1) || {}).count || 0
    })),
    months,
    decades: out.decades.map((d) => ({ decade: d._id, count: d.count })),
    directors: out.directors.map((d) => ({ name: d._id, count: d.count })),
    topRated: out.topRated.map((t) => ({ movieId: String(t.movieId), title: t.title, year: t.year, rating: t.rating }))
  });
}));

// GET /api/stats/community : public rankings used on the home page.
const FEATURED = ['Mad Max: Fury Road', 'The Grand Budapest Hotel', 'The Silence of the Lambs'];

router.get('/community', ah(async (req, res) => {
  const [counts, topRated, mostListed, newest, recentReviews, featured] = await Promise.all([
    Promise.all([
      col('movies').estimatedDocumentCount(),
      col('users').estimatedDocumentCount(),
      col('watchlist').countDocuments({ isPublic: true, review: { $exists: true } })
    ]),
    col('movies').find({ ratingCount: { $gte: 3 } }).sort({ ratingAvg: -1, ratingCount: -1 }).limit(10).toArray(),
    col('movies').find({ listCount: { $gt: 0 } }).sort({ listCount: -1, ratingAvg: -1 }).limit(10).toArray(),
    col('movies').find().sort({ year: -1, title: 1 }).limit(10).toArray(),
    col('watchlist').aggregate([
      { $match: { isPublic: true, review: { $exists: true } } },
      { $sort: { updatedAt: -1 } },
      { $limit: 6 },
      { $lookup: { from: 'movies', localField: 'movieId', foreignField: '_id', as: 'm', pipeline: [{ $project: { title: 1, year: 1 } }] } },
      { $lookup: { from: 'users', localField: 'userId', foreignField: '_id', as: 'u', pipeline: [{ $project: { name: 1 } }] } },
      { $unwind: '$m' },
      { $unwind: '$u' }
    ]).toArray(),
    col('movies').find({ title: { $in: FEATURED } }).toArray()
  ]);

  res.json({
    totals: { movies: counts[0], members: counts[1], reviews: counts[2] },
    topRated: topRated.map((m) => serialize(m)),
    mostListed: mostListed.map((m) => serialize(m)),
    newest: newest.map((m) => serialize(m)),
    // The hero posters on the home page, in the order listed above.
    featured: FEATURED.map((t) => featured.find((m) => m.title === t)).filter(Boolean).map((m) => serialize(m)),
    recentReviews: recentReviews.map((e) => ({
      id: String(e._id),
      movie: { id: String(e.m._id), title: e.m.title, year: e.m.year },
      user: e.u.name,
      rating: e.rating || null,
      review: e.review,
      updatedAt: e.updatedAt
    }))
  });
}));

module.exports = router;
