const jwt = require('jsonwebtoken');
const User = require('../models/User');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  let token = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7);
  }
  // “Sir, yahan hum check karte hain ki authorization header available hai aur Bearer se start ho raha hai ya nahi.
  //  Uske baad substring(7) ki help se Bearer hata kar actual JWT token nikalte hain, taaki aage usko verify kar sakein.”

  if (!token) {
    return res.status(401).json({
      success: false,
      status: 401,
      error: 'Unauthorized',
      message: 'Authentication is required to access this resource',
      timestamp: new Date().toISOString()
    });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const userId = decoded.sub || decoded.id;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(401).json({
        success: false,
        status: 401,
        error: 'Unauthorized',
        message: 'Authentication is required to access this resource',
        timestamp: new Date().toISOString()
      });
    }

    if (user.status === 'SUSPENDED') {
      return res.status(403).json({
        success: false,
        status: 403,
        error: 'Forbidden',
        message: 'Your account is currently suspended. Please contact administrator support.',
        timestamp: new Date().toISOString()
      });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({
      success: false,
      status: 401,
      error: 'Unauthorized',
      message: 'Authentication is required to access this resource',
      timestamp: new Date().toISOString()
    });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'ROLE_ADMIN') {
    return res.status(403).json({
      success: false,
      status: 403,
      error: 'Forbidden',
      message: 'Access denied. Administrator privileges required',
      timestamp: new Date().toISOString()
    });
  }
  next();
}

module.exports = {
  authenticateToken,
  requireAdmin
};
