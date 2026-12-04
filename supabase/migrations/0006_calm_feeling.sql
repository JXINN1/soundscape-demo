-- Soundscape — Calm is a selectable feeling again (KAIST starter catalog v1.1: 55 picks).
--
-- ADDITIVE and re-runnable. Run AFTER 0005. No table or row is changed:
--   * the column checks from 0004 already allow 'calm' (it was kept as a legacy value), so existing 'calm' memories,
--     pickups and Drops simply count as Calm again instead of Unspecified;
--   * 'bittersweet' stays retired (stored, shown as Unspecified);
--   * the functions below get 'calm' added to their feeling lists, and the seed importer accepts the catalog's
--     current size (10 hubs, at least 50 Drops) instead of exactly 50.
-- Patched in place from their current definitions (same technique as 0004), so nothing else in them changes.

do $$
declare
  r record;
  v_def text;
  v_new text;
begin
  for r in
    select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('pick_up_drop', 'field_charts', 'import_kaist_seed')
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;
    if position($q$'excited', 'calm')$q$ in v_new) = 0 then
      v_new := replace(v_new, $q$'nostalgic', 'excited')$q$, $q$'nostalgic', 'excited', 'calm')$q$);
    end if;
    v_new := replace(v_new, $q$jsonb_array_length(p_payload -> 'drops') <> 50$q$, $q$jsonb_array_length(p_payload -> 'drops') < 50$q$);
    v_new := replace(v_new, 'seed_counts: expected 10 hubs and 50 Drops', 'seed_counts: expected 10 hubs and at least 50 Drops');
    if v_new <> v_def then
      execute v_new;
    end if;
  end loop;
end $$;

-- create or replace keeps grants; restate the admin-only importer for clarity (when 0005 is installed)
do $$ begin
  if to_regprocedure('public.import_kaist_seed(jsonb, boolean)') is not null then
    revoke all on function public.import_kaist_seed(jsonb, boolean) from public, anon, authenticated;
  end if;
end $$;
