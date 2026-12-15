const config = require('./config');
const db = require('./db');
const app = require('./app');

// Never print the password that is inside a connection string.
const redact = (text) => String(text).replace(/\/\/[^@\s/]+@/g, '//***:***@');

let retryTimer;
async function bootDatabase() {
  try {
    await db.connect();
    console.log('Database ready.');
    const { replicaSet } = db.capabilities();
    console.log(replicaSet ? 'Replica set detected: transactions and change streams are ON.' : 'Single server: transactions are skipped and the live feed polls instead.');
    if (config.seedOnStart) {
      try { await require('./seed').seed(); } catch (e) { console.error('Seeding failed:', redact(e.message)); }
    }
    await require('./activity').backfill().catch((e) => console.error('Feed backfill failed:', redact(e.message)));
  } catch (e) {
    await db.close().catch(() => {});
    console.error(`Database not ready yet (${redact(config.mongoUri)}): ${redact(e.message)}`);
    console.error('Local: start MongoDB with START.bat. Railway: check the database service. Retrying in 10 seconds...');
    retryTimer = setTimeout(bootDatabase, 10000);
  }
}

// The website starts straight away; the database connects in the background and keeps retrying.
const server = app.listen(config.port, () => {
  console.log(`CineShelf running on port ${config.port}`);
});
bootDatabase();

const stop = async () => {
  clearTimeout(retryTimer);
  server.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
