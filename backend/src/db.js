const { MongoClient } = require('mongodb');
const config = require('./config');

let client = null;
let db = null;
let replicaSet = false;   // true on Atlas / any replica set: unlocks transactions and change streams

// Rules MongoDB itself enforces, so bad data is rejected even if it bypasses the API.
const validators = {
  users: {
    bsonType: 'object',
    required: ['name', 'email', 'passwordHash', 'role', 'createdAt'],
    properties: {
      name: { bsonType: 'string', minLength: 2, maxLength: 40 },
      email: { bsonType: 'string', maxLength: 120 },
      passwordHash: { bsonType: 'string' },
      role: { enum: ['member', 'admin'] },
      createdAt: { bsonType: 'date' }
    }
  },
  movies: {
    bsonType: 'object',
    required: ['title', 'year', 'director', 'genres', 'runtime', 'ratingAvg', 'ratingCount'],
    properties: {
      title: { bsonType: 'string', minLength: 1, maxLength: 120 },
      year: { bsonType: 'int', minimum: 1888, maximum: 2100 },
      director: { bsonType: 'string', maxLength: 80 },
      genres: { bsonType: 'array', minItems: 1, maxItems: 5, items: { bsonType: 'string' } },
      cast: { bsonType: 'array', maxItems: 10, items: { bsonType: 'string' } },
      runtime: { bsonType: 'int', minimum: 1, maximum: 600 },
      synopsis: { bsonType: 'string', maxLength: 800 },
      posterUrl: { bsonType: 'string', maxLength: 300 },
      ratingAvg: { bsonType: 'number', minimum: 0, maximum: 10 },
      ratingCount: { bsonType: 'int', minimum: 0 }
    }
  },
  watchlist: {
    bsonType: 'object',
    required: ['userId', 'movieId', 'status', 'createdAt', 'updatedAt'],
    properties: {
      userId: { bsonType: 'objectId' },
      movieId: { bsonType: 'objectId' },
      status: { enum: ['plan', 'watching', 'watched'] },
      rating: { bsonType: 'int', minimum: 1, maximum: 10 },
      review: { bsonType: 'string', maxLength: 1500 },
      notes: { bsonType: 'string', maxLength: 500 },
      isPublic: { bsonType: 'bool' },
      favorite: { bsonType: 'bool' },
      watchedOn: { bsonType: 'date' },
      likes: { bsonType: 'array', items: { bsonType: 'objectId' } }
    }
  },
  // A small public log of what members do ("Sam rated Dune 9/10"). Old rows expire by themselves.
  activity: {
    bsonType: 'object',
    required: ['type', 'user', 'title', 'at'],
    properties: {
      type: { enum: ['plan', 'watching', 'watched', 'reviewed'] },
      user: { bsonType: 'string', maxLength: 40 },
      title: { bsonType: 'string', maxLength: 120 },
      at: { bsonType: 'date' }
    }
  }
};

const indexes = {
  users: [
    [{ email: 1 }, { unique: true, name: 'email_unique' }]
  ],
  movies: [
    [{ title: 1, year: 1 }, { unique: true, name: 'title_year_unique' }],
    [{ title: 'text', director: 'text', cast: 'text', synopsis: 'text' },
      { name: 'movie_text', weights: { title: 10, director: 5, cast: 5, synopsis: 1 } }],
    [{ genres: 1, ratingAvg: -1 }, { name: 'genre_rating' }],
    [{ ratingAvg: -1, ratingCount: -1 }, { name: 'rating_rank' }],
    [{ listCount: -1, ratingAvg: -1 }, { name: 'popularity' }],
    [{ year: -1 }, { name: 'year' }]
  ],
  watchlist: [
    [{ userId: 1, movieId: 1 }, { unique: true, name: 'one_entry_per_user_movie' }],
    [{ userId: 1, status: 1, updatedAt: -1 }, { name: 'user_status_recent' }],
    // Only public reviews are indexed: keeps the index small and fast for film pages.
    [{ movieId: 1, updatedAt: -1 }, {
      name: 'public_reviews',
      partialFilterExpression: { isPublic: true, review: { $exists: true } }
    }],
    // "People who liked X also liked...": finds a film's fans by rating, and a fan's other films by user.
    [{ movieId: 1, rating: -1 }, { name: 'film_fans' }]
  ],
  // TTL index: MongoDB deletes feed rows 30 days after they were created.
  activity: [
    [{ at: 1 }, { name: 'activity_ttl', expireAfterSeconds: 30 * 24 * 3600 }]
  ]
};

async function ensureSchema(database) {
  for (const [name, schema] of Object.entries(validators)) {
    const exists = (await database.listCollections({ name }).toArray()).length > 0;
    const validator = { $jsonSchema: schema };
    try {
      if (exists) await database.command({ collMod: name, validator, validationLevel: 'strict' });
      else await database.createCollection(name, { validator, validationLevel: 'strict' });
    } catch (err) {
      // Atlas "read and write" users cannot run collMod/createCollection. Carry on: the
      // collection is created on first insert and the app still validates input itself.
      console.warn(`Schema validator for "${name}" not applied: ${err.message}`);
    }
    for (const [keys, options] of indexes[name]) {
      try { await database.collection(name).createIndex(keys, options); }
      catch (err) { console.warn(`Index on "${name}" not created: ${err.message}`); }
    }
  }
}

async function connect(uri = config.mongoUri, name = config.dbName) {
  client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  try { replicaSet = !!(await client.db('admin').command({ hello: 1 })).setName; } catch { replicaSet = false; }
  const database = client.db(name);
  await ensureSchema(database);
  db = database;           // only "ready" once the schema and indexes are in place
  return db;
}

const isReady = () => !!db;

function col(name) {
  if (!db) throw new Error('Database is not connected yet.');
  return db.collection(name);
}

async function ping() {
  await client.db('admin').command({ ping: 1 });
}

async function close() {
  if (client) await client.close();
  client = null;
  db = null;
  replicaSet = false;
}

const capabilities = () => ({ replicaSet, transactions: replicaSet, changeStreams: replicaSet });

// Runs fn as one all-or-nothing transaction. On a plain single server (no replica set) it just runs fn.
async function withTx(fn) {
  if (!replicaSet) return fn(undefined);
  const session = client.startSession();
  try {
    let out;
    await session.withTransaction(async () => { out = await fn(session); });
    return out;
  } finally {
    await session.endSession();
  }
}

module.exports = { connect, col, ping, close, isReady, capabilities, withTx };
