const express = require('express');
const { col } = require('../db');
const { HttpError, ah, bad, text } = require('../util');
const { hashPassword, verifyPassword, signToken, requireAuth, publicUser } = require('../middleware/auth');

const router = express.Router();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function readEmail(value) {
  const email = text(value, 'Email', { max: 120 }).toLowerCase();
  if (!EMAIL.test(email)) throw bad('Enter a valid email address.');
  return email;
}

router.post('/register', ah(async (req, res) => {
  const name = text(req.body.name, 'Name', { min: 2, max: 40 });
  const email = readEmail(req.body.email);
  const password = text(req.body.password, 'Password', { min: 8, max: 72 });
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) throw bad('Password needs at least one letter and one number.');

  const user = { name, email, passwordHash: hashPassword(password), role: 'member', createdAt: new Date() };
  try {
    const { insertedId } = await col('users').insertOne(user);
    user._id = insertedId;
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'An account with this email already exists.');
    throw e;
  }
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
}));

router.post('/login', ah(async (req, res) => {
  const email = readEmail(req.body.email);
  const password = text(req.body.password, 'Password', { max: 72 });
  const user = await col('users').findOne({ email });
  // Same message for "no such user" and "wrong password" so emails cannot be probed.
  if (!user || !verifyPassword(password, user.passwordHash)) throw new HttpError(401, 'Email or password is incorrect.');
  res.json({ token: signToken(user), user: publicUser(user) });
}));

router.get('/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

module.exports = router;
