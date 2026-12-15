const express = require('express');
const { col } = require('../db');
const { HttpError, ah, oid, page } = require('../util');
const { requireAdmin } = require('../middleware/auth');
const { recomputeMovieStats } = require('../movieStats');

const router = express.Router();
router.use(...requireAdmin);

router.get('/overview', ah(async (req, res) => {
  const [movies, members, admins, entries, reviews] = await Promise.all([
    col('movies').estimatedDocumentCount(),
    col('users').countDocuments({ role: 'member' }),
    col('users').countDocuments({ role: 'admin' }),
    col('watchlist').estimatedDocumentCount(),
    col('watchlist').countDocuments({ review: { $exists: true } })
  ]);
  res.json({ movies, members, admins, watchlistEntries: entries, reviews });
}));

router.get('/users', ah(async (req, res) => {
  const { page: pageNo, limit, skip } = page(req, 20, 100);
  const [rows, total] = await Promise.all([
    col('users').aggregate([
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      { $lookup: { from: 'watchlist', localField: '_id', foreignField: 'userId', as: 'w', pipeline: [{ $count: 'n' }] } },
      { $project: { name: 1, email: 1, role: 1, createdAt: 1, films: { $ifNull: [{ $first: '$w.n' }, 0] } } }
    ]).toArray(),
    col('users').estimatedDocumentCount()
  ]);
  res.json({
    data: rows.map((u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role, createdAt: u.createdAt, films: u.films })),
    page: pageNo,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
}));

// Moderation: removes the review text but keeps the member's rating and watchlist entry.
router.delete('/reviews/:id', ah(async (req, res) => {
  const _id = oid(req.params.id, 'review id');
  const entry = await col('watchlist').findOneAndUpdate(
    { _id, review: { $exists: true } },
    { $unset: { review: '', likes: '' } }
  );
  if (!entry) throw new HttpError(404, 'Review not found.');
  await recomputeMovieStats(entry.movieId);
  res.json({ message: 'Review removed.' });
}));

module.exports = router;
