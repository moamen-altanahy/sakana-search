import type { IncomingMessage, ServerResponse } from 'node:http';

// The shape both the local server and the deployed function hand the handler: Node's request and
// response, plus the parsed query string the router fills in before it calls in.
export interface ApiRequest extends IncomingMessage {
  query?: Record<string, string>;
  body?: unknown;
}
export interface ApiResponse extends ServerResponse {
  __rid?: string;
}
