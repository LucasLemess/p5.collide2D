require('dotenv').config();

const express = require('express');
const cors = require('cors');
const logger = require('./logger');
const { requireApiKey } = require('./auth');
const { fetchFromFlow } = require('./flowClient');
const { parseCSV } = require('./csvParser');

const app = express();
const PORT = process.env.PORT ?? 3001;

// ---------------------------------------------------------------------------
// CORS — restrict to the origin(s) that serve your frontend
// ---------------------------------------------------------------------------
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5500')
  .split(',')
  .map(o => o.trim());

app.use(cors({
  origin: (origin, cb) => {
    // Allow non-browser calls (curl, Postman) only in dev
    if (!origin && process.env.NODE_ENV !== 'production') return cb(null, true);
    if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
    cb(new Error(`CORS: origin "${origin}" not allowed`));
  },
  methods: ['GET'],
}));

// ---------------------------------------------------------------------------
// Request logging
// ---------------------------------------------------------------------------
app.use((req, _res, next) => {
  logger.info('Incoming request', { method: req.method, path: req.path, ip: req.ip });
  next();
});

// ---------------------------------------------------------------------------
// Health check (no auth required — for load-balancer/internal probes)
// ---------------------------------------------------------------------------
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ---------------------------------------------------------------------------
// Freight data endpoint
// ---------------------------------------------------------------------------
app.get('/api/freight', requireApiKey, async (_req, res) => {
  try {
    const raw = await fetchFromFlow();

    // Flow can return raw CSV or a JSON wrapper { csv: "..." }
    let csvText;
    try {
      const parsed = JSON.parse(raw);
      csvText = parsed.csv ?? parsed.data ?? raw;
    } catch {
      csvText = raw; // already plain CSV
    }

    const { records, errors } = parseCSV(csvText);

    if (errors.length) {
      logger.warn('Some rows failed validation', { count: errors.length, errors });
    }

    logger.info('Freight data served', { recordCount: records.length, errorCount: errors.length });

    res.json({
      data: records,
      meta: {
        total: records.length,
        validationErrors: errors,
        fetchedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    logger.error('Failed to fetch freight data', { message: err.message });
    res.status(502).json({ error: 'Failed to retrieve freight data. Try again later.' });
  }
});

// ---------------------------------------------------------------------------
// 404 fallback
// ---------------------------------------------------------------------------
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// ---------------------------------------------------------------------------
// Global error handler
// ---------------------------------------------------------------------------
app.use((err, _req, res, _next) => {
  logger.error('Unhandled error', { message: err.message });
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  logger.info(`Freight API server started`, { port: PORT, env: process.env.NODE_ENV ?? 'development' });
});

module.exports = app; // for testing
