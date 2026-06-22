const https = require('https');
const http = require('http');
const { URL } = require('url');
const logger = require('./logger');

const FLOW_URL = process.env.POWER_AUTOMATE_FLOW_URL;
const FLOW_TIMEOUT_MS = parseInt(process.env.FLOW_TIMEOUT_MS ?? '15000', 10);

function fetchFromFlow() {
  return new Promise((resolve, reject) => {
    if (!FLOW_URL) {
      return reject(new Error('POWER_AUTOMATE_FLOW_URL is not configured'));
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(FLOW_URL);
    } catch {
      return reject(new Error('POWER_AUTOMATE_FLOW_URL is not a valid URL'));
    }

    const lib = parsedUrl.protocol === 'https:' ? https : http;
    logger.info('Calling Power Automate Flow', { host: parsedUrl.hostname });

    const req = lib.get(FLOW_URL, (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return reject(new Error(`Flow returned HTTP ${res.statusCode}`));
      }

      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        logger.debug('Flow response received', { bytes: body.length });
        resolve(body);
      });
    });

    req.setTimeout(FLOW_TIMEOUT_MS, () => {
      req.destroy();
      reject(new Error(`Flow request timed out after ${FLOW_TIMEOUT_MS}ms`));
    });

    req.on('error', (err) => {
      reject(new Error(`Flow request failed: ${err.message}`));
    });
  });
}

module.exports = { fetchFromFlow };
