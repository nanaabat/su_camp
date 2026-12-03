const jwt = require('jsonwebtoken');

function requireAdmin(req, res, next) {
  const secret = process.env.JWT_SECRET;
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';

  if (!secret || !token) {
    return res.status(401).json({ error: 'Admin token required' });
  }

  try {
    const payload = jwt.verify(token, secret);
    if (!payload || payload.role !== 'admin' || !payload.sub) {
      return res.status(401).json({ error: 'Invalid or expired admin token' });
    }
    req.admin = { username: payload.sub };
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired admin token' });
  }
}

module.exports = { requireAdmin };
