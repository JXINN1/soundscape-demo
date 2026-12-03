-- Soundscape — KAIST Shared Field (one public field + one personal archive)
--
-- ADDITIVE, run AFTER 0001–0004. Never deletes or truncates rows. Re-runnable (IF NOT EXISTS / OR REPLACE / guards).
--   * existing Soundmarks, playlists, photos, Drops, pickups and ownership history are kept
--   * existing duplicate pickup memories are kept; the new per-item rule applies to NEW pickups only
--   * existing catalog place UUIDs are kept (the seed importer resolves them by catalog_key)
--
-- New concepts
--   shared_fields          versioned app-defined service area (GeoJSON Polygon [lng,lat]); 'kaist' is the only active one
--   places.field_key       the field a public place belongs to (validated server-side at write time)
--   drops.content_source   'community' (owned by a user) | 'curated' (editorial starter content: user_id NULL + seed_key)
--   drop_items.track_key   canonical recording identity (verified provider IDs merged through track_aliases)
--   pickup_facts           durable (recipient, source Drop, item position) registry — independent of the saved Soundmark,
--                          so deleting and re-saving an item never creates a second popularity event
--   listen_events          observed in-app Spotify embed play starts / external opens (deduplicated per actor/track/place/day)
--   contributor_handles    opaque public contributor ids (never auth UUIDs, emails or aliases)
-- Curated rows are created ONLY by public.import_kaist_seed (administrator); clients can never create or alter them.

------------------------------------------------------------------------------
-- 1. Shared fields
------------------------------------------------------------------------------

create table if not exists public.shared_fields (
  key text primary key check (key ~ '^[a-z0-9-]{2,32}$'),
  name text not null check (char_length(name) between 1 and 80),
  status text not null default 'active' check (status in ('active', 'inactive')),
  boundary_version text not null check (char_length(boundary_version) between 1 and 64),
  boundary_status text not null,
  boundary jsonb not null,            -- GeoJSON Polygon, one outer ring, [lng, lat]
  initial_view jsonb not null,        -- {"south","west","north","east"} viewport only — never used for authorization
  updated_at timestamptz not null default now()
);

insert into public.shared_fields (key, name, status, boundary_version, boundary_status, boundary, initial_view) values (
  'kaist', 'KAIST Shared Field', 'active', 'kaist-beta-2026-12-v1', 'provisional_app_service_area_pending_basemap_review',
  '{"type":"Polygon","coordinates":[[[127.3552,36.3664],[127.356,36.3654],[127.366,36.365],[127.3697,36.366],[127.3697,36.3752],[127.368,36.3768],[127.3568,36.3768],[127.3552,36.3752],[127.3552,36.3664]]]}'::jsonb,
  '{"south":36.3654,"west":127.3556,"north":36.3763,"east":127.3689}'::jsonb
) on conflict (key) do nothing;

alter table public.shared_fields enable row level security;
revoke all on public.shared_fields from anon, authenticated;
grant select (key, name, status, boundary_version, boundary_status, boundary, initial_view) on public.shared_fields to anon, authenticated;
drop policy if exists shared_fields_public_read on public.shared_fields;
create policy shared_fields_public_read on public.shared_fields for select to anon, authenticated using (true);

-- Point in ring — same rule as src/lib/fields/geometry.ts: edges and vertices are inside; even-odd ray along +lng.
create or replace function public._point_in_ring(p_lat double precision, p_lng double precision, p_ring jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  n integer := jsonb_array_length(p_ring);
  i integer; j integer;
  ax double precision; ay double precision; bx double precision; by_ double precision;
  v_cross double precision; v_len double precision; v_x double precision;
  v_inside boolean := false;
  eps constant double precision := 1e-9;
begin
  if p_lat is null or p_lng is null or n < 4 then return false; end if;
  j := n - 1;
  for i in 0 .. n - 1 loop
    ax := (p_ring -> j ->> 0)::double precision; ay := (p_ring -> j ->> 1)::double precision;
    bx := (p_ring -> i ->> 0)::double precision; by_ := (p_ring -> i ->> 1)::double precision;
    v_cross := (bx - ax) * (p_lat - ay) - (by_ - ay) * (p_lng - ax);
    v_len := sqrt((bx - ax) ^ 2 + (by_ - ay) ^ 2);
    if abs(v_cross) <= eps * greatest(v_len, 1e-12)
       and p_lng >= least(ax, bx) - eps and p_lng <= greatest(ax, bx) + eps
       and p_lat >= least(ay, by_) - eps and p_lat <= greatest(ay, by_) + eps then
      return true;
    end if;
    if (ay > p_lat) <> (by_ > p_lat) then
      v_x := ax + (p_lat - ay) * (bx - ax) / (by_ - ay);
      if p_lng < v_x then v_inside := not v_inside; end if;
    end if;
    j := i;
  end loop;
  return v_inside;
end $$;

create or replace function public._in_field(p_field_key text, p_lat double precision, p_lng double precision)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public._point_in_ring(p_lat, p_lng, f.boundary -> 'coordinates' -> 0)
                   from public.shared_fields f where f.key = p_field_key), false)
$$;

create or replace function public._field_active(p_field_key text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.shared_fields where key = p_field_key and status = 'active')
$$;

-- The active field containing a point (server-owned; clients never supply a field id).
create or replace function public._field_for_point(p_lat double precision, p_lng double precision)
returns text language sql stable security definer set search_path = '' as $$
  select f.key from public.shared_fields f
  where f.status = 'active' and public._point_in_ring(p_lat, p_lng, f.boundary -> 'coordinates' -> 0)
  order by f.key limit 1
$$;

-- Public (~100 m) display point — same rule as publicPointFor() in geometry.ts.
create or replace function public._public_point(p_field_key text, p_lat double precision, p_lng double precision)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_rlat double precision := round(p_lat::numeric, 3)::double precision;
  v_rlng double precision := round(p_lng::numeric, 3)::double precision;
  v_best record;
begin
  if not public._in_field(p_field_key, p_lat, p_lng) then
    return jsonb_build_object('ok', false, 'reason', 'outside_field');
  end if;
  if public._in_field(p_field_key, v_rlat, v_rlng) then
    return jsonb_build_object('ok', true, 'lat', v_rlat, 'lng', v_rlng, 'adjusted', false);
  end if;
  select c.lat, c.lng into v_best
  from (
    select round((v_rlat + dy * 0.001)::numeric, 3)::double precision as lat,
           round((v_rlng + dx * 0.001)::numeric, 3)::double precision as lng, dy, dx
    from generate_series(-1, 1) as dy, generate_series(-1, 1) as dx
  ) c
  where public._in_field(p_field_key, c.lat, c.lng)
  order by round(public._haversine_m(p_lat, p_lng, c.lat, c.lng)::numeric, 6), c.dy, c.dx
  limit 1;
  if not found then return jsonb_build_object('ok', false, 'reason', 'too_close_to_edge'); end if;
  return jsonb_build_object('ok', true, 'lat', v_best.lat, 'lng', v_best.lng, 'adjusted', true);
end $$;

------------------------------------------------------------------------------
-- 2. Places, Drops, items: field + provenance columns
------------------------------------------------------------------------------

alter table public.places add column if not exists field_key text references public.shared_fields (key);
create index if not exists places_field_idx on public.places (field_key);
-- Existing places inside the service area join the field (computed on their stored public coordinates).
update public.places set field_key = public._field_for_point(lat, lng) where field_key is null;

alter table public.drops alter column user_id drop not null;
alter table public.drops add column if not exists content_source text not null default 'community';
alter table public.drops add column if not exists seed_key text;
alter table public.drops add column if not exists seed_version text;
alter table public.drops add column if not exists editorial_order smallint;
alter table public.drops add column if not exists search_tags text[] not null default '{}';
do $$ begin
  alter table public.drops add constraint drops_content_source_check check (content_source in ('community', 'curated'));
exception when duplicate_object then null; end $$;
-- Ownership by provenance: community rows always have an owner; curated rows have NO owner and a unique seed key.
do $$ begin
  alter table public.drops add constraint drops_owner_by_source check (
    (content_source = 'community' and user_id is not null and seed_key is null)
    or (content_source = 'curated' and user_id is null and seed_key is not null and seed_key ~ '^[a-z0-9-]{3,64}$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.drops add constraint drops_search_tags_len check (cardinality(search_tags) <= 8);
exception when duplicate_object then null; end $$;
create unique index if not exists drops_seed_key_idx on public.drops (seed_key) where seed_key is not null;

alter table public.drop_items add column if not exists track_key text;

------------------------------------------------------------------------------
-- 3. Canonical recording identity
------------------------------------------------------------------------------

create table if not exists public.track_aliases (
  alias text primary key check (char_length(alias) <= 420),
  canonical text not null,
  created_at timestamptz not null default now()
);
alter table public.track_aliases enable row level security;
revoke all on public.track_aliases from anon, authenticated;

-- Same normalisation as metaKey() in src/lib/discovery/trackIdentity.ts.
create or replace function public._track_meta(p_title text, p_artist text) returns text
language sql immutable set search_path = '' as $$
  select 'meta:' || btrim(regexp_replace(normalize(lower(coalesce(p_title, '')), NFKC), '[\s''’"().,!?-]+', ' ', 'g'))
      || '|' || btrim(regexp_replace(normalize(lower(coalesce(p_artist, '')), NFKC), '[\s''’"().,!?-]+', ' ', 'g'))
$$;

-- Resolve (and register) the canonical key: provider IDs in preference order Spotify → ISRC → Apple Music; an ID seen
-- before maps to its existing canonical key, so a Spotify-only seed and an AudD result with the same Spotify ID plus
-- an ISRC share one identity. Title/artist is only a fallback for items with no provider ID at all.
create or replace function public._resolve_track_key(p_spotify text, p_isrc text, p_apple text, p_title text, p_artist text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_ids text[] := array_remove(array[
    case when nullif(btrim(p_spotify), '') is not null then 'sp:' || btrim(p_spotify) end,
    case when nullif(btrim(p_isrc), '') is not null then 'isrc:' || upper(btrim(p_isrc)) end,
    case when nullif(btrim(p_apple), '') is not null then 'am:' || btrim(p_apple) end], null);
  v_meta text := public._track_meta(p_title, p_artist);
  v_key text;
begin
  if cardinality(v_ids) > 0 then
    select a.canonical into v_key from public.track_aliases a
      where a.alias = any (v_ids) order by array_position(v_ids, a.alias) limit 1;
    v_key := coalesce(v_key, v_ids[1]);
    insert into public.track_aliases (alias, canonical) select x, v_key from unnest(v_ids) as t(x) on conflict do nothing;
    insert into public.track_aliases (alias, canonical) values (v_meta, v_key) on conflict do nothing;
  else
    select a.canonical into v_key from public.track_aliases a where a.alias = v_meta;
    v_key := coalesce(v_key, v_meta);
  end if;
  return v_key;
end $$;

-- Backfill existing items in publication order (deterministic).
do $$
declare r record;
begin
  for r in select i.drop_id, i.position, i.spotify_id, i.isrc, i.apple_music_id, i.title, i.artist
           from public.drop_items i join public.drops d on d.id = i.drop_id
           where i.track_key is null order by d.created_at, d.id, i.position loop
    update public.drop_items set track_key = public._resolve_track_key(r.spotify_id, r.isrc, r.apple_music_id, r.title, r.artist)
     where drop_id = r.drop_id and position = r.position;
  end loop;
end $$;

------------------------------------------------------------------------------
-- 4. Contributor handles (opaque public identity for community authors)
------------------------------------------------------------------------------

create table if not exists public.contributor_handles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  public_id text not null unique default ('c' || substr(md5(gen_random_uuid()::text), 1, 10)),
  created_at timestamptz not null default now()
);
alter table public.contributor_handles enable row level security;
revoke all on public.contributor_handles from anon, authenticated;
insert into public.contributor_handles (user_id) select distinct user_id from public.drops where user_id is not null
on conflict do nothing;

------------------------------------------------------------------------------
-- 5. Pickup provenance on Soundmarks + durable pickup facts
------------------------------------------------------------------------------

alter table public.soundmarks add column if not exists source_position smallint;
alter table public.soundmarks add column if not exists source_content_source text;
alter table public.soundmarks add column if not exists source_field_key text;
do $$ begin
  alter table public.soundmarks add constraint soundmarks_source_v5 check (
    (source_position is null or source_position between -1 and 4)
    and (source_content_source is null or source_content_source in ('community', 'curated'))
    and (source_field_key is null or char_length(source_field_key) <= 32));
exception when duplicate_object then null; end $$;

update public.soundmarks s set source_position = pi.position, source_content_source = 'community'
  from public.pickup_items pi
 where pi.soundmark_id = s.id and s.source_position is null and s.capture_source = 'pickup';

-- Clients still cannot write pickup provenance directly (pickups are created only by pick_up_drop).
drop policy if exists soundmarks_insert_own on public.soundmarks;
create policy soundmarks_insert_own on public.soundmarks for insert to authenticated with check (
  user_id = (select auth.uid())
  and capture_source <> 'pickup' and pickup_id is null and source_drop_id is null
  and source_position is null and source_content_source is null and source_field_key is null
  and (source_ref is null or collection = 'sample')
  and (photo_path is null or split_part(photo_path, '/', 1) = (select auth.uid())::text)
);

create table if not exists public.pickup_facts (
  user_id uuid not null references auth.users (id) on delete cascade,
  drop_id uuid not null references public.drops (id) on delete cascade,
  position smallint not null check (position between -1 and 4),
  track_key text,
  place_id uuid references public.places (id),
  field_key text,
  drop_owner uuid,                         -- the source Drop's owner at pickup time (NULL = curated); private
  content_source text not null check (content_source in ('community', 'curated')),
  first_pickup_id uuid references public.pickups (id) on delete set null,
  soundmark_id uuid references public.soundmarks (id) on delete set null,   -- currently saved item (NULL after removal)
  first_at timestamptz not null default now(),
  primary key (user_id, drop_id, position)
);
create index if not exists pickup_facts_field_idx on public.pickup_facts (field_key, first_at desc);
create index if not exists pickup_facts_drop_idx on public.pickup_facts (drop_id);
alter table public.pickup_facts enable row level security;
revoke all on public.pickup_facts from anon, authenticated;

-- Backfill from existing pickups: the earliest pickup of each (recipient, Drop, position) becomes the fact.
insert into public.pickup_facts (user_id, drop_id, position, track_key, place_id, field_key, drop_owner, content_source,
                                 first_pickup_id, soundmark_id, first_at)
select distinct on (p.user_id, p.drop_id, pi.position)
       p.user_id, p.drop_id, pi.position, i.track_key, d.place_id, pl.field_key, d.user_id, d.content_source,
       p.id, pi.soundmark_id, p.created_at
  from public.pickups p
  join public.pickup_items pi on pi.pickup_id = p.id
  join public.drops d on d.id = p.drop_id
  join public.places pl on pl.id = d.place_id
  left join public.drop_items i on i.drop_id = d.id and i.position = pi.position
 where p.drop_id is not null
 order by p.user_id, p.drop_id, pi.position, p.created_at, p.id
on conflict do nothing;

------------------------------------------------------------------------------
-- 6. Observed listening activity (server-ingested only)
------------------------------------------------------------------------------

create table if not exists public.listen_events (
  id bigint generated always as identity primary key,
  actor text not null check (actor ~ '^v1:[0-9a-f]{32}$'),
  kind text not null check (kind in ('play_start', 'external_open')),
  drop_id uuid not null references public.drops (id) on delete cascade,
  position smallint not null check (position between 0 and 4),
  track_key text not null,
  place_id uuid not null references public.places (id),
  field_key text not null,
  day_key date not null,
  created_at timestamptz not null default now(),
  unique (actor, kind, track_key, place_id, day_key)
);
create index if not exists listen_events_field_idx on public.listen_events (field_key, kind, created_at desc);
alter table public.listen_events enable row level security;
revoke all on public.listen_events from anon, authenticated;

-- One row: SHA-256 of the server's ACTIVITY_SECRET. Not readable by clients.
create table if not exists public.activity_ingest (
  id boolean primary key default true check (id),
  secret_sha256 text check (secret_sha256 is null or secret_sha256 ~ '^[0-9a-f]{64}$'),
  actor_daily_cap integer not null default 400
);
insert into public.activity_ingest (id) values (true) on conflict do nothing;
alter table public.activity_ingest enable row level security;
revoke all on public.activity_ingest from anon, authenticated;

------------------------------------------------------------------------------
-- 7. Public visibility and JSON
------------------------------------------------------------------------------

-- A Drop is publicly visible when it is published, not hidden by reports, and its place is in an ACTIVE field.
create or replace function public._drop_public_ok(p_drop_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.drops d join public.places p on p.id = d.place_id
    join public.shared_fields f on f.key = p.field_key and f.status = 'active'
    where d.id = p_drop_id and d.status = 'published'
      and d.report_count < coalesce((select report_hide_threshold from public.prototype_config where id), 3))
$$;

create or replace function public._drop_json(p_drop_id uuid, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id, 'kind', d.kind, 'title', d.title, 'context', d.context, 'message', d.message,
    'emotion', d.emotion, 'alias', d.alias, 'photoPath', d.photo_path, 'status', d.status,
    'createdAt', d.created_at, 'withdrawnAt', d.withdrawn_at,
    'isOwn', coalesce(p_viewer is not null and d.user_id = p_viewer, false),
    'contentSource', d.content_source,
    'seedKey', d.seed_key,
    'editorialOrder', d.editorial_order,
    'tags', to_jsonb(d.search_tags),
    'contributorId', case when d.content_source = 'community'
                          then (select h.public_id from public.contributor_handles h where h.user_id = d.user_id) end,
    'fieldKey', p.field_key,
    'inField', (p.field_key is not null and public._field_active(p.field_key)),
    'place', jsonb_build_object('id', p.id, 'catalogKey', p.catalog_key, 'name', p.name, 'lat', p.lat, 'lng', p.lng,
                                'kind', p.kind, 'approximate', p.approximate, 'fieldKey', p.field_key),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'position', i.position, 'title', i.title, 'artist', i.artist, 'album', i.album, 'artworkUrl', i.artwork_url,
        'songLink', i.song_link, 'spotifyUrl', i.spotify_url, 'appleMusicUrl', i.apple_music_url,
        'spotifyId', i.spotify_id, 'appleMusicId', i.apple_music_id, 'isrc', i.isrc, 'trackKey', i.track_key) order by i.position)
      from public.drop_items i where i.drop_id = d.id), '[]'::jsonb))
  from public.drops d join public.places p on p.id = d.place_id
  where d.id = p_drop_id
$$;

-- Public detail: only field-visible Drops. The owner branch (own Drops, including withdrawn or outside-field legacy
-- Drops) is kept so owners can review/withdraw; it never returns another person's non-public Drop.
create or replace function public.get_drop(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._drop_json(d.id, auth.uid())
  from public.drops d
  where d.id = p_id
    and (public._drop_public_ok(d.id) or (d.user_id is not null and d.user_id = auth.uid()))
$$;

-- The whole field (default inventory: every visible Drop, all time, curated + community).
create or replace function public.field_drops(p_field_key text default 'kaist', p_emotion text default null,
                                              p_kind text default null, p_limit integer default 500)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_viewer uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
begin
  if not public._field_active(p_field_key) then raise exception 'unknown_field' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(public._drop_json(x.id, v_viewer) order by x.ord)
    from (
      select d.id, row_number() over (order by p.id, (d.content_source = 'curated') desc, d.editorial_order nulls last, d.created_at desc, d.id) as ord
      from public.drops d join public.places p on p.id = d.place_id
      where p.field_key = p_field_key and public._drop_public_ok(d.id)
        and (p_emotion is null or d.emotion = p_emotion)
        and (p_kind is null or d.kind = p_kind)
      order by ord limit v_limit
    ) x), '[]'::jsonb);
end $$;

-- Legacy radius query: unchanged signature and output, now limited to field-visible Drops as well.
create or replace function public.nearby_drops(
  p_lat double precision, p_lng double precision, p_radius_m integer,
  p_since timestamptz default null, p_emotion text default null, p_kind text default null, p_limit integer default 120
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_radius integer := least(greatest(coalesce(p_radius_m, 1000), 50), 5000);
  v_limit integer := least(greatest(coalesce(p_limit, 120), 1), 200);
  v_dlat double precision;
  v_dlng double precision;
  v_viewer uuid := auth.uid();
begin
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'invalid_origin' using errcode = '22023';
  end if;
  v_dlat := v_radius / 111320.0;
  v_dlng := v_radius / (111320.0 * greatest(cos(radians(p_lat)), 0.01));
  return coalesce((
    select jsonb_agg(public._drop_json(x.id, v_viewer) || jsonb_build_object('distanceM', round(x.dist)) order by x.dist, x.created_at desc)
    from (
      select d.id, d.created_at, public._haversine_m(p_lat, p_lng, p.lat, p.lng) as dist
      from public.drops d join public.places p on p.id = d.place_id
      where public._drop_public_ok(d.id)
        and p.lat between p_lat - v_dlat and p_lat + v_dlat
        and p.lng between p_lng - v_dlng and p_lng + v_dlng
        and (p_since is null or d.created_at >= p_since)
        and (p_emotion is null or d.emotion = p_emotion)
        and (p_kind is null or d.kind = p_kind)
        and public._haversine_m(p_lat, p_lng, p.lat, p.lng) <= v_radius
      order by dist, d.created_at desc
      limit v_limit
    ) x), '[]'::jsonb);
end $$;

do $pg$
declare v_schema text;
begin
  select n.nspname into v_schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'postgis';
  if v_schema is not null and exists (select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'places' and column_name = 'geog') then
    execute format($f$
      create or replace function public.nearby_drops(
        p_lat double precision, p_lng double precision, p_radius_m integer,
        p_since timestamptz default null, p_emotion text default null, p_kind text default null, p_limit integer default 120
      ) returns jsonb
      language plpgsql stable security definer set search_path = '' as $b$
      declare
        v_radius integer := least(greatest(coalesce(p_radius_m, 1000), 50), 5000);
        v_limit integer := least(greatest(coalesce(p_limit, 120), 1), 200);
        v_viewer uuid := auth.uid();
        v_origin %1$I.geography;
      begin
        if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
          raise exception 'invalid_origin' using errcode = '22023';
        end if;
        v_origin := %1$I.st_setsrid(%1$I.st_makepoint(p_lng, p_lat), 4326)::%1$I.geography;
        return coalesce((
          select jsonb_agg(public._drop_json(x.id, v_viewer) || jsonb_build_object('distanceM', round(x.dist)) order by x.dist, x.created_at desc)
          from (
            select d.id, d.created_at, %1$I.st_distance(p.geog, v_origin) as dist
            from public.drops d join public.places p on p.id = d.place_id
            where public._drop_public_ok(d.id)
              and %1$I.st_dwithin(p.geog, v_origin, v_radius)
              and (p_since is null or d.created_at >= p_since)
              and (p_emotion is null or d.emotion = p_emotion)
              and (p_kind is null or d.kind = p_kind)
            order by dist, d.created_at desc
            limit v_limit
          ) x), '[]'::jsonb);
      end $b$;
    $f$, v_schema);
  end if;
end $pg$;

create or replace function public.my_drops() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public._drop_json(d.id, d.user_id) order by d.created_at desc), '[]'::jsonb)
  from public.drops d where d.user_id = public._require_uid()
$$;

------------------------------------------------------------------------------
-- 8. Publish: global private capture stays in the client; PUBLIC sharing only inside an active field
------------------------------------------------------------------------------

create or replace function public.publish_drop(
  p_request_id text, p_kind text, p_title text, p_context text, p_message text, p_emotion text, p_alias text,
  p_catalog_key text, p_place_name text, p_place_lat double precision, p_place_lng double precision,
  p_items jsonb, p_source_soundmark_id uuid default null, p_photo_path text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_existing uuid;
  v_place uuid;
  v_drop uuid;
  v_count integer;
  v_cap integer := coalesce((select drops_user_daily_cap from public.prototype_config where id), 20);
  v_item jsonb;
  v_pos integer := 0;
  v_field text;
  v_pt jsonb;
  v_lat double precision;
  v_lng double precision;
begin
  select id into v_existing from public.drops where user_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('status', 'existing', 'drop', public._drop_json(v_existing, v_uid));
  end if;
  if p_request_id is null or char_length(p_request_id) not between 8 and 100 then raise exception 'invalid_request_id' using errcode = '22023'; end if;
  if p_kind not in ('moment', 'playlist') then raise exception 'invalid_kind' using errcode = '22023'; end if;
  -- (feeling values are constrained by drops_emotion_check from 0004, unchanged)
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then raise exception 'invalid_items' using errcode = '22023'; end if;
  v_count := jsonb_array_length(coalesce(p_items, '[]'::jsonb));
  if p_kind = 'moment' and v_count > 1 then raise exception 'moment_has_one_song' using errcode = '22023'; end if;
  if p_kind = 'playlist' and v_count not between 3 and 5 then raise exception 'playlist_needs_3_to_5_songs' using errcode = '22023'; end if;

  select count(*) into v_count from public.drops where user_id = v_uid and created_at > now() - interval '1 day';
  if v_count >= v_cap then raise exception 'drop_rate_limited' using errcode = 'P0001'; end if;

  if p_source_soundmark_id is not null and not exists (
    select 1 from public.soundmarks where id = p_source_soundmark_id and user_id = v_uid and collection = 'personal') then
    raise exception 'invalid_source_soundmark' using errcode = '22023';
  end if;
  if p_photo_path is not null and split_part(p_photo_path, '/', 1) <> v_uid::text then
    raise exception 'invalid_photo_path' using errcode = '22023';
  end if;

  if p_catalog_key is not null then
    -- Catalog venues use SERVER-OWNED coordinates; the venue must belong to an active field.
    select id, field_key into v_place, v_field from public.places where catalog_key = p_catalog_key and kind = 'catalog';
    if v_place is null then raise exception 'unknown_catalog_place' using errcode = '22023'; end if;
    if v_field is null or not public._field_active(v_field) then raise exception 'outside_shared_field' using errcode = '22023'; end if;
  else
    if p_place_name is null or char_length(btrim(p_place_name)) not between 1 and 80 then raise exception 'place_name_required' using errcode = '22023'; end if;
    if p_place_lat is null or p_place_lng is null or p_place_lat not between -90 and 90 or p_place_lng not between -180 and 180 then
      raise exception 'place_coordinates_required' using errcode = '22023';
    end if;
    -- The INTENDED point decides membership; rounding can never turn an outside point into an allowed one.
    v_field := public._field_for_point(p_place_lat, p_place_lng);
    if v_field is null then raise exception 'outside_shared_field' using errcode = '22023'; end if;
    v_pt := public._public_point(v_field, p_place_lat, p_place_lng);
    if not (v_pt ->> 'ok')::boolean then raise exception 'too_close_to_field_edge' using errcode = '22023'; end if;
    v_lat := (v_pt ->> 'lat')::double precision;
    v_lng := (v_pt ->> 'lng')::double precision;
    select id into v_place from public.places
      where kind = 'user' and lower(name) = lower(btrim(p_place_name))
        and round(lat::numeric, 3) = round(v_lat::numeric, 3) and round(lng::numeric, 3) = round(v_lng::numeric, 3);
    if v_place is null then
      insert into public.places (name, lat, lng, kind, approximate, created_by, field_key)
      values (btrim(p_place_name), v_lat, v_lng, 'user', true, v_uid, v_field)
      on conflict do nothing returning id into v_place;
      if v_place is null then
        select id into v_place from public.places
          where kind = 'user' and lower(name) = lower(btrim(p_place_name))
            and round(lat::numeric, 3) = round(v_lat::numeric, 3) and round(lng::numeric, 3) = round(v_lng::numeric, 3);
      end if;
    end if;
    update public.places set field_key = v_field where id = v_place and field_key is null;
  end if;

  insert into public.contributor_handles (user_id) values (v_uid) on conflict do nothing;

  insert into public.drops (user_id, request_id, place_id, kind, title, context, message, emotion, alias, photo_path, source_soundmark_id)
  values (v_uid, p_request_id, v_place, p_kind, left(btrim(p_title), 80), p_context, nullif(left(btrim(coalesce(p_message, '')), 200), ''),
          p_emotion, nullif(left(btrim(coalesce(p_alias, '')), 32), ''), p_photo_path, p_source_soundmark_id)
  returning id into v_drop;   -- content_source defaults to 'community': a client can never create curated content

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if coalesce(btrim(v_item->>'title'), '') = '' or coalesce(btrim(v_item->>'artist'), '') = '' then
      raise exception 'item_needs_title_and_artist' using errcode = '22023';
    end if;
    insert into public.drop_items (drop_id, position, title, artist, album, artwork_url, song_link, spotify_url, apple_music_url, spotify_id, apple_music_id, isrc, track_key)
    values (v_drop, v_pos, left(btrim(v_item->>'title'), 200), left(btrim(v_item->>'artist'), 200), left(v_item->>'album', 200),
            public._valid_https(v_item->>'artworkUrl', 'https://'), public._valid_https(v_item->>'songLink', 'https://'),
            public._valid_https(v_item->>'spotifyUrl', 'https://open.spotify.com/'), public._valid_https(v_item->>'appleMusicUrl', 'https://music.apple.com/'),
            left(v_item->>'spotifyId', 64), left(v_item->>'appleMusicId', 64), left(v_item->>'isrc', 20),
            public._resolve_track_key(left(v_item->>'spotifyId', 64), left(v_item->>'isrc', 20), left(v_item->>'appleMusicId', 64),
                                      left(btrim(v_item->>'title'), 200), left(btrim(v_item->>'artist'), 200)));
    v_pos := v_pos + 1;
  end loop;

  return jsonb_build_object('status', 'created', 'drop', public._drop_json(v_drop, v_uid));
end $$;

------------------------------------------------------------------------------
-- 9. Pickup: per-item identity (recipient, source Drop, position) + request idempotency
------------------------------------------------------------------------------

create or replace function public.pick_up_drop(
  p_request_id text, p_drop_id uuid, p_positions integer[], p_emotion text default null, p_reflection text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_prior uuid;
  v_drop public.drops;
  v_place public.places;
  v_pickup uuid;
  v_item public.drop_items;
  v_fact public.pickup_facts;
  v_sm uuid;
  v_n_items integer;
  v_positions integer[];
  v_wanted integer[];
  v_pos integer;
  v_to_create integer[] := '{}';
  v_created integer[] := '{}';
  v_restored integer[] := '{}';
  v_existing integer[] := '{}';
  v_count integer;
  v_cap integer := coalesce((select pickups_user_daily_cap from public.prototype_config where id), 100);
  v_note text := nullif(left(btrim(coalesce(p_reflection, '')), 200), '');
  v_ids jsonb;
begin
  if p_request_id is null or char_length(p_request_id) not between 8 and 100 then raise exception 'invalid_request_id' using errcode = '22023'; end if;
  if p_emotion is not null and p_emotion not in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited') then
    raise exception 'invalid_emotion' using errcode = '22023';
  end if;

  -- Same user + same Drop are serialised: concurrent taps / tabs cannot both create an item.
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || '/' || coalesce(p_drop_id::text, ''), 5005));

  -- Retried request → the same result, nothing duplicated.
  select id into v_prior from public.pickups where user_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('status', 'existing', 'pickupId', v_prior,
      'soundmarkIds', coalesce((select jsonb_agg(soundmark_id order by position) from public.pickup_items where pickup_id = v_prior), '[]'::jsonb),
      'created', '[]'::jsonb, 'restored', '[]'::jsonb,
      'existing', coalesce((select jsonb_agg(position order by position) from public.pickup_items where pickup_id = v_prior), '[]'::jsonb));
  end if;

  select * into v_drop from public.drops where id = p_drop_id for share;
  if not found or not public._drop_public_ok(v_drop.id) then
    raise exception 'drop_unavailable' using errcode = 'P0002';
  end if;
  select * into v_place from public.places where id = v_drop.place_id;

  select count(*) into v_n_items from public.drop_items where drop_id = v_drop.id;
  select coalesce(array_agg(distinct x order by x), '{}') into v_positions from unnest(coalesce(p_positions, '{}')) as t(x);
  if v_n_items = 0 then
    if cardinality(v_positions) > 0 then raise exception 'invalid_positions' using errcode = '22023'; end if;
    v_wanted := array[-1];
  else
    if cardinality(v_positions) = 0 then raise exception 'choose_at_least_one_song' using errcode = '22023'; end if;
    if exists (select 1 from unnest(v_positions) as t(x)
               where not exists (select 1 from public.drop_items i where i.drop_id = v_drop.id and i.position = t.x)) then
      raise exception 'invalid_positions' using errcode = '22023';
    end if;
    v_wanted := v_positions;
  end if;

  -- Already saved items are reported, not duplicated. A removed item is restored without a new popularity fact.
  foreach v_pos in array v_wanted loop
    select * into v_fact from public.pickup_facts where user_id = v_uid and drop_id = v_drop.id and position = v_pos;
    if found and v_fact.soundmark_id is not null then
      v_existing := array_append(v_existing, v_pos);
    else
      v_to_create := array_append(v_to_create, v_pos);
    end if;
  end loop;

  if cardinality(v_to_create) > 0 then
    select count(*) into v_count from public.pickups where user_id = v_uid and created_at > now() - interval '1 day';
    if v_count >= v_cap then raise exception 'pickup_rate_limited' using errcode = 'P0001'; end if;

    insert into public.pickups (user_id, drop_id, request_id, emotion, reflection)
    values (v_uid, v_drop.id, p_request_id, p_emotion, v_note)
    returning id into v_pickup;

    foreach v_pos in array v_to_create loop
      v_item := null;
      if v_pos >= 0 then
        select * into v_item from public.drop_items where drop_id = v_drop.id and position = v_pos;
      end if;
      -- No location: a remotely collected song is not a song the recipient heard at that place.
      insert into public.soundmarks (user_id, client_request_id, collection, capture_source, app_mode, title, artist, album,
        artwork_url, song_link, spotify_url, apple_music_url, spotify_id, apple_music_id, isrc, identification_status,
        captured_at, timezone, emotion, note, memory_title, pickup_id, source_drop_id, source_drop_title, source_place_name,
        source_place_lat, source_place_lng, source_alias, source_context, source_dropped_at,
        source_position, source_content_source, source_field_key)
      values (v_uid, 'pickup-' || v_pickup::text || '-' || v_pos, 'personal', 'pickup', 'live',
        v_item.title, v_item.artist, v_item.album, v_item.artwork_url, v_item.song_link, v_item.spotify_url,
        v_item.apple_music_url, v_item.spotify_id, v_item.apple_music_id, v_item.isrc,
        case when v_pos >= 0 then 'identified' else 'unidentified' end,
        now(), 'Asia/Seoul', p_emotion, v_note, case when v_pos < 0 then v_drop.title end, v_pickup, v_drop.id,
        v_drop.title, v_place.name, v_place.lat, v_place.lng, v_drop.alias, v_drop.context, v_drop.created_at,
        v_pos, v_drop.content_source, v_place.field_key)
      returning id into v_sm;
      insert into public.pickup_items (pickup_id, position, soundmark_id) values (v_pickup, v_pos, v_sm);

      select * into v_fact from public.pickup_facts where user_id = v_uid and drop_id = v_drop.id and position = v_pos;
      if found then
        update public.pickup_facts set soundmark_id = v_sm
         where user_id = v_uid and drop_id = v_drop.id and position = v_pos;
        v_restored := array_append(v_restored, v_pos);
      else
        insert into public.pickup_facts (user_id, drop_id, position, track_key, place_id, field_key, drop_owner,
                                         content_source, first_pickup_id, soundmark_id)
        values (v_uid, v_drop.id, v_pos, v_item.track_key, v_place.id, v_place.field_key, v_drop.user_id,
                v_drop.content_source, v_pickup, v_sm);
        v_created := array_append(v_created, v_pos);
      end if;
    end loop;
  end if;

  select coalesce(jsonb_agg(f.soundmark_id order by f.position), '[]'::jsonb) into v_ids
    from public.pickup_facts f where f.user_id = v_uid and f.drop_id = v_drop.id and f.position = any (v_wanted);

  return jsonb_build_object(
    'status', case when cardinality(v_to_create) > 0 then 'created' else 'existing' end,
    'pickupId', v_pickup, 'soundmarkIds', v_ids,
    'created', to_jsonb(v_created), 'restored', to_jsonb(v_restored), 'existing', to_jsonb(v_existing));
end $$;

------------------------------------------------------------------------------
-- 10. Activity ingestion (server route only, gated by the shared secret)
------------------------------------------------------------------------------

create or replace function public.record_listen_event(p_ingest_secret text, p_actor text, p_kind text, p_drop_id uuid, p_position integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cfg public.activity_ingest;
  v_item public.drop_items;
  v_place public.places;
  v_day date := (now() at time zone 'Asia/Seoul')::date;
  v_n integer;
begin
  select * into v_cfg from public.activity_ingest where id;
  if v_cfg.secret_sha256 is null then raise exception 'activity_not_configured' using errcode = 'P0001'; end if;
  if p_ingest_secret is null or encode(sha256(convert_to(p_ingest_secret, 'UTF8')), 'hex') <> v_cfg.secret_sha256 then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  if p_kind not in ('play_start', 'external_open') then raise exception 'invalid_kind' using errcode = '22023'; end if;
  if p_actor is null or p_actor !~ '^v1:[0-9a-f]{32}$' then raise exception 'invalid_actor' using errcode = '22023'; end if;
  if not public._drop_public_ok(p_drop_id) then raise exception 'drop_unavailable' using errcode = 'P0002'; end if;
  select * into v_item from public.drop_items where drop_id = p_drop_id and position = p_position;
  if not found or v_item.track_key is null then raise exception 'invalid_positions' using errcode = '22023'; end if;
  select p.* into v_place from public.places p join public.drops d on d.place_id = p.id where d.id = p_drop_id;
  select count(*) into v_n from public.listen_events where actor = p_actor and day_key = v_day;
  if v_n >= v_cfg.actor_daily_cap then return jsonb_build_object('recorded', false, 'reason', 'daily_cap'); end if;
  insert into public.listen_events (actor, kind, drop_id, position, track_key, place_id, field_key, day_key)
  values (p_actor, p_kind, p_drop_id, p_position, v_item.track_key, v_place.id, v_place.field_key, v_day)
  on conflict (actor, kind, track_key, place_id, day_key) do nothing;
  return jsonb_build_object('recorded', found, 'reason', case when found then null else 'duplicate' end);
end $$;

-- Administrator: store the SHA-256 of the server's ACTIVITY_SECRET (run in the SQL Editor; never from the app).
create or replace function public.set_activity_ingest_secret(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_secret is null or char_length(p_secret) < 32 then raise exception 'secret_too_short' using errcode = '22023'; end if;
  update public.activity_ingest set secret_sha256 = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex') where id;
end $$;

------------------------------------------------------------------------------
-- 11. Charts — explicit, documented definitions (mirrored by src/lib/discovery/rankings.ts)
------------------------------------------------------------------------------

-- Representative visible item for a track in scope: curated editorial pick first, then the most recent.
create or replace function public._chart_item(p_field text, p_place uuid, p_track_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('dropId', d.id, 'position', i.position, 'title', i.title, 'artist', i.artist,
           'artworkUrl', i.artwork_url, 'spotifyId', i.spotify_id, 'spotifyUrl', i.spotify_url, 'emotion', d.emotion,
           'contentSource', d.content_source, 'placeId', p.id, 'placeKey', p.catalog_key, 'placeName', p.name)
  from public.drop_items i join public.drops d on d.id = i.drop_id join public.places p on p.id = d.place_id
  where i.track_key = p_track_key and p.field_key = p_field and (p_place is null or p.id = p_place)
    and public._drop_public_ok(d.id)
  order by (d.content_source = 'curated') desc, d.editorial_order nulls last, d.created_at desc, d.id, i.position
  limit 1
$$;

create or replace function public.field_charts(p_field_key text default 'kaist', p_place text default null,
                                               p_window text default '30d', p_now timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_now timestamptz := coalesce(p_now, now());
  v_hide integer := coalesce((select report_hide_threshold from public.prototype_config where id), 3);
  v_place uuid;
  v_since timestamptz;
  v_out jsonb;
  v_feel jsonb;
  v_community integer;
begin
  if not public._field_active(p_field_key) then raise exception 'unknown_field' using errcode = '22023'; end if;
  if p_place is not null then
    select id into v_place from public.places where field_key = p_field_key and (catalog_key = p_place or id::text = p_place);
    if v_place is null then raise exception 'unknown_place' using errcode = 'P0002'; end if;
  end if;
  v_since := case p_window when '7d' then v_now - interval '7 days' when '30d' then v_now - interval '30 days'
                           when 'all' then '-infinity'::timestamptz end;
  if v_since is null then raise exception 'invalid_window' using errcode = '22023'; end if;

  -- (5) Top shared feeling: one contribution per eligible community Drop (a playlist counts once); null is untagged.
  select count(*) into v_community
    from public.drops d join public.places p on p.id = d.place_id
   where d.content_source = 'community' and public._drop_public_ok(d.id) and p.field_key = p_field_key
     and (v_place is null or p.id = v_place) and d.created_at >= v_since and d.created_at <= v_now;
  with x as (
    select case when d.emotion in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited') then d.emotion end as e
      from public.drops d join public.places p on p.id = d.place_id
     where public._drop_public_ok(d.id) and p.field_key = p_field_key and (v_place is null or p.id = v_place)
       and ((v_community > 0 and d.content_source = 'community' and d.created_at >= v_since and d.created_at <= v_now)
            or (v_community = 0 and d.content_source = 'curated')))
  select jsonb_build_object(
           'basis', case when v_community > 0 then 'community' else 'curated' end,
           'drops', (select count(*) from x),
           'untagged', (select count(*) from x where e is null),
           'mix', coalesce((select jsonb_agg(jsonb_build_object('emotion', m.e, 'count', m.c) order by m.c desc, m.e)
                              from (select e, count(*) as c from x where e is not null group by e) m), '[]'::jsonb))
    into v_feel;

  with
  -- (2) Trending here: distinct other-user pickups per canonical track, last 7 days.
  trending as (
    select f.track_key as k, count(distinct f.user_id) as v, max(f.first_at) as latest
      from public.pickup_facts f
     where f.field_key = p_field_key and f.track_key is not null and (v_place is null or f.place_id = v_place)
       and f.first_at > v_now - interval '7 days' and f.first_at <= v_now
       and f.user_id is distinct from f.drop_owner
     group by f.track_key),
  -- (3) Most picked up: same metric, all time.
  picked as (
    select f.track_key as k, count(distinct f.user_id) as v, max(f.first_at) as latest
      from public.pickup_facts f
     where f.field_key = p_field_key and f.track_key is not null and (v_place is null or f.place_id = v_place)
       and f.first_at <= v_now and f.user_id is distinct from f.drop_owner
     group by f.track_key),
  -- (4) Most dropped: distinct (community creator, source place) per track in the window. Seeds excluded.
  dropped as (
    select i.track_key as k, count(distinct (d.user_id, d.place_id)) as v, max(d.created_at) as latest
      from public.drops d join public.drop_items i on i.drop_id = d.id join public.places p on p.id = d.place_id
     where d.content_source = 'community' and d.status = 'published' and d.report_count < v_hide
       and p.field_key = p_field_key and (v_place is null or p.id = v_place) and i.track_key is not null
       and d.created_at >= v_since and d.created_at <= v_now
     group by i.track_key),
  -- (6) In-app play starts observed from the official embed; field: one per actor/track/day; place: actor/track/place/day.
  played as (
    select e.track_key as k,
           case when v_place is null then count(distinct (e.actor, e.day_key)) else count(*) end as v, max(e.created_at) as latest
      from public.listen_events e
     where e.field_key = p_field_key and e.kind = 'play_start' and (v_place is null or e.place_id = v_place)
       and e.created_at >= v_since and e.created_at <= v_now
     group by e.track_key),
  opened as (
    select e.track_key as k,
           case when v_place is null then count(distinct (e.actor, e.day_key)) else count(*) end as v, max(e.created_at) as latest
      from public.listen_events e
     where e.field_key = p_field_key and e.kind = 'external_open' and (v_place is null or e.place_id = v_place)
       and e.created_at >= v_since and e.created_at <= v_now
     group by e.track_key),
  -- (7) Contributors (last 30 days, field-wide): distinct (other collector, Drop) pairs on the author's Drops created
  --     in the window ÷ Drops published in the window (withdrawn Drops stay in the denominator).
  authored as (
    select d.id, d.user_id from public.drops d join public.places p on p.id = d.place_id
     where d.content_source = 'community' and p.field_key = p_field_key
       and d.created_at > v_now - interval '30 days' and d.created_at <= v_now),
  impact as (
    select a.user_id, count(distinct a.id) as drops,
           count(distinct (f.user_id, f.drop_id)) filter (where f.user_id is not null) as pickups,
           count(distinct f.user_id) as collectors
      from authored a
      left join public.pickup_facts f on f.drop_id = a.id and f.user_id <> a.user_id
            and f.first_at > v_now - interval '30 days' and f.first_at <= v_now
     group by a.user_id)
  select jsonb_build_object(
    'field', p_field_key, 'place', p_place, 'window', p_window, 'generatedAt', v_now,
    'trending', coalesce((select jsonb_agg(r order by (r->>'value')::int desc, r->>'latestAt' desc, r->>'trackKey') from (
        select jsonb_build_object('trackKey', k, 'value', v, 'latestAt', latest, 'item', public._chart_item(p_field_key, v_place, k)) r
          from trending where v > 0) z where r->'item' <> 'null'::jsonb), '[]'::jsonb),
    'mostPickedUp', coalesce((select jsonb_agg(r order by (r->>'value')::int desc, r->>'latestAt' desc, r->>'trackKey') from (
        select jsonb_build_object('trackKey', k, 'value', v, 'latestAt', latest, 'item', public._chart_item(p_field_key, v_place, k)) r
          from picked where v > 0) z where r->'item' <> 'null'::jsonb), '[]'::jsonb),
    'mostDropped', coalesce((select jsonb_agg(r order by (r->>'value')::int desc, r->>'latestAt' desc, r->>'trackKey') from (
        select jsonb_build_object('trackKey', k, 'value', v, 'latestAt', latest, 'item', public._chart_item(p_field_key, v_place, k)) r
          from dropped where v > 0) z where r->'item' <> 'null'::jsonb), '[]'::jsonb),
    'mostPlayed', coalesce((select jsonb_agg(r order by (r->>'value')::int desc, r->>'latestAt' desc, r->>'trackKey') from (
        select jsonb_build_object('trackKey', k, 'value', v, 'latestAt', latest, 'item', public._chart_item(p_field_key, v_place, k)) r
          from played where v > 0) z where r->'item' <> 'null'::jsonb), '[]'::jsonb),
    'mostOpened', coalesce((select jsonb_agg(r order by (r->>'value')::int desc, r->>'latestAt' desc, r->>'trackKey') from (
        select jsonb_build_object('trackKey', k, 'value', v, 'latestAt', latest, 'item', public._chart_item(p_field_key, v_place, k)) r
          from opened where v > 0) z where r->'item' <> 'null'::jsonb), '[]'::jsonb),
    'topFeeling', v_feel,
    'contributors', jsonb_build_object(
      'ranked', coalesce((select jsonb_agg(c order by (c->>'ratio')::numeric desc, (c->>'pickups')::int desc, c->>'contributorId') from (
          select jsonb_build_object('contributorId', h.public_id,
                   'displayName', (select d2.alias from public.drops d2 where d2.user_id = i.user_id and d2.alias is not null
                                     and public._drop_public_ok(d2.id) order by d2.created_at desc limit 1),
                   'drops', i.drops, 'pickups', i.pickups, 'collectors', i.collectors,
                   'ratio', round(i.pickups::numeric / i.drops, 2)) c
            from impact i join public.contributor_handles h on h.user_id = i.user_id
           where i.drops >= 3 and i.collectors >= 3) z), '[]'::jsonb),
      'newcomers', (select count(*) from impact where not (drops >= 3 and collectors >= 3)))
  ) into v_out;
  return v_out;
end $$;

------------------------------------------------------------------------------
-- 12. Curated starter import (administrator only)
------------------------------------------------------------------------------

create or replace function public.import_kaist_seed(p_payload jsonb, p_dry_run boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_field public.shared_fields;
  h jsonb; d jsonb; it jsonb;
  v_place uuid;
  v_cur record;
  v_hub_ins integer := 0; v_hub_upd integer := 0; v_hub_same integer := 0;
  v_drop_ins integer := 0; v_drop_upd integer := 0; v_drop_same integer := 0;
  v_changed boolean;
  v_emotion text;
  v_tags text[];
begin
  select * into v_field from public.shared_fields where key = p_payload #>> '{field,key}';
  if not found then raise exception 'unknown_field' using errcode = '22023'; end if;
  if v_field.boundary_version <> p_payload #>> '{field,boundaryVersion}' then
    raise exception 'boundary_version_mismatch: database % vs payload %', v_field.boundary_version, p_payload #>> '{field,boundaryVersion}' using errcode = '22023';
  end if;
  if jsonb_array_length(p_payload -> 'hubs') <> 10 or jsonb_array_length(p_payload -> 'drops') <> 50 then
    raise exception 'seed_counts: expected 10 hubs and 50 Drops' using errcode = '22023';
  end if;

  for h in select * from jsonb_array_elements(p_payload -> 'hubs') loop
    if not public._in_field(v_field.key, (h->>'lat')::double precision, (h->>'lng')::double precision) then
      raise exception 'hub_outside_field: %', h->>'key' using errcode = '22023';
    end if;
    select id, name, lat, lng, approximate, field_key, kind into v_cur from public.places where catalog_key = h->>'key';
    if not found then
      v_hub_ins := v_hub_ins + 1;
      if not p_dry_run then
        insert into public.places (catalog_key, name, lat, lng, kind, approximate, field_key)
        values (h->>'key', h->>'name', (h->>'lat')::double precision, (h->>'lng')::double precision, 'catalog',
                coalesce((h->>'approximate')::boolean, true), v_field.key);
      end if;
    elsif v_cur.name is distinct from h->>'name' or v_cur.lat is distinct from (h->>'lat')::double precision
          or v_cur.lng is distinct from (h->>'lng')::double precision or v_cur.field_key is distinct from v_field.key
          or v_cur.approximate is distinct from coalesce((h->>'approximate')::boolean, true) then
      if v_cur.kind <> 'catalog' then raise exception 'catalog_key_conflict: %', h->>'key' using errcode = '22023'; end if;
      v_hub_upd := v_hub_upd + 1;
      -- Catalog presentation only: the place row keeps its UUID. Soundmark snapshots (source_place_*) are untouched.
      if not p_dry_run then
        update public.places set name = h->>'name', lat = (h->>'lat')::double precision, lng = (h->>'lng')::double precision,
               approximate = coalesce((h->>'approximate')::boolean, true), field_key = v_field.key
         where id = v_cur.id;
      end if;
    else
      v_hub_same := v_hub_same + 1;
    end if;
  end loop;

  for d in select * from jsonb_array_elements(p_payload -> 'drops') loop
    it := d -> 'item';
    v_emotion := nullif(d->>'emotion', '');
    if v_emotion is not null and v_emotion not in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited') then
      raise exception 'invalid_emotion: %', d->>'seedKey' using errcode = '22023';
    end if;
    if coalesce(it->>'spotifyId', '') !~ '^[0-9A-Za-z]{22}$' then raise exception 'invalid_spotify_id: %', d->>'seedKey' using errcode = '22023'; end if;
    select array_agg(x) into v_tags from jsonb_array_elements_text(coalesce(d->'tags', '[]'::jsonb)) as t(x);
    v_tags := coalesce(v_tags, '{}');
    select id into v_place from public.places where catalog_key = d->>'placeKey';
    if v_place is null and not p_dry_run then raise exception 'unknown_hub: %', d->>'placeKey' using errcode = '22023'; end if;

    select dr.id, dr.title, dr.message, dr.emotion, dr.alias, dr.search_tags, dr.place_id, dr.editorial_order, dr.seed_version,
           i.title as it_title, i.artist as it_artist, i.spotify_id as it_sp, i.spotify_url as it_url, i.artwork_url as it_art
      into v_cur
      from public.drops dr left join public.drop_items i on i.drop_id = dr.id and i.position = 0
     where dr.seed_key = d->>'seedKey';
    if not found then
      v_drop_ins := v_drop_ins + 1;
      if not p_dry_run then
        insert into public.drops (id, user_id, request_id, place_id, kind, title, context, message, emotion, alias,
                                  content_source, seed_key, seed_version, editorial_order, search_tags)
        values ((d->>'id')::uuid, null, 'seed:' || (d->>'seedKey'), v_place, 'moment', d->>'title', 'for_this_spot',
                d->>'message', v_emotion, d->>'alias', 'curated', d->>'seedKey', d->>'seedVersion',
                (d->>'editorialOrder')::smallint, v_tags);
        insert into public.drop_items (drop_id, position, title, artist, album, artwork_url, song_link, spotify_url,
                                       apple_music_url, spotify_id, apple_music_id, isrc, track_key)
        values ((d->>'id')::uuid, 0, it->>'title', it->>'artist', null, public._valid_https(it->>'artworkUrl', 'https://'), null,
                public._valid_https(it->>'spotifyUrl', 'https://open.spotify.com/'), null, it->>'spotifyId', null, null,
                public._resolve_track_key(it->>'spotifyId', null, null, it->>'title', it->>'artist'));
      end if;
    else
      v_changed := v_cur.title is distinct from d->>'title' or v_cur.message is distinct from d->>'message'
        or v_cur.emotion is distinct from v_emotion or v_cur.alias is distinct from d->>'alias'
        or v_cur.search_tags is distinct from v_tags or (v_place is not null and v_cur.place_id is distinct from v_place)
        or v_cur.editorial_order is distinct from (d->>'editorialOrder')::smallint or v_cur.seed_version is distinct from d->>'seedVersion'
        or v_cur.it_title is distinct from it->>'title' or v_cur.it_artist is distinct from it->>'artist'
        or v_cur.it_sp is distinct from it->>'spotifyId' or v_cur.it_url is distinct from it->>'spotifyUrl'
        or v_cur.it_art is distinct from public._valid_https(it->>'artworkUrl', 'https://');
      if v_changed then
        v_drop_upd := v_drop_upd + 1;
        if not p_dry_run then
          -- seed-owned public text only; id, created_at, status (moderation) and engagement are never reset
          update public.drops set title = d->>'title', message = d->>'message', emotion = v_emotion, alias = d->>'alias',
                 search_tags = v_tags, place_id = coalesce(v_place, place_id), editorial_order = (d->>'editorialOrder')::smallint,
                 seed_version = d->>'seedVersion'
           where id = v_cur.id;
          update public.drop_items set title = it->>'title', artist = it->>'artist',
                 spotify_url = public._valid_https(it->>'spotifyUrl', 'https://open.spotify.com/'), spotify_id = it->>'spotifyId',
                 artwork_url = public._valid_https(it->>'artworkUrl', 'https://'),
                 track_key = case when spotify_id is distinct from it->>'spotifyId'
                                  then public._resolve_track_key(it->>'spotifyId', null, null, it->>'title', it->>'artist') else track_key end
           where drop_id = v_cur.id and position = 0;
        end if;
      else
        v_drop_same := v_drop_same + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'dryRun', p_dry_run, 'field', v_field.key, 'boundaryVersion', v_field.boundary_version,
    'catalogVersion', p_payload->>'catalogVersion',
    'hubs', jsonb_build_object('inserted', v_hub_ins, 'updated', v_hub_upd, 'unchanged', v_hub_same),
    'drops', jsonb_build_object('inserted', v_drop_ins, 'updated', v_drop_upd, 'unchanged', v_drop_same),
    'curatedInDatabase', (select count(*) from public.drops where content_source = 'curated'));
end $$;

-- Administrator: re-evaluate field membership after a boundary change (new version). Never moves coordinates.
create or replace function public.set_field_boundary(p_field_key text, p_version text, p_status text, p_boundary jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update public.shared_fields set boundary = p_boundary, boundary_version = p_version, boundary_status = p_status, updated_at = now()
   where key = p_field_key;
  if not found then raise exception 'unknown_field' using errcode = '22023'; end if;
  update public.places set field_key = case when public._in_field(p_field_key, lat, lng) then p_field_key end
   where field_key = p_field_key or field_key is null;
  get diagnostics v_n = row_count;
  return jsonb_build_object('field', p_field_key, 'version', p_version, 'placesReevaluated', v_n);
end $$;

------------------------------------------------------------------------------
-- 13. Research event names
------------------------------------------------------------------------------

alter table public.research_events drop constraint if exists research_events_event_name_check;
alter table public.research_events add constraint research_events_event_name_check check (event_name in (
  'detection_started', 'recognition_matched', 'recognition_no_match', 'recognition_failed', 'soundmark_saved',
  'memory_opened', 'playlist_created', 'playlist_limit_reached', 'premium_viewed', 'premium_demo_enabled',
  'edition_previewed', 'edition_interest', 'listening_link_opened',
  'explore_opened', 'location_changed', 'distance_filter_changed', 'drop_opened', 'drop_published', 'drop_withdrawn',
  'drop_reported', 'pickup_completed', 'archive_revisited', 'collection_generated', 'share_link_copied',
  'share_link_opened', 'album_previewed', 'album_exported', 'premium_interest', 'account_link_started',
  'place_opened', 'field_search', 'chart_viewed', 'player_opened'));

create or replace function public.log_public_event(p_session_id text, p_event_name text, p_props jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event_name not in ('explore_opened', 'location_changed', 'distance_filter_changed', 'drop_opened', 'share_link_opened',
                          'place_opened', 'field_search', 'chart_viewed', 'player_opened') then
    raise exception 'event_not_allowed' using errcode = '22023';
  end if;
  insert into public.research_events (user_id, session_id, collection, app_mode, event_name, props)
  values (auth.uid(), p_session_id, 'personal', 'live', p_event_name, coalesce(p_props, '{}'::jsonb));
end $$;

------------------------------------------------------------------------------
-- 14. Function privileges
------------------------------------------------------------------------------

revoke all on function public._point_in_ring(double precision, double precision, jsonb) from public, anon, authenticated;
revoke all on function public._in_field(text, double precision, double precision) from public, anon, authenticated;
revoke all on function public._field_active(text) from public, anon, authenticated;
revoke all on function public._field_for_point(double precision, double precision) from public, anon, authenticated;
revoke all on function public._public_point(text, double precision, double precision) from public, anon, authenticated;
revoke all on function public._track_meta(text, text) from public, anon, authenticated;
revoke all on function public._resolve_track_key(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._drop_public_ok(uuid) from public, anon, authenticated;
revoke all on function public._drop_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public._chart_item(text, uuid, text) from public, anon, authenticated;
revoke all on function public.import_kaist_seed(jsonb, boolean) from public, anon, authenticated;
revoke all on function public.set_activity_ingest_secret(text) from public, anon, authenticated;
revoke all on function public.set_field_boundary(text, text, text, jsonb) from public, anon, authenticated;

revoke all on function public.field_drops(text, text, text, integer) from public;
revoke all on function public.field_charts(text, text, text, timestamptz) from public;
revoke all on function public.record_listen_event(text, text, text, uuid, integer) from public;
grant execute on function public.field_drops(text, text, text, integer) to anon, authenticated;
grant execute on function public.field_charts(text, text, text, timestamptz) to anon, authenticated;
grant execute on function public.get_drop(uuid) to anon, authenticated;
-- gated inside by the server-held secret; the Next.js route /api/activity is the only intended caller
grant execute on function public.record_listen_event(text, text, text, uuid, integer) to anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.import_kaist_seed(jsonb, boolean) to service_role';
    execute 'grant execute on function public.set_activity_ingest_secret(text) to service_role';
  end if;
end $$;
