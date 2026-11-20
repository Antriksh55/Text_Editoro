/**
 * Database migrations — safe to run multiple times (idempotent).
 * Run with: npm run db:migrate
 */
require('dotenv').config();
const { pool } = require('./pool');

const migrations = [
  /* 001 — users */
  `CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name  TEXT NOT NULL,
    color         TEXT NOT NULL DEFAULT '#4A90D9',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  /* 002 — documents */
  `CREATE TABLE IF NOT EXISTS documents (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title            TEXT NOT NULL DEFAULT 'Untitled',
    content_snapshot BYTEA,
    owner_id         UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  /* 003 — versioned snapshots */
  `CREATE TABLE IF NOT EXISTS document_snapshots (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    snapshot    BYTEA NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_snapshots_doc_id
    ON document_snapshots(document_id, created_at DESC)`,

  /* 004 — permissions */
  `DO $$ BEGIN
     IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'doc_role') THEN
       CREATE TYPE doc_role AS ENUM ('owner','editor','viewer');
     END IF;
   END $$;
   CREATE TABLE IF NOT EXISTS document_permissions (
     document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
     user_id     UUID NOT NULL REFERENCES users(id)     ON DELETE CASCADE,
     role        doc_role NOT NULL DEFAULT 'editor',
     PRIMARY KEY (document_id, user_id)
   )`,

  /* 005 — join codes on documents */
  `ALTER TABLE documents
     ADD COLUMN IF NOT EXISTS join_code TEXT UNIQUE`,

  /* 006 — notifications */
  `CREATE TABLE IF NOT EXISTS notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type        TEXT NOT NULL,
    payload     JSONB NOT NULL DEFAULT '{}',
    read        BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_user
    ON notifications(user_id, created_at DESC)`,

  /* 007 — room join requests */
  `CREATE TABLE IF NOT EXISTS room_join_requests (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status      TEXT NOT NULL DEFAULT 'pending',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (document_id, requester_id)
  )`,
];

async function runMigrations() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id         SERIAL PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const { rowCount: applied } = await client.query('SELECT id FROM _migrations');

    for (let i = applied; i < migrations.length; i++) {
      console.log(`[migrate] Applying migration ${i + 1}/${migrations.length}`);
      await client.query(migrations[i]);
      await client.query('INSERT INTO _migrations DEFAULT VALUES');
    }

    await client.query('COMMIT');
    console.log('[migrate] All migrations applied successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[migrate] Migration failed, rolled back:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

runMigrations();
