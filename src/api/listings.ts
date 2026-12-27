import type { ApiRequest, ApiResponse } from '../lib/http';
import handler = require('./index');

// The deployed function for /api/listings: it hands the same request to the router with the route set.
function route(req: ApiRequest, res: ApiResponse): Promise<void> {
  const u = new URL(String(req.url || '/'), 'http://x');
  req.url = '/api/listings' + (u.search || '');
  return handler(req, res);
}

export = route;
