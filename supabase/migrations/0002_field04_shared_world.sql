-- Soundscape Field 04 — shared Sound Field, Drops, Pickups, unidentified moments, photos,
-- paywall removal and a trusted recognition budget.
--
-- ADDITIVE migration. Run AFTER 0001_init.sql. It never deletes existing rows:
--   * existing soundmarks keep their ids, owners, tracks and capture_source (all become identification_status='identified')
--   * existing memory_playlists keep their ids, owners and source references
--   * monthly_usage / research_events rows are kept as research history
-- Safe to run once on an existing deployment. Re-running is tolerated (IF NOT EXISTS / OR REPLACE / guarded DO blocks).
--
-- Interpretation of older records:
--   * capture_source 'recognized' | 'manual' | 'sample' keep their meaning.
--   * New values: 'pickup' (created only by pick_up_drop) and 'later' (saved without a song; identify later).
--   * tier = 'premium_demo' playlists were created under the retired Premium simulation; they remain readable.
--   * monthly_usage is no longer a limit; it is kept as a creation counter for research.

------------------------------------------------------------------------------
-- 1. Soundmarks: unidentified moments, memory title, photo, pickup provenance
------------------------------------------------------------------------------

alter table public.soundmarks alter column title drop not null;
alter table public.soundmarks alter column artist drop not null;

alter table public.soundmarks drop constraint if exists soundmarks_capture_source_check;
alter table public.soundmarks add constraint soundmarks_capture_source_check
  check (capture_source in ('recognized', 'manual', 'sample', 'pickup', 'later'));

alter table public.soundmarks add column if not exists identification_status text not null default 'identified';
alter table public.soundmarks add column if not exists identified_at timestamptz;
alter table public.soundmarks add column if not exists memory_title text;
alter table public.soundmarks add column if not exists photo_path text;
alter table public.soundmarks add column if not exists pickup_id uuid;
alter table public.soundmarks add column if not exists source_drop_id uuid;
alter table public.soundmarks add column if not exists source_ref text;          -- fictional sample Drop id (sample collection only)
alter table public.soundmarks add column if not exists source_drop_title text;
alter table public.soundmarks add column if not exists source_place_name text;
-- Public coordinates of the ORIGINAL Drop's place (catalog venue or rounded ~100 m). Not the recipient's location.
alter table public.soundmarks add column if not exists source_place_lat double precision;
alter table public.soundmarks add column if not exists source_place_lng double precision;
alter table public.soundmarks add column if not exists source_alias text;
alter table public.soundmarks add column if not exists source_context text;
alter table public.soundmarks add column if not exists source_dropped_at timestamptz;

do $$ begin
  alter table public.soundmarks add constraint soundmarks_identification_check check (
    identification_status in ('identified', 'unidentified')
    and ((identification_status = 'identified') = (title is not null and artist is not null))
  );
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.soundmarks add constraint soundmarks_memory_title_len check (memory_title is null or char_length(memory_title) between 1 and 80);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.soundmarks add constraint soundmarks_photo_path_shape check (photo_path is null or (char_length(photo_path) <= 200 and photo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._/-]+$'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.soundmarks add constraint soundmarks_source_len check (
    (source_ref is null or char_length(source_ref) <= 64)
    and (source_drop_title is null or char_length(source_drop_title) <= 80)
    and (source_place_name is null or char_length(source_place_name) <= 80)
    and (source_alias is null or char_length(source_alias) <= 32)
    and (source_context is null or source_context in ('heard_here', 'for_this_spot', 'remember_this_moment')));
exception when duplicate_object then null; end $$;
-- Unidentified moments only come from "identify later" (or a pickup of a song-less moment).
do $$ begin
  alter table public.soundmarks add constraint soundmarks_later_unidentified check (capture_source <> 'later' or identification_status = 'unidentified');
exception when duplicate_object then null; end $$;

------------------------------------------------------------------------------
-- 2. Places, Drops, Drop items, Pickups, Reports
------------------------------------------------------------------------------

create table if not exists public.places (
  id uuid primary key default gen_random_uuid(),
  catalog_key text unique check (catalog_key is null or catalog_key ~ '^[a-z0-9-]{3,64}$'),
  name text not null check (char_length(name) between 1 and 80),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  kind text not null check (kind in ('catalog', 'user')),
  approximate boolean not null default true,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists places_lat_lng_idx on public.places (lat, lng);
create unique index if not exists places_user_dedupe_idx on public.places (lower(name), round(lat::numeric, 3), round(lng::numeric, 3)) where kind = 'user';

-- Small KAIST beta catalog. Coordinates are APPROXIMATE and must be verified on site before launch
-- (approximate = true). Keep in sync with src/lib/places/catalog.ts.
insert into public.places (catalog_key, name, lat, lng, kind, approximate) values
  ('kaist-duck-pond', 'Duck Pond · KAIST', 36.3689, 127.3639, 'catalog', true),
  ('kaist-library', 'Main Library · KAIST', 36.3697, 127.3622, 'catalog', true),
  ('kaist-student-center', 'Student Center · KAIST', 36.3735, 127.3600, 'catalog', true),
  ('kaist-outdoor-theater', 'Outdoor Theater · KAIST', 36.3709, 127.3655, 'catalog', true),
  ('kaist-cafe-street', 'Campus cafés · KAIST', 36.3727, 127.3624, 'catalog', true)
on conflict (catalog_key) do nothing;

create table if not exists public.drops (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id text not null check (char_length(request_id) between 8 and 100),
  place_id uuid not null references public.places (id),
  kind text not null check (kind in ('moment', 'playlist')),
  title text not null check (char_length(title) between 1 and 80),
  context text not null check (context in ('heard_here', 'for_this_spot', 'remember_this_moment')),
  message text check (message is null or char_length(message) <= 200),
  emotion text check (emotion in ('calm', 'happy', 'sad', 'excited', 'nostalgic', 'bittersweet')),
  alias text check (alias is null or char_length(alias) between 1 and 32),
  photo_path text check (photo_path is null or (char_length(photo_path) <= 200 and photo_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._/-]+$')),
  source_soundmark_id uuid references public.soundmarks (id) on delete set null,   -- private; never exposed publicly
  status text not null default 'published' check (status in ('published', 'withdrawn')),
  report_count integer not null default 0 check (report_count >= 0),
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  unique (user_id, request_id)
);
create index if not exists drops_place_idx on public.drops (place_id);
create index if not exists drops_status_created_idx on public.drops (status, created_at desc);
create index if not exists drops_user_idx on public.drops (user_id, created_at desc);

create table if not exists public.drop_items (
  drop_id uuid not null references public.drops (id) on delete cascade,
  position smallint not null check (position between 0 and 4),
  title text not null check (char_length(title) between 1 and 200),
  artist text not null check (char_length(artist) between 1 and 200),
  album text check (album is null or char_length(album) <= 200),
  artwork_url text check (artwork_url is null or artwork_url like 'https://%'),
  song_link text check (song_link is null or song_link like 'https://%'),
  spotify_url text check (spotify_url is null or spotify_url like 'https://open.spotify.com/%'),
  apple_music_url text check (apple_music_url is null or apple_music_url like 'https://music.apple.com/%'),
  spotify_id text check (spotify_id is null or char_length(spotify_id) <= 64),
  apple_music_id text check (apple_music_id is null or char_length(apple_music_id) <= 64),
  isrc text check (isrc is null or char_length(isrc) <= 20),
  primary key (drop_id, position)
);

create table if not exists public.pickups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  drop_id uuid references public.drops (id) on delete set null,
  request_id text not null check (char_length(request_id) between 8 and 100),
  emotion text check (emotion in ('calm', 'happy', 'sad', 'excited', 'nostalgic', 'bittersweet')),
  reflection text check (reflection is null or char_length(reflection) <= 200),   -- recipient-only
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index if not exists pickups_user_idx on public.pickups (user_id, created_at desc);

create table if not exists public.pickup_items (
  pickup_id uuid not null references public.pickups (id) on delete cascade,
  position smallint not null check (position between -1 and 4),   -- -1 = moment without an identified song
  soundmark_id uuid not null references public.soundmarks (id) on delete cascade,
  primary key (pickup_id, position)
);

do $$ begin
  alter table public.soundmarks add constraint soundmarks_pickup_fk foreign key (pickup_id) references public.pickups (id) on delete set null;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.soundmarks add constraint soundmarks_source_drop_fk foreign key (source_drop_id) references public.drops (id) on delete set null;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.soundmarks add constraint soundmarks_pickup_provenance check (capture_source <> 'pickup' or (pickup_id is not null and collection = 'personal'));
exception when duplicate_object then null; end $$;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  drop_id uuid not null references public.drops (id) on delete cascade,
  reason text not null check (reason in ('spam', 'offensive', 'personal_info', 'copyright', 'other')),
  details text check (details is null or char_length(details) <= 300),
  created_at timestamptz not null default now(),
  unique (user_id, drop_id)
);

------------------------------------------------------------------------------
-- 3. Trusted recognition budget (server-side configuration; no client-supplied caps)
------------------------------------------------------------------------------

alter table public.prototype_config add column if not exists recognition_user_daily_cap integer not null default 10;
alter table public.prototype_config add column if not exists recognition_user_monthly_cap integer not null default 15;
alter table public.prototype_config add column if not exists recognition_global_monthly_budget integer not null default 1000;
alter table public.prototype_config add column if not exists recognition_min_interval_seconds integer not null default 6;
alter table public.prototype_config add column if not exists drops_user_daily_cap integer not null default 20;
alter table public.prototype_config add column if not exists pickups_user_daily_cap integer not null default 100;
alter table public.prototype_config add column if not exists report_hide_threshold integer not null default 3;

alter table public.recognition_usage add column if not exists last_request_at timestamptz;

create table if not exists public.recognition_monthly (
  user_id uuid not null references auth.users (id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  request_count integer not null default 0,
  primary key (user_id, month_key)
);
create table if not exists public.recognition_global (
  month_key text primary key check (month_key ~ '^\d{4}-\d{2}$'),
  request_count integer not null default 0
);

------------------------------------------------------------------------------
-- 4. Research events: new names, anonymous public events (no user)
------------------------------------------------------------------------------

alter table public.research_events alter column user_id drop not null;
alter table public.research_events drop constraint if exists research_events_event_name_check;
alter table public.research_events add constraint research_events_event_name_check check (event_name in (
  'detection_started', 'recognition_matched', 'recognition_no_match', 'recognition_failed', 'soundmark_saved',
  'memory_opened', 'playlist_created', 'playlist_limit_reached', 'premium_viewed', 'premium_demo_enabled',
  'edition_previewed', 'edition_interest', 'listening_link_opened',
  'explore_opened', 'location_changed', 'distance_filter_changed', 'drop_opened', 'drop_published', 'drop_withdrawn',
  'drop_reported', 'pickup_completed', 'archive_revisited', 'collection_generated', 'share_link_copied',
  'share_link_opened', 'album_previewed', 'album_exported', 'premium_interest', 'account_link_started'));

------------------------------------------------------------------------------
-- 5. Row-level security for new tables (start from nothing, grant narrowly)
------------------------------------------------------------------------------

alter table public.places enable row level security;
alter table public.drops enable row level security;
alter table public.drop_items enable row level security;
alter table public.pickups enable row level security;
alter table public.pickup_items enable row level security;
alter table public.reports enable row level security;
alter table public.recognition_monthly enable row level security;
alter table public.recognition_global enable row level security;

revoke all on public.places, public.drops, public.drop_items, public.pickups, public.pickup_items, public.reports,
  public.recognition_monthly, public.recognition_global from anon, authenticated;

-- Public place names/coordinates are public by definition (catalog venues or rounded public places).
grant select (id, catalog_key, name, lat, lng, kind, approximate) on public.places to anon, authenticated;
drop policy if exists places_public_read on public.places;
create policy places_public_read on public.places for select to anon, authenticated using (true);

-- Drops: direct table reads are owner-only. Public reads go through nearby_drops / get_drop, which return
-- only the published fields (never user_id or source_soundmark_id).
grant select on public.drops to authenticated;
drop policy if exists drops_owner_read on public.drops;
create policy drops_owner_read on public.drops for select to authenticated using (user_id = (select auth.uid()));

grant select on public.drop_items to authenticated;
drop policy if exists drop_items_owner_read on public.drop_items;
create policy drop_items_owner_read on public.drop_items for select to authenticated
  using (exists (select 1 from public.drops d where d.id = drop_id and d.user_id = (select auth.uid())));

grant select on public.pickups to authenticated;
drop policy if exists pickups_owner_read on public.pickups;
create policy pickups_owner_read on public.pickups for select to authenticated using (user_id = (select auth.uid()));

grant select on public.pickup_items to authenticated;
drop policy if exists pickup_items_owner_read on public.pickup_items;
create policy pickup_items_owner_read on public.pickup_items for select to authenticated
  using (exists (select 1 from public.pickups p where p.id = pickup_id and p.user_id = (select auth.uid())));

-- reports: no client access at all (write through report_drop only; read in the Supabase dashboard).

grant select on public.recognition_monthly to authenticated;
drop policy if exists recog_monthly_own on public.recognition_monthly;
create policy recog_monthly_own on public.recognition_monthly for select to authenticated using (user_id = (select auth.uid()));

-- Soundmarks: tighten direct inserts (pickups only via RPC; photos only under the caller's folder),
-- and allow editing the new private context columns.
drop policy if exists soundmarks_insert_own on public.soundmarks;
create policy soundmarks_insert_own on public.soundmarks for insert to authenticated with check (
  user_id = (select auth.uid())
  and capture_source <> 'pickup' and pickup_id is null and source_drop_id is null
  and (source_ref is null or collection = 'sample')
  and (photo_path is null or split_part(photo_path, '/', 1) = (select auth.uid())::text)
);
drop policy if exists soundmarks_update_own on public.soundmarks;
create policy soundmarks_update_own on public.soundmarks for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (photo_path is null or split_part(photo_path, '/', 1) = (select auth.uid())::text));
grant update (memory_title, photo_path) on public.soundmarks to authenticated;

------------------------------------------------------------------------------
-- 6. Helper functions
------------------------------------------------------------------------------

create or replace function public._haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable parallel safe set search_path = '' as $$
  select 2 * 6371008.8 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2))))
$$;

create or replace function public._valid_https(p_url text, p_prefix text) returns text
language sql immutable set search_path = '' as $$
  select case when p_url is not null and char_length(p_url) <= 600 and p_url like p_prefix || '%' then p_url end
$$;

-- Public JSON for one drop. Exposes ONLY published fields. Distance is filled by the caller.
create or replace function public._drop_json(p_drop_id uuid, p_viewer uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', d.id, 'kind', d.kind, 'title', d.title, 'context', d.context, 'message', d.message,
    'emotion', d.emotion, 'alias', d.alias, 'photoPath', d.photo_path, 'status', d.status,
    'createdAt', d.created_at, 'withdrawnAt', d.withdrawn_at,
    'isOwn', (p_viewer is not null and d.user_id = p_viewer),
    'place', jsonb_build_object('id', p.id, 'catalogKey', p.catalog_key, 'name', p.name, 'lat', p.lat, 'lng', p.lng,
                                'kind', p.kind, 'approximate', p.approximate),
    'items', coalesce((select jsonb_agg(jsonb_build_object(
        'position', i.position, 'title', i.title, 'artist', i.artist, 'album', i.album, 'artworkUrl', i.artwork_url,
        'songLink', i.song_link, 'spotifyUrl', i.spotify_url, 'appleMusicUrl', i.apple_music_url,
        'spotifyId', i.spotify_id, 'appleMusicId', i.apple_music_id, 'isrc', i.isrc) order by i.position)
      from public.drop_items i where i.drop_id = d.id), '[]'::jsonb))
  from public.drops d join public.places p on p.id = d.place_id
  where d.id = p_drop_id
$$;

------------------------------------------------------------------------------
-- 7. Nearby Drops (fallback implementation: bounding box + haversine on indexed lat/lng)
--    Replaced below by a PostGIS implementation when the extension is available.
------------------------------------------------------------------------------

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
  v_hide integer := coalesce((select report_hide_threshold from public.prototype_config where id), 3);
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
      where d.status = 'published' and d.report_count < v_hide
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

-- PostGIS (Supabase: Database → Extensions → postgis). When available: spatial column + GiST index and an
-- ST_DWithin-based nearby_drops with the same signature and output. Otherwise the fallback above stays.
do $pg$
declare v_schema text;
begin
  if exists (select 1 from pg_available_extensions where name = 'postgis') then
    if not exists (select 1 from pg_extension where extname = 'postgis') then
      if exists (select 1 from pg_namespace where nspname = 'extensions') then
        execute 'create extension if not exists postgis with schema extensions';
      else
        execute 'create extension if not exists postgis';
      end if;
    end if;
    select n.nspname into v_schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'postgis';
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'places' and column_name = 'geog') then
      execute format('alter table public.places add column geog %1$I.geography(Point, 4326) generated always as (%1$I.st_setsrid(%1$I.st_makepoint(lng, lat), 4326)::%1$I.geography) stored', v_schema);
    end if;
    execute 'create index if not exists places_geog_gist on public.places using gist (geog)';
    execute format($f$
      create or replace function public.nearby_drops(
        p_lat double precision, p_lng double precision, p_radius_m integer,
        p_since timestamptz default null, p_emotion text default null, p_kind text default null, p_limit integer default 120
      ) returns jsonb
      language plpgsql stable security definer set search_path = '' as $b$
      declare
        v_radius integer := least(greatest(coalesce(p_radius_m, 1000), 50), 5000);
        v_limit integer := least(greatest(coalesce(p_limit, 120), 1), 200);
        v_hide integer := coalesce((select report_hide_threshold from public.prototype_config where id), 3);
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
            where d.status = 'published' and d.report_count < v_hide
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

create or replace function public.spatial_backend() returns text
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'places' and column_name = 'geog') then 'postgis' else 'haversine' end
$$;

------------------------------------------------------------------------------
-- 8. Drop RPCs
------------------------------------------------------------------------------

create or replace function public.get_drop(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._drop_json(d.id, auth.uid())
  from public.drops d
  where d.id = p_id
    and ((d.status = 'published' and d.report_count < coalesce((select report_hide_threshold from public.prototype_config where id), 3))
         or d.user_id = auth.uid())
$$;

create or replace function public.my_drops() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public._drop_json(d.id, d.user_id) order by d.created_at desc), '[]'::jsonb)
  from public.drops d where d.user_id = public._require_uid()
$$;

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
  v_lat double precision;
  v_lng double precision;
begin
  select id into v_existing from public.drops where user_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('status', 'existing', 'drop', public._drop_json(v_existing, v_uid));
  end if;
  if p_request_id is null or char_length(p_request_id) not between 8 and 100 then raise exception 'invalid_request_id' using errcode = '22023'; end if;
  if p_kind not in ('moment', 'playlist') then raise exception 'invalid_kind' using errcode = '22023'; end if;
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

  -- Public place: a catalog venue, or a user-named public place whose coordinates are rounded to ~100 m,
  -- so a Drop never reveals a precise personal capture location.
  if p_catalog_key is not null then
    select id into v_place from public.places where catalog_key = p_catalog_key and kind = 'catalog';
    if v_place is null then raise exception 'unknown_catalog_place' using errcode = '22023'; end if;
  else
    if p_place_name is null or char_length(btrim(p_place_name)) not between 1 and 80 then raise exception 'place_name_required' using errcode = '22023'; end if;
    if p_place_lat is null or p_place_lng is null or p_place_lat not between -90 and 90 or p_place_lng not between -180 and 180 then
      raise exception 'place_coordinates_required' using errcode = '22023';
    end if;
    v_lat := round(p_place_lat::numeric, 3)::double precision;
    v_lng := round(p_place_lng::numeric, 3)::double precision;
    select id into v_place from public.places
      where kind = 'user' and lower(name) = lower(btrim(p_place_name))
        and round(lat::numeric, 3) = round(v_lat::numeric, 3) and round(lng::numeric, 3) = round(v_lng::numeric, 3);
    if v_place is null then
      insert into public.places (name, lat, lng, kind, approximate, created_by)
      values (btrim(p_place_name), v_lat, v_lng, 'user', true, v_uid)
      on conflict do nothing returning id into v_place;
      if v_place is null then
        select id into v_place from public.places
          where kind = 'user' and lower(name) = lower(btrim(p_place_name))
            and round(lat::numeric, 3) = round(v_lat::numeric, 3) and round(lng::numeric, 3) = round(v_lng::numeric, 3);
      end if;
    end if;
  end if;

  insert into public.drops (user_id, request_id, place_id, kind, title, context, message, emotion, alias, photo_path, source_soundmark_id)
  values (v_uid, p_request_id, v_place, p_kind, left(btrim(p_title), 80), p_context, nullif(left(btrim(coalesce(p_message, '')), 200), ''),
          p_emotion, nullif(left(btrim(coalesce(p_alias, '')), 32), ''), p_photo_path, p_source_soundmark_id)
  returning id into v_drop;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if coalesce(btrim(v_item->>'title'), '') = '' or coalesce(btrim(v_item->>'artist'), '') = '' then
      raise exception 'item_needs_title_and_artist' using errcode = '22023';
    end if;
    insert into public.drop_items (drop_id, position, title, artist, album, artwork_url, song_link, spotify_url, apple_music_url, spotify_id, apple_music_id, isrc)
    values (v_drop, v_pos, left(btrim(v_item->>'title'), 200), left(btrim(v_item->>'artist'), 200), left(v_item->>'album', 200),
            public._valid_https(v_item->>'artworkUrl', 'https://'), public._valid_https(v_item->>'songLink', 'https://'),
            public._valid_https(v_item->>'spotifyUrl', 'https://open.spotify.com/'), public._valid_https(v_item->>'appleMusicUrl', 'https://music.apple.com/'),
            left(v_item->>'spotifyId', 64), left(v_item->>'appleMusicId', 64), left(v_item->>'isrc', 20));
    v_pos := v_pos + 1;
  end loop;

  return jsonb_build_object('status', 'created', 'drop', public._drop_json(v_drop, v_uid));
end $$;

create or replace function public.withdraw_drop(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_photo text;
begin
  update public.drops set status = 'withdrawn', withdrawn_at = coalesce(withdrawn_at, now())
   where id = p_id and user_id = v_uid
   returning photo_path into v_photo;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- The public photo object is deleted by the client from the drop-photos bucket (owner-only delete policy).
  update public.drops set photo_path = null where id = p_id;
  return jsonb_build_object('withdrawn', true, 'photoPath', v_photo);
end $$;

create or replace function public.report_drop(p_id uuid, p_reason text, p_details text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  if not exists (select 1 from public.drops where id = p_id and status = 'published') then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  insert into public.reports (user_id, drop_id, reason, details)
  values (v_uid, p_id, p_reason, nullif(left(btrim(coalesce(p_details, '')), 300), ''))
  on conflict (user_id, drop_id) do nothing;
  if found then
    update public.drops set report_count = report_count + 1 where id = p_id;
  end if;
  return jsonb_build_object('reported', true);
end $$;

------------------------------------------------------------------------------
-- 9. Pickup: atomic, idempotent, recipient-owned copies
------------------------------------------------------------------------------

create or replace function public.pick_up_drop(
  p_request_id text, p_drop_id uuid, p_positions integer[], p_emotion text default null, p_reflection text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_existing uuid;
  v_drop public.drops;
  v_place public.places;
  v_pickup uuid;
  v_item public.drop_items;
  v_sm uuid;
  v_ids uuid[] := '{}';
  v_n_items integer;
  v_positions integer[];
  v_count integer;
  v_cap integer := coalesce((select pickups_user_daily_cap from public.prototype_config where id), 100);
  v_note text := nullif(left(btrim(coalesce(p_reflection, '')), 200), '');
begin
  if p_request_id is null or char_length(p_request_id) not between 8 and 100 then raise exception 'invalid_request_id' using errcode = '22023'; end if;
  if p_emotion is not null and p_emotion not in ('calm', 'happy', 'sad', 'excited', 'nostalgic', 'bittersweet') then
    raise exception 'invalid_emotion' using errcode = '22023';
  end if;

  -- Retried request → same result, nothing duplicated.
  select id into v_existing from public.pickups where user_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('status', 'existing', 'pickupId', v_existing,
      'soundmarkIds', coalesce((select jsonb_agg(soundmark_id order by position) from public.pickup_items where pickup_id = v_existing), '[]'::jsonb));
  end if;

  select * into v_drop from public.drops where id = p_drop_id for share;
  if not found or v_drop.status <> 'published'
     or v_drop.report_count >= coalesce((select report_hide_threshold from public.prototype_config where id), 3) then
    raise exception 'drop_unavailable' using errcode = 'P0002';
  end if;
  select * into v_place from public.places where id = v_drop.place_id;

  select count(*) into v_count from public.pickups where user_id = v_uid and created_at > now() - interval '1 day';
  if v_count >= v_cap then raise exception 'pickup_rate_limited' using errcode = 'P0001'; end if;

  select count(*) into v_n_items from public.drop_items where drop_id = v_drop.id;
  select coalesce(array_agg(distinct x order by x), '{}') into v_positions from unnest(coalesce(p_positions, '{}')) as t(x);
  if v_n_items = 0 then
    if cardinality(v_positions) > 0 then raise exception 'invalid_positions' using errcode = '22023'; end if;
  else
    if cardinality(v_positions) = 0 then raise exception 'choose_at_least_one_song' using errcode = '22023'; end if;
    if exists (select 1 from unnest(v_positions) as t(x)
               where not exists (select 1 from public.drop_items i where i.drop_id = v_drop.id and i.position = t.x)) then
      raise exception 'invalid_positions' using errcode = '22023';
    end if;
  end if;

  insert into public.pickups (user_id, drop_id, request_id, emotion, reflection)
  values (v_uid, v_drop.id, p_request_id, p_emotion, v_note)
  returning id into v_pickup;

  if v_n_items = 0 then
    insert into public.soundmarks (user_id, client_request_id, collection, capture_source, app_mode, title, artist,
      identification_status, captured_at, timezone, emotion, note, memory_title, pickup_id, source_drop_id,
      source_drop_title, source_place_name, source_place_lat, source_place_lng, source_alias, source_context, source_dropped_at)
    values (v_uid, 'pickup-' || v_pickup::text || '-m', 'personal', 'pickup', 'live', null, null,
      'unidentified', now(), 'Asia/Seoul', p_emotion, v_note, v_drop.title, v_pickup, v_drop.id,
      v_drop.title, v_place.name, v_place.lat, v_place.lng, v_drop.alias, v_drop.context, v_drop.created_at)
    returning id into v_sm;
    insert into public.pickup_items (pickup_id, position, soundmark_id) values (v_pickup, -1, v_sm);
    v_ids := array_append(v_ids, v_sm);
  else
    for v_item in select * from public.drop_items where drop_id = v_drop.id and position = any (v_positions) order by position loop
      -- No location: a remotely collected song is not a song the recipient heard at that place.
      insert into public.soundmarks (user_id, client_request_id, collection, capture_source, app_mode, title, artist, album,
        artwork_url, song_link, spotify_url, apple_music_url, spotify_id, apple_music_id, isrc, identification_status,
        captured_at, timezone, emotion, note, pickup_id, source_drop_id, source_drop_title, source_place_name,
        source_place_lat, source_place_lng, source_alias, source_context, source_dropped_at)
      values (v_uid, 'pickup-' || v_pickup::text || '-' || v_item.position, 'personal', 'pickup', 'live', v_item.title, v_item.artist, v_item.album,
        v_item.artwork_url, v_item.song_link, v_item.spotify_url, v_item.apple_music_url, v_item.spotify_id, v_item.apple_music_id, v_item.isrc,
        'identified', now(), 'Asia/Seoul', p_emotion, v_note, v_pickup, v_drop.id, v_drop.title, v_place.name,
        v_place.lat, v_place.lng, v_drop.alias, v_drop.context, v_drop.created_at)
      returning id into v_sm;
      insert into public.pickup_items (pickup_id, position, soundmark_id) values (v_pickup, v_item.position, v_sm);
      v_ids := array_append(v_ids, v_sm);
    end loop;
  end if;

  return jsonb_build_object('status', 'created', 'pickupId', v_pickup, 'soundmarkIds', to_jsonb(v_ids));
end $$;

------------------------------------------------------------------------------
-- 10. Narrow track identification / correction (ownership-checked)
------------------------------------------------------------------------------

create or replace function public.set_soundmark_track(p_id uuid, p_title text, p_artist text, p_album text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_sm public.soundmarks;
begin
  if coalesce(btrim(p_title), '') = '' or coalesce(btrim(p_artist), '') = '' then raise exception 'title_and_artist_required' using errcode = '22023'; end if;
  select * into v_sm from public.soundmarks where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_sm.capture_source = 'pickup' and v_sm.identification_status = 'identified' then
    raise exception 'pickup_track_is_from_drop' using errcode = '22023';
  end if;
  -- Replacing the identity clears provider IDs, artwork and listening links (never transferred to another song).
  update public.soundmarks set
    title = left(btrim(p_title), 200), artist = left(btrim(p_artist), 200), album = nullif(left(btrim(coalesce(p_album, '')), 200), ''),
    release_date = null, artwork_url = null, song_link = null, spotify_url = null, apple_music_url = null,
    spotify_id = null, apple_music_id = null, isrc = null,
    identification_status = 'identified', identified_at = now(),
    capture_source = case when v_sm.capture_source in ('later', 'recognized') then 'manual' else v_sm.capture_source end,
    corrected_from_recognition = v_sm.corrected_from_recognition or v_sm.capture_source = 'recognized',
    updated_at = now()
  where id = p_id;
  return jsonb_build_object('updated', true);
end $$;

------------------------------------------------------------------------------
-- 11. Playlists: remove the monthly free limit (usage is still counted for research)
------------------------------------------------------------------------------

create or replace function public.create_memory_playlist(
  p_request_id text, p_collection text, p_title text, p_preset text, p_criteria jsonb, p_soundmark_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_month text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
  v_existing public.memory_playlists;
  v_new public.memory_playlists;
  v_ids uuid[];
  v_valid integer;
begin
  if p_collection not in ('personal', 'sample') then raise exception 'invalid_collection' using errcode = '22023'; end if;
  if p_request_id is null or char_length(p_request_id) not between 8 and 100 then raise exception 'invalid_request_id' using errcode = '22023'; end if;

  select * into v_existing from public.memory_playlists where user_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('status', 'existing', 'playlist', to_jsonb(v_existing), 'usage', public._usage_json(v_uid, v_existing.collection));
  end if;

  select array_agg(x order by o) into v_ids
    from (select x, min(o) as o from unnest(p_soundmark_ids) with ordinality as t(x, o) group by x) s;
  if v_ids is null or cardinality(v_ids) = 0 then return jsonb_build_object('status', 'empty'); end if;
  if cardinality(v_ids) > 500 then raise exception 'too_many_soundmarks' using errcode = '22023'; end if;
  select count(*) into v_valid from public.soundmarks where user_id = v_uid and collection = p_collection and id = any (v_ids);
  if v_valid <> cardinality(v_ids) then raise exception 'invalid_soundmarks' using errcode = '22023'; end if;

  insert into public.memory_playlists (user_id, collection, title, preset, criteria, soundmark_ids, request_id, tier)
  values (v_uid, p_collection, left(coalesce(nullif(btrim(p_title), ''), 'Memory Playlist'), 80), p_preset,
          coalesce(p_criteria, '{}'::jsonb), v_ids, p_request_id, 'free')
  returning * into v_new;

  insert into public.monthly_usage (user_id, collection, month_key, generation_count) values (v_uid, p_collection, v_month, 1)
  on conflict (user_id, collection, month_key) do update set generation_count = public.monthly_usage.generation_count + 1;

  return jsonb_build_object('status', 'created', 'playlist', to_jsonb(v_new), 'usage', public._usage_json(v_uid, p_collection));
end $$;

create or replace function public.update_memory_playlist(p_id uuid, p_title text, p_soundmark_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_pl public.memory_playlists; v_ids uuid[]; v_valid integer;
begin
  select * into v_pl from public.memory_playlists where id = p_id and user_id = v_uid for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select array_agg(x order by o) into v_ids
    from (select x, min(o) as o from unnest(p_soundmark_ids) with ordinality as t(x, o) group by x) s;
  if v_ids is null or cardinality(v_ids) = 0 then raise exception 'playlist_cannot_be_empty' using errcode = '22023'; end if;
  select count(*) into v_valid from public.soundmarks where user_id = v_uid and collection = v_pl.collection and id = any (v_ids);
  if v_valid <> cardinality(v_ids) then raise exception 'invalid_soundmarks' using errcode = '22023'; end if;
  update public.memory_playlists set title = left(coalesce(nullif(btrim(p_title), ''), v_pl.title), 80), soundmark_ids = v_ids
   where id = p_id returning * into v_pl;
  return to_jsonb(v_pl);
end $$;

------------------------------------------------------------------------------
-- 12. Recognition budget v2 — every limit read from prototype_config (trusted), never from the caller
------------------------------------------------------------------------------

create or replace function public.consume_recognition_quota_v2() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_cfg public.prototype_config;
  v_day text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  v_month text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
  v_daily integer; v_monthly integer; v_global integer; v_last timestamptz;
begin
  select * into v_cfg from public.prototype_config where id;
  insert into public.recognition_global (month_key) values (v_month) on conflict do nothing;
  select request_count into v_global from public.recognition_global where month_key = v_month for update;
  insert into public.recognition_usage (user_id, day_key) values (v_uid, v_day) on conflict do nothing;
  select request_count, last_request_at into v_daily, v_last from public.recognition_usage where user_id = v_uid and day_key = v_day for update;
  insert into public.recognition_monthly (user_id, month_key) values (v_uid, v_month) on conflict do nothing;
  select request_count into v_monthly from public.recognition_monthly where user_id = v_uid and month_key = v_month for update;

  if v_global >= v_cfg.recognition_global_monthly_budget then
    return jsonb_build_object('allowed', false, 'reason', 'global_budget');
  end if;
  if v_monthly >= v_cfg.recognition_user_monthly_cap then
    return jsonb_build_object('allowed', false, 'reason', 'user_monthly', 'cap', v_cfg.recognition_user_monthly_cap);
  end if;
  if v_daily >= v_cfg.recognition_user_daily_cap then
    return jsonb_build_object('allowed', false, 'reason', 'user_daily', 'cap', v_cfg.recognition_user_daily_cap);
  end if;
  if v_last is not null and v_last > now() - make_interval(secs => v_cfg.recognition_min_interval_seconds) then
    return jsonb_build_object('allowed', false, 'reason', 'too_soon');
  end if;

  update public.recognition_global set request_count = request_count + 1 where month_key = v_month;
  update public.recognition_usage set request_count = request_count + 1, last_request_at = now() where user_id = v_uid and day_key = v_day;
  update public.recognition_monthly set request_count = request_count + 1 where user_id = v_uid and month_key = v_month;
  return jsonb_build_object('allowed', true, 'reason', null,
    'monthlyRemaining', v_cfg.recognition_user_monthly_cap - v_monthly - 1,
    'dailyRemaining', v_cfg.recognition_user_daily_cap - v_daily - 1);
end $$;

-- Backward compatible signature used by the previous deployment: the caller's p_cap is now IGNORED.
create or replace function public.consume_recognition_quota(p_cap integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb := public.consume_recognition_quota_v2();
begin
  return v || jsonb_build_object('count', null, 'cap', null);
end $$;

create or replace function public.recognition_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'monthlyUsed', coalesce((select request_count from public.recognition_monthly
       where user_id = public._require_uid() and month_key = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')), 0),
    'monthlyCap', c.recognition_user_monthly_cap,
    'dailyUsed', coalesce((select request_count from public.recognition_usage
       where user_id = public._require_uid() and day_key = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD')), 0),
    'dailyCap', c.recognition_user_daily_cap,
    'globalAvailable', coalesce((select request_count from public.recognition_global
       where month_key = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')), 0) < c.recognition_global_monthly_budget)
  from public.prototype_config c where c.id
$$;

------------------------------------------------------------------------------
-- 13. Anonymous public events (browsing without a session). Restricted names, no user id.
------------------------------------------------------------------------------

create or replace function public.log_public_event(p_session_id text, p_event_name text, p_props jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_event_name not in ('explore_opened', 'location_changed', 'distance_filter_changed', 'drop_opened', 'share_link_opened') then
    raise exception 'event_not_allowed' using errcode = '22023';
  end if;
  insert into public.research_events (user_id, session_id, collection, app_mode, event_name, props)
  values (auth.uid(), p_session_id, 'personal', 'live', p_event_name, coalesce(p_props, '{}'::jsonb));
end $$;

------------------------------------------------------------------------------
-- 14. Function privileges
------------------------------------------------------------------------------

revoke all on function public._haversine_m(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke all on function public._valid_https(text, text) from public, anon, authenticated;
revoke all on function public._drop_json(uuid, uuid) from public, anon, authenticated;

revoke all on function public.nearby_drops(double precision, double precision, integer, timestamptz, text, text, integer) from public;
revoke all on function public.get_drop(uuid) from public;
revoke all on function public.spatial_backend() from public;
revoke all on function public.log_public_event(text, text, jsonb) from public;
grant execute on function public.nearby_drops(double precision, double precision, integer, timestamptz, text, text, integer) to anon, authenticated;
grant execute on function public.get_drop(uuid) to anon, authenticated;
grant execute on function public.spatial_backend() to anon, authenticated;
grant execute on function public.log_public_event(text, text, jsonb) to anon, authenticated;

revoke all on function public.my_drops() from public, anon;
revoke all on function public.publish_drop(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, uuid, text) from public, anon;
revoke all on function public.withdraw_drop(uuid) from public, anon;
revoke all on function public.report_drop(uuid, text, text) from public, anon;
revoke all on function public.pick_up_drop(text, uuid, integer[], text, text) from public, anon;
revoke all on function public.set_soundmark_track(uuid, text, text, text) from public, anon;
revoke all on function public.update_memory_playlist(uuid, text, uuid[]) from public, anon;
revoke all on function public.consume_recognition_quota_v2() from public, anon;
revoke all on function public.recognition_status() from public, anon;
grant execute on function public.my_drops() to authenticated;
grant execute on function public.publish_drop(text, text, text, text, text, text, text, text, text, double precision, double precision, jsonb, uuid, text) to authenticated;
grant execute on function public.withdraw_drop(uuid) to authenticated;
grant execute on function public.report_drop(uuid, text, text) to authenticated;
grant execute on function public.pick_up_drop(text, uuid, integer[], text, text) to authenticated;
grant execute on function public.set_soundmark_track(uuid, text, text, text) to authenticated;
grant execute on function public.update_memory_playlist(uuid, text, uuid[]) to authenticated;
grant execute on function public.consume_recognition_quota_v2() to authenticated;
grant execute on function public.recognition_status() to authenticated;
