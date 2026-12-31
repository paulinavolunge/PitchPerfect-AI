import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync('supabase/migrations/20261231220000_security_phase2_refunds_quotas_lockdown.sql', 'utf8');
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const P = '00000000-0000-0000-0000-00000000000c';
let db: PGlite;

const stub = (sig: string, returns = 'jsonb', ret = 'RETURN jsonb_build_object();') =>
  `CREATE FUNCTION public.${sig} RETURNS ${returns} LANGUAGE plpgsql SECURITY DEFINER AS $$\nBEGIN\n  ${ret}\nEND;$$;`;
const as = async (role: string, uid: string | null, sql: string) => {
  await db.exec(`SELECT set_config('request.jwt.claims', '${JSON.stringify({ role, sub: uid })}', false); SET ROLE ${role};`);
  try { return (await db.query<any>(sql)).rows; } finally { await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claims', '', false);`); }
};
const credits = async (id: string) => (await db.query<any>(`SELECT credits_remaining c FROM user_profiles WHERE id='${id}'`)).rows[0]?.c;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role' $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, is_anonymous boolean DEFAULT false);
    CREATE TABLE public.user_profiles (id uuid PRIMARY KEY, credits_remaining int NOT NULL DEFAULT 5, trial_used boolean NOT NULL DEFAULT false,
      is_premium boolean DEFAULT false, subscription_plan text DEFAULT 'free', stripe_customer_id text, stripe_subscription_id text,
      streak_freezes_available int NOT NULL DEFAULT 0, updated_at timestamptz);
    CREATE TABLE public.pending_credits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, credits int, stripe_session_id text UNIQUE,
      consumed_at timestamptz, consumed_user_id uuid, purchase_type text NOT NULL DEFAULT 'pack');
    CREATE TABLE public.user_roles (user_id uuid, role text);
    CREATE TABLE public.voice_rate_limits (created_at timestamptz, blocked_until timestamptz);
    CREATE TABLE public.security_logs (user_id uuid, event_type text);
    ${['admin_activity_log', 'usage_log', 'login_events', 'practice_sessions'].map((t) => `CREATE TABLE public.${t} (user_id uuid);`).join('')}
    ${stub('atomic_deduct_credits(a uuid, b text, c integer)')} ${stub('cleanup_old_log_data()', 'void', 'NULL;')}
    ${stub('log_security_event(t text, d jsonb, p_user_id uuid DEFAULT NULL)', 'void', 'INSERT INTO public.security_logs VALUES (p_user_id, t);')}
    ${stub('check_rate_limit(p_user_id uuid, p_ip_address inet, p_action text)', 'jsonb', 'RETURN to_jsonb(p_user_id);')}
    ${stub('validate_content_safety(p_content text, p_user_id uuid)')} ${stub('validate_voice_input(p_input text, p_user_id uuid)')}
    ${stub('validate_file_upload(a text, b bigint, c text, p_user_id uuid)')} ${stub('secure_validate_file_upload(a text, b bigint, c text, p_user_id uuid)')}
    ${stub('is_verified_admin()', 'boolean', "RETURN EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin');")}
    ${stub('manage_subscription(a text)', 'void', 'NULL;')}
    CREATE FUNCTION public.protect_billing_fields() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$;
    CREATE TRIGGER protect_billing_fields BEFORE UPDATE ON user_profiles FOR EACH ROW EXECUTE FUNCTION protect_billing_fields();
    CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END; $$;
    CREATE TRIGGER u AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();
    GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;`);
  await db.exec(migration);
  await db.exec(migration); // safe to re-run
}, 60_000);
afterAll(() => db?.close());

describe('refund reversal', () => {
  it('removes unused pack credits once, and never below zero', async () => {
    await db.exec(`INSERT INTO user_profiles(id, credits_remaining) VALUES ('${A}', 7);
      INSERT INTO pending_credits(email, credits, stripe_session_id, consumed_at, consumed_user_id) VALUES ('a', 5, 's1', now(), '${A}'), ('a', 15, 's2', now(), '${A}');`);
    const run = (s: string) => as('service_role', null, `SELECT reverse_credit_pack('${s}', 'refund') r`);
    expect((await run('s1'))[0].r).toEqual({ status: 'reversed', credits_removed: 5 });
    expect((await run('s1'))[0].r.status).toBe('already_reversed');
    expect(await credits(A)).toBe(2);
    expect((await run('s2'))[0].r.credits_removed).toBe(2);
    expect(await credits(A)).toBe(0);
    expect((await run('nope'))[0].r.status).toBe('not_found');
  });
  it('voids an unclaimed pack and leaves active plans alone', async () => {
    await db.exec(`INSERT INTO user_profiles(id, credits_remaining, is_premium) VALUES ('${P}', 9999, true);
      INSERT INTO pending_credits(email, credits, stripe_session_id) VALUES ('new', 5, 's3');
      INSERT INTO pending_credits(email, credits, stripe_session_id, consumed_at, consumed_user_id) VALUES ('p', 5, 's4', now(), '${P}');`);
    await as('service_role', null, `SELECT reverse_credit_pack('s3', 'refund'), reverse_credit_pack('s4', 'refund')`);
    expect((await db.query<any>(`SELECT consumed_at IS NOT NULL c FROM pending_credits WHERE stripe_session_id='s3'`)).rows[0].c).toBe(true);
    expect(await credits(P)).toBe(9999);
  });
});

describe('daily limits', () => {
  const use = async (s: string, cost: number, limit: number, all: number | null = null) =>
    (await as('service_role', null, `SELECT consume_ai_quota('tts', '${s}', ${cost}, ${limit}, ${all ?? 'NULL'}) ok`))[0].ok;
  it('stops at the limit and resets nothing on refusal', async () => {
    expect([await use('x', 6, 10), await use('x', 6, 10), await use('x', 4, 10), await use('x', 1, 10)]).toEqual([true, false, true, false]);
    expect(await use('y', 11, 10)).toBe(false);
    expect(await use('y', -5, 10)).toBe(false);
  });
  it('enforces the shared guest ceiling without charging the refused guest', async () => {
    expect([await use('g1', 5, 10, 8), await use('g2', 5, 10, 8), await use('g2', 3, 10, 8)]).toEqual([true, false, true]);
    expect((await db.query<any>(`SELECT units FROM ai_usage_daily WHERE bucket='tts:g2'`)).rows[0].units).toBe(3);
  });
});

describe('browser access', () => {
  it('cannot call server-only functions or read usage', async () => {
    for (const role of ['anon', 'authenticated']) for (const q of [
      `SELECT consume_ai_quota('tts','z',1,10)`, `SELECT reverse_credit_pack('s1','x')`, `SELECT cleanup_old_log_data()`,
      `SELECT atomic_deduct_credits('${A}','x',-5)`, `SELECT manage_subscription('x')`, `SELECT * FROM ai_usage_daily`,
    ]) await expect(as(role, A, q), `${role}: ${q}`).rejects.toThrow(/permission denied/);
    await expect(as('anon', null, `SELECT is_verified_admin()`)).rejects.toThrow(/permission denied/);
    await expect(as('authenticated', A, `SELECT cleanup_expired_rate_limits()`)).rejects.toThrow(/permission denied/);
  });
  it('cannot self-grant credits, a plan or streak freezes', async () => {
    await as('authenticated', B, `INSERT INTO user_profiles(id, credits_remaining, is_premium, subscription_plan) VALUES ('${B}', 999, true, 'team')`);
    await as('authenticated', B, `UPDATE user_profiles SET credits_remaining = 999, is_premium = true, streak_freezes_available = 9 WHERE id='${B}'`);
    expect((await db.query<any>(`SELECT credits_remaining c, is_premium p, subscription_plan s, streak_freezes_available f FROM user_profiles WHERE id='${B}'`)).rows[0])
      .toEqual({ c: 0, p: false, s: 'free', f: 0 });
  });
  it('uses the real caller, not a supplied id', async () => {
    expect((await as('authenticated', B, `SELECT check_rate_limit('${A}', NULL, 'x') id`))[0].id).toBe(B);
    await db.exec(`INSERT INTO user_roles VALUES ('${A}', 'admin')`);
    expect((await as('authenticated', B, `SELECT check_user_permission('${A}', 'admin') ok`))[0].ok).toBe(false);
  });
  it('signups still get 5 credits; anonymous sign-ins get none', async () => {
    const [n, g] = ['00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d2'];
    await db.exec(`INSERT INTO auth.users VALUES ('${n}', false), ('${g}', true)`);
    expect([await credits(n), await credits(g)]).toEqual([5, 0]);
  });
});
