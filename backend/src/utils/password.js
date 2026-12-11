const crypto = require('crypto');

const KEY_LEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEY_LEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, 'hex');
  let actual;
  try {
    actual = crypto.scryptSync(password, salt, KEY_LEN);
  } catch (_) {
    return false;
  }
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function validatePassword(password) {
  const errors = [];
  if (typeof password !== 'string' || password.length < 8) errors.push('Password must be at least 8 characters long');
  if (typeof password === 'string' && password.length > 128) errors.push('Password must be at most 128 characters long');
  if (typeof password === 'string' && password.length >= 8) {
    if (!/[A-Za-z]/.test(password)) errors.push('Password must contain at least one letter');
    if (!/[0-9]/.test(password)) errors.push('Password must contain at least one number');
  }
  return errors;
}

module.exports = { hashPassword, verifyPassword, generateToken, hashToken, validatePassword };
