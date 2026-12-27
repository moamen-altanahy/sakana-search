"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPool = getPool;
exports.query = query;
const pg_1 = require("pg");
let pool = null;
function getPool() {
    if (!pool) {
        const connectionString = process.env.DATABASE_URL;
        if (!connectionString)
            throw new Error('DATABASE_URL is not set');
        pool = new pg_1.Pool({ connectionString, max: 1, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 });
    }
    return pool;
}
async function query(text, params) {
    return getPool().query(text, params);
}
