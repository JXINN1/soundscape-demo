// Scans built client assets (.next/static) for server-only secrets.
// Usage: AUDD_API_TOKEN=<value> KAKAO_REST_API_KEY=<value> ACTIVITY_SECRET=<value> npm run build && (same env) npm run check:secrets
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const root = path.resolve(".next/static");
const needles = [
  ["AUDD_API_TOKEN value", process.env.AUDD_API_TOKEN],
  ["SUPABASE_SERVICE_ROLE_KEY value", process.env.SUPABASE_SERVICE_ROLE_KEY],
  ["KAKAO_REST_API_KEY value", process.env.KAKAO_REST_API_KEY],
  ["literal 'KAKAO_REST_API_KEY'", "KAKAO_REST_API_KEY"],
  ["Kakao Local endpoint (client must use /api/places)", "dapi.kakao.com"],
  ["literal 'service_role'", "service_role"],
  ["literal 'AUDD_API_TOKEN'", "AUDD_API_TOKEN"],
  ["AudD endpoint (client must never call AudD directly)", "api.audd.io"],
  ["ACTIVITY_SECRET value", process.env.ACTIVITY_SECRET],
  ["literal 'ACTIVITY_SECRET'", "ACTIVITY_SECRET"],
  ["SEED_SUPABASE_SERVICE_KEY value", process.env.SEED_SUPABASE_SERVICE_KEY],
  ["literal 'SEED_SUPABASE_SERVICE_KEY'", "SEED_SUPABASE_SERVICE_KEY"],
  ["admin seed RPC name (server/admin only)", "import_kaist_seed"],
  ["activity ingest RPC name (client must use /api/activity)", "record_listen_event"],
].filter(([, v]) => v && v.length >= 6);

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else if (/\.(js|css|html|json|map|txt)$/.test(name)) yield p;
  }
}

let files = 0;
const hits = [];
for (const f of walk(root)) {
  files++;
  const text = readFileSync(f, "utf8");
  for (const [label, v] of needles) if (text.includes(v)) hits.push(`${label} in ${path.relative(".", f)}`);
}
if (hits.length) {
  console.error(`✗ Found server-only values in client assets:\n  ${hits.join("\n  ")}`);
  process.exit(1);
}
console.log(`✓ Scanned ${files} client asset files for ${needles.length} patterns — none found.`);
