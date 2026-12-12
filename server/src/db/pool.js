require('dotenv').config();
const { Pool } = require('pg');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL environment variable is required');
}

// Detect Neon or any cloud Postgres that needs SSL
const needsSSL =
  process.env.DATABASE_URL.includes('neon.tech') ||
  process.env.DATABASE_URL.includes('sslmode=require');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,                      // Neon free tier has connection limits
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl: needsSSL ? { rejectUnauthorized: false } : false,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected pool error:', err.message);
});

module.exports = { pool };
