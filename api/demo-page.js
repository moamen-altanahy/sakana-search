'use strict';
// GET /demo - the guided demo, served from the app so it needs no static hosting.
const { page } = require('../lib/demo-page');

module.exports = async (req, res) => {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(page({
    name: 'Sakana property search',
    nameAr: 'سكنى - عرض تجريبي موجّه',
    repo: 'https://github.com/moamen-altanahy/sakana-search'
  }));
};
