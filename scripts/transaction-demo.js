// Shows a MongoDB transaction: several writes that either ALL succeed or ALL disappear.
// Needs a replica set (MongoDB Atlas is one). Run:  node scripts/transaction-demo.js
const { ObjectId } = require('../backend/node_modules/mongodb');
const { connect, col, close, withTx, capabilities } = require('../backend/src/db');
const { recomputeMovieStats } = require('../backend/src/movieStats');

(async () => {
  await connect();
  if (!capabilities().transactions) {
    console.log('This MongoDB is a single server, so it cannot run transactions. Use Atlas (a replica set).');
    return close();
  }
  const movie = await col('movies').findOne({}, { projection: { title: 1, listCount: 1 } });
  const userId = new ObjectId();   // a throw-away member, removed again at the end
  const state = async () => ({
    'shelf entries for this film': await col('watchlist').countDocuments({ movieId: movie._id }),
    'film.listCount (stored total)': (await col('movies').findOne({ _id: movie._id })).listCount,
    'feed rows by the throw-away member': await col('activity').countDocuments({ userId })
  });

  const attempt = (goodFeedRow) => withTx(async (session) => {
    await col('watchlist').insertOne({ userId, movieId: movie._id, status: 'watched', rating: 9, createdAt: new Date(), updatedAt: new Date() }, { session });
    await recomputeMovieStats(movie._id, session);
    console.log('  step 1 and 2 done: shelf entry saved, film totals updated (not committed yet)');
    await col('activity').insertOne(
      { type: goodFeedRow ? 'watched' : 'not-a-real-type', user: 'Demo', userId, movieId: movie._id, title: movie.title, at: new Date() }, { session });
    console.log('  step 3 done: feed row saved');
  });

  console.log(`Film: ${movie.title}\n\nBEFORE:`, await state());

  console.log('\nRun 1: the third step is made to FAIL (the feed row breaks the collection rules)');
  try { await attempt(false); } catch (e) { console.log('  ->', e.codeName || e.message, 'so MongoDB rolls everything back'); }
  console.log('AFTER run 1 (must equal BEFORE):', await state());

  console.log('\nRun 2: all three steps are valid');
  await attempt(true);
  console.log('AFTER run 2 (all three saved together):', await state());

  await col('watchlist').deleteOne({ userId });            // tidy up
  await col('activity').deleteMany({ userId });
  await recomputeMovieStats(movie._id);
  console.log('\nCleaned up:', await state());
  await close();
})().catch((e) => { console.error(e); process.exit(1); });
