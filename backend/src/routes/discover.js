const express = require('express');
const { col } = require('../db');
const { ah, oid } = require('../util');
const { requireAuth } = require('../middleware/auth');
const { serialize } = require('./movies');
const activity = require('../activity');

const router = express.Router();

// ---- live feed ----
router.get('/activity', ah(async (req, res) => {
  const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 12));
  res.json({ mode: activity.mode(), data: await activity.recent(limit) });
}));

router.get('/activity/stream', (req, res) => activity.subscribe(req, res));

// ---- "Fans also liked" (collaborative filtering) ----
// 1. find the people who scored this film 7 or more, 2. look at their other highly scored films,
// 3. count how many of those fans loved each one. All of it happens inside MongoDB.
router.get('/similar/:id', ah(async (req, res) => {
  const movieId = oid(req.params.id, 'film id');
  const rows = await col('watchlist').aggregate([
    { $match: { movieId, rating: { $gte: 7 } } },
    { $project: { userId: 1 } },
    {
      $lookup: {
        from: 'watchlist', localField: 'userId', foreignField: 'userId', as: 'other',
        pipeline: [{ $match: { movieId: { $ne: movieId }, rating: { $gte: 7 } } }, { $project: { movieId: 1, rating: 1 } }]
      }
    },
    { $unwind: '$other' },
    { $group: { _id: '$other.movieId', fans: { $sum: 1 }, avg: { $avg: '$other.rating' } } },
    { $sort: { fans: -1, avg: -1, _id: 1 } },
    { $limit: 8 },
    { $lookup: { from: 'movies', localField: '_id', foreignField: '_id', as: 'm' } },
    { $unwind: '$m' }
  ]).toArray();

  let data = rows.map((r) => ({ ...serialize(r.m), fans: r.fans }));
  if (data.length < 4) {
    // Not enough fans yet: top up with the best films that share a genre.
    const film = await col('movies').findOne({ _id: movieId }, { projection: { genres: 1 } });
    const have = [movieId, ...data.map((d) => oid(d.id, 'id'))];
    if (film) {
      const more = await col('movies')
        .find({ _id: { $nin: have }, genres: { $in: film.genres } })
        .sort({ ratingAvg: -1, ratingCount: -1 }).limit(8 - data.length).toArray();
      data = data.concat(more.map((m) => ({ ...serialize(m), fans: 0 })));
    }
  }
  res.json({ data });
}));

// ---- "Picked for you" ----
// Finds members whose favourites overlap with yours, then suggests what they loved that you have not shelved yet.
router.get('/for-you', requireAuth, ah(async (req, res) => {
  const userId = req.user._id;
  const [loved, shelved] = await Promise.all([
    col('watchlist').distinct('movieId', { userId, rating: { $gte: 8 } }),
    col('watchlist').distinct('movieId', { userId })
  ]);

  let data = [];
  if (loved.length) {
    const rows = await col('watchlist').aggregate([
      { $match: { movieId: { $in: loved }, userId: { $ne: userId }, rating: { $gte: 7 } } },
      { $group: { _id: '$userId', overlap: { $sum: 1 } } },
      { $sort: { overlap: -1 } },
      { $limit: 60 },
      {
        $lookup: {
          from: 'watchlist', localField: '_id', foreignField: 'userId', as: 'w',
          pipeline: [{ $match: { rating: { $gte: 8 }, movieId: { $nin: shelved } } }, { $project: { movieId: 1 } }]
        }
      },
      { $unwind: '$w' },
      { $group: { _id: '$w.movieId', score: { $sum: '$overlap' }, fans: { $sum: 1 } } },
      { $sort: { score: -1, fans: -1, _id: 1 } },
      { $limit: 10 },
      { $lookup: { from: 'movies', localField: '_id', foreignField: '_id', as: 'm' } },
      { $unwind: '$m' }
    ]).toArray();
    data = rows.map((r) => ({ ...serialize(r.m), fans: r.fans }));
  }

  if (data.length < 6) {
    const have = [...shelved, ...data.map((d) => oid(d.id, 'id'))];
    const more = await col('movies').find({ _id: { $nin: have }, ratingCount: { $gte: 1 } })
      .sort({ ratingAvg: -1, ratingCount: -1 }).limit(10 - data.length).toArray();
    data = data.concat(more.map((m) => ({ ...serialize(m), fans: 0 })));
  }
  res.json({ basedOn: loved.length, data });
}));

module.exports = router;
