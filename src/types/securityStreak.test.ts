import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync('supabase/migrations/20270101060734_bbc7b018-91dc-45cc-8c36-0aa8304bdf81.sql', 'utf8');
const U = '00000000-0000-0000-0000-000000000001';
let db: PGlite;
const insertAs = async (role: string, cols: string, vals: string) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${U}', false); SELECT set_config('request.jwt.claim.role', '${role}', false)`);
  const r = await db.query<any>(
    `INSERT INTO practice_sessions (user_id, ${cols}) VALUES ('${U}', ${vals})
     RETURNING status, score, reason, created_at > now() - interval '1 minute' AS today`);
  return r.rows[0];
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
    CREATE TABLE ai_rounds (subject text, scores int NOT NULL DEFAULT 0, last_used_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE practice_sessions (user_id uuid, score int, status text NOT NULL DEFAULT 'scored', reason text,
      created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());`);
  await db.exec(migration); await db.exec(migration);
}, 60_000);
afterAll(() => db?.close());

describe('a streak only counts rounds the server scored', () => {
  it('a backdated, self-declared scored round does not count', async () => {
    const row = await insertAs('authenticated', 'score, status, created_at', `9, 'scored', now() - interval '1 day'`);
    expect(row).toMatchObject({ status: 'failed', score: null, reason: 'unverified_score', today: true });
  });
  it('an old server score cannot be reused', async () => {
    await db.exec(`INSERT INTO ai_rounds VALUES ('user:${U}', 1, now() - interval '2 hours')`);
    expect((await insertAs('authenticated', 'score', '9')).status).toBe('failed');
  });
  it('a round the server just scored counts, dated today', async () => {
    await db.exec(`INSERT INTO ai_rounds VALUES ('user:${U}', 1, now())`);
    const row = await insertAs('authenticated', 'score, status, created_at', `7, 'scored', now() - interval '3 days'`);
    expect(row).toMatchObject({ status: 'scored', score: 7, today: true });
  });
  it('server writes are left alone', async () => {
    await db.exec(`DELETE FROM ai_rounds`);
    const row = await insertAs('service_role', 'score, status, created_at', `8, 'scored', now() - interval '1 day'`);
    expect(row).toMatchObject({ status: 'scored', score: 8, today: false });
  });
});
