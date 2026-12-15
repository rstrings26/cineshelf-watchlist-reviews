const { col } = require('./db');

// Computed pattern: a film's average rating and counters are stored on the film itself,
// and re-calculated from the watchlist whenever an entry for that film changes.
// Lists and sorting then read one small document instead of aggregating on every request.
async function recomputeMovieStats(movieId, session) {
  const [s] = await col('watchlist').aggregate([
    { $match: { movieId } },
    {
      $group: {
        _id: null,
        listCount: { $sum: 1 },
        watchedCount: { $sum: { $cond: [{ $eq: ['$status', 'watched'] }, 1, 0] } },
        ratingCount: { $sum: { $cond: [{ $ifNull: ['$rating', false] }, 1, 0] } },
        ratingSum: { $sum: { $ifNull: ['$rating', 0] } },
        reviewCount: {
          $sum: { $cond: [{ $and: [{ $eq: ['$isPublic', true] }, { $ifNull: ['$review', false] }] }, 1, 0] }
        }
      }
    }
  ], { session }).toArray();

  const ratingCount = s ? s.ratingCount : 0;
  await col('movies').updateOne({ _id: movieId }, {
    $set: {
      listCount: s ? s.listCount : 0,
      watchedCount: s ? s.watchedCount : 0,
      reviewCount: s ? s.reviewCount : 0,
      ratingCount,
      ratingAvg: ratingCount ? Math.round((s.ratingSum / ratingCount) * 100) / 100 : 0
    }
  }, { session });
}

module.exports = { recomputeMovieStats };
