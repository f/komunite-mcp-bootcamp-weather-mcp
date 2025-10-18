import { getUserByToken } from './database.js';

/**
 * Extract Bearer token from Authorization header
 */
export function extractBearerToken(authHeader) {
  if (!authHeader) {
    return null;
  }

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') {
    return null;
  }

  return parts[1];
}

/**
 * Express middleware to authenticate requests using Bearer token
 */
export function authenticateRequest(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = extractBearerToken(authHeader);

  if (!token) {
    return res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: Missing or invalid Authorization header',
      },
      id: null,
    });
  }

  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: Invalid token',
      },
      id: null,
    });
  }

  // Attach user to request object
  req.user = user;
  next();
}
