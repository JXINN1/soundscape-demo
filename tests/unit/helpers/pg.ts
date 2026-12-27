/**
 * In-process Postgres (PGlite) with a minimal stand-in for Supabase's auth schema
 * (auth.users, auth.uid(), anon/authenticated roles). Optionally loads PostGIS so the production
 * spatial path is exercised; without it the haversine fallback is used.
 */
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import { readFileSync } from "node:fs";
import path from "node:path";

export const USER_A = "11111111-1111-4111-8111-111111111111";
export const USER_B = "22222222-2222-4222-8222-222222222222";
export const USER_C = "33333333-3333-4333-8333-333333333333";

export function migration(name: string): string {
  return readFileSync(path.resolve(import.meta.dirname, "../../../supabase/migrations", name), "utf8");
}

export const MIGRATIONS = ["0001_init.sql", "0002_field04_shared_world.sql", "0003_storage_photos.sql", "0004_mood_layer.sql", "0005_kaist_shared_field.sql", "0006_calm_feeling.sql", "0007_contributor_board.sql", "0008_credits_invites_waitlist.sql", "0009_activity_points.sql", "0010_contributor_names.sql"];

export interface TestDb {
  db: PGlite;
  as<T>(uid: string | null, fn: () => Promise<T>): Promise<T>;
  rows<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  rpc<T = unknown>(sql: string, params?: unknown[]): Promise<T>;
  apply(names: string[]): Promise<void>;
}

export async function createDb(opts: { postgis?: boolean; migrations?: string[] } = {}): Promise<TestDb> {
  const db = opts.postgis ? new PGlite({ extensions: { postgis } }) : new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create schema extensions;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    grant usage on schema extensions to anon, authenticated;
    grant usage on schema public to anon, authenticated;
    -- mimic Supabase's broad default grants so the migrations' REVOKEs are exercised
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    insert into auth.users (id) values ('${USER_A}'), ('${USER_B}'), ('${USER_C}');
  `);

  const t: TestDb = {
    db,
    async as(uid, fn) {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ""}', false);`);
      await db.exec(uid ? "set role authenticated" : "set role anon");
      try {
        return await fn();
      } finally {
        await db.exec("reset role");
      }
    },
    async rows(sql, params = []) {
      return (await db.query(sql, params)).rows as never;
    },
    async rpc(sql, params = []) {
      const r = await db.query<{ r: unknown }>(sql, params);
      return r.rows[0]?.r as never;
    },
    async apply(names) {
      for (const n of names) await db.exec(migration(n));
    },
  };
  await t.apply(opts.migrations ?? MIGRATIONS);
  return t;
}
