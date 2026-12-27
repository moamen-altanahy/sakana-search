"use strict";
const handler = require("./index");
// The deployed function for /api/listings: it hands the same request to the router with the route set.
function route(req, res) {
    const u = new URL(String(req.url || '/'), 'http://x');
    req.url = '/api/listings' + (u.search || '');
    return handler(req, res);
}
module.exports = route;
