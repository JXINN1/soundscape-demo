#!/usr/bin/env node
/**
 * KAIST starter catalog tooling (Node ≥ 22.18, runs the TypeScript sources directly via type stripping).
 *
 *   npm run seed:validate                 validate the checked-in catalog + generated files (no writes, no network)
 *   npm run seed:kaist -- --emit          regenerate src/lib/fields/kaistSeed.generated.ts and supabase/seed/kaist_beta_v1.sql
 *   npm run seed:kaist -- --dry-run       validate; if a target is configured, ask the database what WOULD change (no writes)
 *   npm run seed:kaist -- --apply         idempotent import into the configured DEVELOPMENT database
 *
 * Target database (server-side environment only — never NEXT_PUBLIC_*, never logged):
 *   SEED_SUPABASE_URL           https://<project-ref>.supabase.co
 *   SEED_SUPABASE_SERVICE_KEY   the project's service_role / secret key (only this script uses it)
 *   SEED_CONFIRM_PROJECT_REF    must equal <project-ref> for --apply (guards against the wrong project)
 * Alternative without any key on your machine: paste supabase/seed/kaist_beta_v1.sql into the SQL Editor.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { adaptCatalog, importPayload, renderGeneratedModule, renderSeedSql, validateCatalog } from "../src/lib/fields/seedCore.ts";

const root = path.resolve(import.meta.dirname, "..");
const CATALOG = path.join(root, "data/kaist-seed/catalog-kaist-beta-v1.json");
const GENERATED = path.join(root, "src/lib/fields/kaistSeed.generated.ts");
const SQL = path.join(root, "supabase/seed/kaist_beta_v1.sql");

const args = new Set(process.argv.slice(2));
const mode = args.has("--emit") ? "emit" : args.has("--apply") ? "apply" : args.has("--dry-run") ? "dry-run" : "validate";

const catalog = JSON.parse(readFileSync(CATALOG, "utf8"));
const report = validateCatalog(catalog);
const bundle = adaptCatalog(catalog);

function printReport() {
  const c = report.counts;
  console.log(`KAIST starter catalog ${catalog.catalogVersion} (${path.relative(root, CATALOG)})`);
  console.log(`  hubs ${c.hubs} · Drops ${c.drops} · distinct songs ${c.distinctSongs} · per hub ${Object.values(c.perHub).join("/")}`);
  console.log(`  feelings ${Object.entries(c.emotions).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  console.log(`  Spotify identity evidence: ${c.readableTrackPages} readable track pages · ${c.searchListingOnly} search listing only`);
  console.log(`  deterministic ids: ${bundle.drops[0].seedKey} → ${bundle.drops[0].id} …`);
  for (const w of report.warnings) console.log(`  warning: ${w}`);
  for (const e of report.errors) console.log(`  ERROR: ${e}`);
  console.log(report.ok ? "  result: VALID" : `  result: INVALID (${report.errors.length} errors)`);
}

function drift(): string[] {
  const out: string[] = [];
  const read = (p: string) => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return null;
    }
  };
  if (read(GENERATED) !== renderGeneratedModule(bundle)) out.push(`${path.relative(root, GENERATED)} is out of date — run npm run seed:kaist -- --emit`);
  if (read(SQL) !== renderSeedSql(bundle)) out.push(`${path.relative(root, SQL)} is out of date — run npm run seed:kaist -- --emit`);
  return out;
}

async function target() {
  const url = process.env.SEED_SUPABASE_URL ?? "";
  const key = process.env.SEED_SUPABASE_SERVICE_KEY ?? "";
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || key.length < 20) return null;
  const ref = new URL(url).hostname.split(".")[0];
  const { createClient } = await import("@supabase/supabase-js");
  return { ref, sb: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

async function main() {
  printReport();
  if (!report.ok) process.exit(1);

  if (mode === "emit") {
    mkdirSync(path.dirname(SQL), { recursive: true });
    writeFileSync(GENERATED, renderGeneratedModule(bundle));
    writeFileSync(SQL, renderSeedSql(bundle));
    console.log(`wrote ${path.relative(root, GENERATED)} and ${path.relative(root, SQL)}`);
    return;
  }

  const d = drift();
  for (const x of d) console.log(`  ERROR: ${x}`);
  if (d.length) process.exit(1);
  if (mode === "validate") return;

  const t = await target();
  if (!t) {
    console.log(mode === "dry-run"
      ? "dry-run: no target database configured (SEED_SUPABASE_URL / SEED_SUPABASE_SERVICE_KEY) — local validation only, nothing written."
      : "apply: SEED_SUPABASE_URL and SEED_SUPABASE_SERVICE_KEY are required (server-side environment). Nothing written.");
    if (mode === "apply") process.exit(2);
    return;
  }
  if (mode === "apply" && process.env.SEED_CONFIRM_PROJECT_REF !== t.ref) {
    console.log(`apply: set SEED_CONFIRM_PROJECT_REF=${t.ref} to confirm this is your development project. Nothing written.`);
    process.exit(2);
  }
  const { data, error } = await t.sb.rpc("import_kaist_seed", { p_payload: importPayload(bundle), p_dry_run: mode === "dry-run" });
  if (error) {
    console.log(`database error: ${error.message}${/import_kaist_seed/.test(error.message) ? " (apply migration 0005 first)" : ""}`);
    process.exit(1);
  }
  console.log(`${mode} on project ${t.ref}:`, JSON.stringify(data, null, 2));
}

void main();
