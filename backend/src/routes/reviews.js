const express = require('express');
const { col } = require('../db');
const { HttpError, ah, bad, oid } = require('../util');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// POST /api/reviews/:id/like : toggles "helpful" on someone else's public review.
router.post('/:id/like', requireAuth, ah(async (req, res) => {
  const _id = oid(req.params.id, 'review id');
  const entry = await col('watchlist').findOne({ _id, isPublic: true, review: { $exists: true } });
  if (!entry) throw new HttpError(404, 'Review not found.');
  if (String(entry.userId) === String(req.user._id)) throw bad('You cannot mark your own review as helpful.');

  const already = (entry.likes || []).some((l) => String(l) === String(req.user._id));
  const updated = await col('watchlist').findOneAndUpdate(
    { _id },
    already ? { $pull: { likes: req.user._id } } : { $addToSet: { likes: req.user._id } },
    { returnDocument: 'after' }
  );
  res.json({ liked: !already, likes: (updated.likes || []).length });
}));

module.exports = router;
