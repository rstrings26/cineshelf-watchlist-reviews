const config = require('./config');
const { connect, close } = require('./db');
const app = require('./app');

(async () => {
  try {
    await connect();
  } catch (e) {
    console.error(`\nCould not reach MongoDB at ${config.mongoUri}.\nStart it first (scripts\\start-mongo.ps1 or START.bat), then run this again.\n(${e.message})`);
    process.exit(1);
  }
  if (config.seedOnStart) {
    try { await require('./seed').seed(); } catch (e) { console.error('Seeding failed:', e.message); }
  }
  const server = app.listen(config.port, () => {
    console.log(`CineShelf running at http://localhost:${config.port}`);
  });

  const stop = async () => {
    server.close();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})();
