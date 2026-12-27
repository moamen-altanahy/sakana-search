// Request plumbing for the API: one place that sets the headers every response carries,
// hands out a request id, keeps one JSON error shape, and limits the writes.
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface HeaderBag { [key: string]: string | string[] | undefined }
export interface RequestLike {
  headers?: HeaderBag;
  socket?: { remoteAddress?: string };
}
export interface LimiterResult { ok: boolean; retryAfter: number }

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

const ALLOWED_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/sakana-search\.vercel\.app$|^https:\/\/moamen-altanahy\.github\.io$/;

function header(req: RequestLike | undefined, name: string): string {
  const bag = (req && req.headers) || {};
  const value = bag[name] !== undefined ? bag[name] : bag[name.toLowerCase()];
  if (Array.isArray(value)) return value[0] || '';
  return typeof value === 'string' ? value : '';
}

export function requestId(req?: RequestLike): string {
  const given = header(req, 'x-request-id');
  if (given && /^[A-Za-z0-9._-]{6,64}$/.test(given)) return given;
  return crypto.randomBytes(16).toString('hex');
}

export function clientKey(req?: RequestLike): string {
  const fwd = header(req, 'x-forwarded-for');
  return (fwd && fwd.split(',')[0].trim()) || (req && req.socket && req.socket.remoteAddress) || 'unknown';
}

// The UI is served from the same origin, so the API only answers its own origin.
export function applyHeaders(res: ServerResponse, req: RequestLike | undefined, rid: string): void {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  res.setHeader('X-Request-ID', rid);
  res.setHeader('Vary', 'Origin');
  const origin = header(req, 'origin');
  if (ALLOWED_ORIGIN.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-ID');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }
}

export class WindowLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly hits: Map<string, { start: number; count: number }>;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
  }

  check(key: string): LimiterResult {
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
  }
}

// ?section= returns one part of a payload instead of the whole of it.
export function pickSection<T extends Record<string, unknown>>(data: T, section?: string | null): Record<string, unknown> {
  if (!section) return data;
  if (!Object.prototype.hasOwnProperty.call(data, section)) {
    const err = new Error('unknown section; available: ' + Object.keys(data).sort().join(', ')) as Error & { status?: number };
    err.status = 400;
    throw err;
  }
  return { [section]: data[section] };
}

export type { IncomingMessage, ServerResponse };
