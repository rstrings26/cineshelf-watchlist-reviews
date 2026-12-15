const path = require('path');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const prod = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  if (prod) throw new Error('JWT_SECRET must be set when NODE_ENV=production.');
  // Development only: a fresh secret per start means old tokens stop working after a restart.
  jwtSecret = crypto.randomBytes(32).toString('hex');
}

module.exports = {
  prod,
  jwtSecret,
  port: Number(process.env.PORT) || 4000,
  // Railway's MongoDB plugin exposes MONGO_URL; local setups use MONGODB_URI.
  mongoUri: process.env.MONGODB_URI || process.env.MONGO_URL || 'mongodb://localhost:27117',
  dbName: process.env.DB_NAME || 'cineshelf',
  // Fill an empty database with the starter catalogue when the server boots (used on Railway).
  seedOnStart: process.env.SEED_ON_START === 'true',
  // The "Use demo account" button. Always on locally; opt-in on a public server.
  demoLogin: !prod || process.env.DEMO_LOGIN === 'true',
  adminPassword: process.env.ADMIN_PASSWORD || ''
};
