const { ObjectId } = require('mongodb');

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const bad = (message, details) => new HttpError(400, message, details);

// Wraps an async route so thrown errors reach the central error handler.
const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const GENRES = [
  'Action', 'Adventure', 'Animation', 'Biography', 'Comedy', 'Crime', 'Drama', 'Family', 'Fantasy',
  'History', 'Horror', 'Music', 'Mystery', 'Romance', 'Sci-Fi', 'Thriller', 'War', 'Western'
];

// Query-string values must be plain strings (blocks ?q[$ne]= style NoSQL injection).
function qstr(value, max = 100) {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw bad('Invalid query parameter.');
  return value.trim().slice(0, max);
}

function qint(value, { min = -Infinity, max = Infinity, fallback = null } = {}) {
  if (value === undefined || value === '') return fallback;
  if (typeof value !== 'string' || !/^-?\d+$/.test(value)) throw bad('Invalid number in query.');
  const n = Number(value);
  return Math.min(max, Math.max(min, n));
}

function oid(value, label = 'id') {
  if (typeof value !== 'string' || !/^[a-f0-9]{24}$/i.test(value)) throw bad(`Invalid ${label}.`);
  return new ObjectId(value);
}

function text(value, label, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    throw bad(`${label} is required.`);
  }
  if (typeof value !== 'string') throw bad(`${label} must be text.`);
  const t = value.trim();
  if (t.length < min) throw bad(`${label} must be at least ${min} characters.`);
  if (t.length > max) throw bad(`${label} must be at most ${max} characters.`);
  return t;
}

function integer(value, label, { min, max, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return undefined;
    throw bad(`${label} is required.`);
  }
  const n = typeof value === 'string' && /^-?\d+$/.test(value.trim()) ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${label} must be a whole number from ${min} to ${max}.`);
  return n;
}

function page(req, defaultLimit = 12, maxLimit = 48) {
  const p = qint(req.query.page, { min: 1, fallback: 1 });
  const limit = qint(req.query.limit, { min: 1, max: maxLimit, fallback: defaultLimit });
  return { page: p, limit, skip: (p - 1) * limit };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const dateOnly = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

module.exports = { HttpError, bad, ah, GENRES, qstr, qint, oid, text, integer, page, escapeRegex, dateOnly };
