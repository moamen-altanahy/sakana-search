'use strict';
// Request plumbing for the API: one place that sets the headers every response carries,
// hands out a request id, keeps one JSON error shape, and limits the writes.
const crypto = require('crypto');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const ALLOWED_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/sakana-search\.vercel\.app$|^https:\/\/moamen-altanahy\.github\.io$/;

function requestId(req) {
  const given = (req && req.headers && (req.headers['x-request-id'] || req.headers['X-Request-Id'])) || '';
  if (typeof given === 'string' && /^[A-Za-z0-9._-]{6,64}$/.test(given)) return given;
  return crypto.randomBytes(16).toString('hex');
}

function clientKey(req) {
  const fwd = req && req.headers && (req.headers['x-forwarded-for'] || req.headers['X-Forwarded-For']);
  return (typeof fwd === 'string' && fwd.split(',')[0].trim()) || (req && req.socket && req.socket.remoteAddress) || 'unknown';
}

// The UI is served from the same origin, so the API only answers its own origin.
function applyHeaders(res, req, rid) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  res.setHeader('X-Request-ID', rid);
  res.setHeader('Vary', 'Origin');
  const origin = (req && req.headers && req.headers.origin) || '';
  if (ALLOWED_ORIGIN.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-ID');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }
}

function WindowLimiter(limit, windowMs) {
  this.limit = limit;
  this.windowMs = windowMs;
  this.hits = new Map();
}

WindowLimiter.prototype.check = function check(key) {
  const now = Date.now();
  const entry = this.hits.get(key);
  if (!entry || now - entry.start >= this.windowMs) {
    this.hits.set(key, { start: now, count: 1 });
    return { ok: true, retryAfter: 0 };
  }
  if (entry.count >= this.limit) {
    return { ok: false, retryAfter: Math.ceil((this.windowMs - (now - entry.start)) / 1000) };
  }
  entry.count += 1;
  return { ok: true, retryAfter: 0 };
};

// ?section= returns one part of a payload instead of the whole of it.
function pickSection(data, section) {
  if (!section) return data;
  if (!Object.prototype.hasOwnProperty.call(data, section)) {
    const err = new Error('unknown section; available: ' + Object.keys(data).sort().join(', '));
    err.status = 400;
    throw err;
  }
  return { [section]: data[section] };
}

module.exports = { applyHeaders, requestId, clientKey, WindowLimiter, pickSection, SECURITY_HEADERS };
