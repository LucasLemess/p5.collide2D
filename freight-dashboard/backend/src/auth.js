const API_KEY = process.env.API_KEY;

/**
 * Simple API-key middleware. Clients must send:
 *   Authorization: Bearer <API_KEY>
 * or
 *   X-API-Key: <API_KEY>
 */
function requireApiKey(req, res, next) {
  if (!API_KEY) {
    // If no key is configured, block all traffic for safety
    return res.status(503).json({ error: 'API authentication is not configured on the server' });
  }

  const authHeader = req.headers['authorization'] ?? '';
  const headerKey = req.headers['x-api-key'] ?? '';

  const provided = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : headerKey;

  if (!provided || provided !== API_KEY) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  next();
}

module.exports = { requireApiKey };
