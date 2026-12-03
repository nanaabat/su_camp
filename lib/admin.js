const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Admin = require('../models/admin');
const { TOKEN_TTL, TOKEN_TTL_SECONDS } = require('./constants');
const { HttpError } = require('./httpError');

const BCRYPT_ROUNDS = 10;

let dummyHashPromise;

function dummyHash() {
  if (!dummyHashPromise) dummyHashPromise = bcrypt.hash('not-a-real-admin-password', BCRYPT_ROUNDS);
  return dummyHashPromise;
}

function signAdmin(username) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new HttpError(500, 'JWT_SECRET is not configured');
  return jwt.sign({ role: 'admin', sub: username }, secret, { expiresIn: TOKEN_TTL });
}

async function loginAdmin(username, password) {
  const name = typeof username === 'string' ? username.trim().toLowerCase() : '';
  const plain = typeof password === 'string' ? password : '';
  if (!name || !plain) throw new HttpError(400, 'username and password are required');

  const admin = await Admin.findOne({ username: name }).exec();
  const hash = admin ? admin.passwordHash : await dummyHash();
  const matches = await bcrypt.compare(plain, hash);
  if (!admin || !matches) throw new HttpError(401, 'Invalid username or password');

  return {
    token: signAdmin(admin.username),
    token_type: 'Bearer',
    expires_in: TOKEN_TTL_SECONDS,
    admin: { username: admin.username }
  };
}

/**
 * Create or refresh the admin named by the environment.
 * The password is read from the process environment and is never written to disk by this module.
 * No-op when either variable is unset, so local tests can insert their own admin.
 */
async function ensureAdminFromEnv() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) return { created: false, skipped: true };

  const name = username.trim().toLowerCase();
  if (!name || password.length < 8) {
    throw new HttpError(500, 'ADMIN_USERNAME must be set and ADMIN_PASSWORD must be at least 8 characters');
  }

  const existing = await Admin.findOne({ username: name }).exec();
  if (existing && await bcrypt.compare(password, existing.passwordHash)) {
    return { created: false, skipped: false };
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await Admin.updateOne(
    { username: name },
    { $set: { username: name, passwordHash } },
    { upsert: true }
  ).exec();
  return { created: !existing, skipped: false };
}

module.exports = {
  loginAdmin,
  ensureAdminFromEnv,
  BCRYPT_ROUNDS
};
