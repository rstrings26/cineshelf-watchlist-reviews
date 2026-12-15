const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { ObjectId } = require('mongodb');
const { jwtSecret } = require('../config');
const { col } = require('../db');
const { HttpError, ah } = require('../util');

// ---- passwords: scrypt with a random salt per user ----
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// ---- tokens ----
const signToken = (user) => jwt.sign({ sub: String(user._id), role: user.role }, jwtSecret, { expiresIn: '7d' });

async function loadUser(req) {
  const match = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!match) return null;
  try {
    const payload = jwt.verify(match[1], jwtSecret);
    // Always read the role from the database, never trust the token for permissions.
    return await col('users').findOne({ _id: new ObjectId(payload.sub) }, { projection: { passwordHash: 0 } });
  } catch {
    return null;
  }
}

const optionalAuth = ah(async (req, res, next) => {
  req.user = await loadUser(req);
  next();
});

const requireAuth = ah(async (req, res, next) => {
  const user = await loadUser(req);
  if (!user) throw new HttpError(401, 'Please sign in to continue.');
  req.user = user;
  next();
});

const requireAdmin = [
  requireAuth,
  (req, res, next) => (req.user.role === 'admin' ? next() : next(new HttpError(403, 'Only admins can do this.')))
];

const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role });

module.exports = { hashPassword, verifyPassword, signToken, optionalAuth, requireAuth, requireAdmin, publicUser };
