-- Soundscape research prototype — schema, RLS and authoritative RPCs.
-- Apply once in the Supabase SQL editor (or `supabase db push`).
--
-- Identity: Supabase anonymous sign-in. Ownership is always auth.uid(); no caller-supplied user IDs.
-- Study timezone for monthly allowance / recognition cap: Asia/Seoul (keep in sync with src/lib/domain/time.ts).

-- gen_random_uuid() is built into Postgres 13+ (no extension needed).

------------------------------------------------------------------------------
-- Tables
------------------------------------------------------------------------------

create table if not exists public.soundmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_request_id text not null check (char_length(client_request_id) between 8 and 100),
  collection text not null check (collection in ('personal', 'sample')),
  capture_source text not null check (capture_source in ('recognized', 'manual', 'sample')),
  corrected_from_recognition boolean not null default false,
  app_mode text not null default 'live' check (app_mode in ('demo', 'live')),
  title text not null check (char_length(title) between 1 and 200),
  artist text not null check (char_length(artist) between 1 and 200),
  album text check (album is null or char_length(album) <= 200),
  release_date text check (release_date is null or char_length(release_date) <= 20),
  artwork_url text check (artwork_url is null or artwork_url like 'https://%'),
  song_link text check (song_link is null or song_link like 'https://%'),
  spotify_url text check (spotify_url is null or spotify_url like 'https://open.spotify.com/%'),
  apple_music_url text check (apple_music_url is null or apple_music_url like 'https://music.apple.com/%'),
  spotify_id text check (spotify_id is null or char_length(spotify_id) <= 64),
  apple_music_id text check (apple_music_id is null or char_length(apple_music_id) <= 64),
  isrc text check (isrc is null or char_length(isrc) <= 20),
  captured_at timestamptz not null,
  timezone text not null default 'Asia/Seoul' check (char_length(timezone) <= 64),
  lat double precision check (lat is null or lat between -90 and 90),
  lng double precision check (lng is null or lng between -180 and 180),
  accuracy_m real check (accuracy_m is null or accuracy_m >= 0),
  location_source text check (location_source in ('device', 'manual_pin')),
  place_label text check (place_label is null or char_length(place_label) <= 60),
  emotion text check (emotion in ('calm', 'happy', 'sad', 'excited', 'nostalgic', 'bittersweet')),
  note text check (note is null or char_length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_request_id),
  -- Sample content lives only in the sample collection, and nothing else does.
  constraint sample_provenance check ((collection = 'sample') = (capture_source = 'sample')),
  constraint coords_pair check ((lat is null) = (lng is null) and (lat is null) = (location_source is null))
);
create index if not exists soundmarks_user_collection_idx on public.soundmarks (user_id, collection, captured_at desc);

create table if not exists public.memory_playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  collection text not null check (collection in ('personal', 'sample')),
  title text not null check (char_length(title) between 1 and 80),
  preset text not null check (preset in ('feeling_place', 'feeling_time', 'month_place', 'custom')),
  criteria jsonb not null,
  soundmark_ids uuid[] not null check (cardinality(soundmark_ids) between 1 and 500),
  request_id text not null check (char_length(request_id) between 8 and 100),
  tier text not null check (tier in ('free', 'premium_demo')),
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index if not exists memory_playlists_user_idx on public.memory_playlists (user_id, collection, created_at desc);

create table if not exists public.monthly_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  collection text not null check (collection in ('personal', 'sample')),
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  generation_count integer not null default 0 check (generation_count >= 0),
  primary key (user_id, collection, month_key)
);

create table if not exists public.research_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  session_id text not null check (char_length(session_id) between 8 and 100),
  collection text not null check (collection in ('personal', 'sample')),
  app_mode text not null check (app_mode in ('demo', 'live')),
  event_name text not null check (event_name in (
    'detection_started', 'recognition_matched', 'recognition_no_match', 'soundmark_saved', 'memory_opened',
    'playlist_created', 'playlist_limit_reached', 'premium_viewed', 'premium_demo_enabled',
    'edition_previewed', 'edition_interest', 'listening_link_opened')),
  props jsonb not null default '{}'::jsonb check (pg_column_size(props) <= 2000),
  occurred_at timestamptz not null default now()
);
create index if not exists research_events_user_session_idx on public.research_events (user_id, session_id, occurred_at);

create table if not exists public.prototype_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  premium_demo boolean not null default false,
  sample_seeded boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.recognition_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day_key text not null,
  request_count integer not null default 0,
  primary key (user_id, day_key)
);

-- Single-row switches for the simulated entitlement and research utilities.
create table if not exists public.prototype_config (
  id boolean primary key default true check (id),
  premium_demo_allowed boolean not null default true,
  test_tools_allowed boolean not null default true
);
insert into public.prototype_config (id) values (true) on conflict do nothing;

------------------------------------------------------------------------------
-- Row-level security + privileges
------------------------------------------------------------------------------

alter table public.soundmarks enable row level security;
alter table public.memory_playlists enable row level security;
alter table public.monthly_usage enable row level security;
alter table public.research_events enable row level security;
alter table public.prototype_settings enable row level security;
alter table public.recognition_usage enable row level security;
alter table public.prototype_config enable row level security;

-- Start from nothing (Supabase grants broad defaults on public tables), then grant narrowly.
revoke all on public.soundmarks, public.memory_playlists, public.monthly_usage, public.research_events,
  public.prototype_settings, public.recognition_usage, public.prototype_config from anon, authenticated;

grant select, insert, delete on public.soundmarks to authenticated;
-- Only the memory context is editable; song identity, collection and provenance are fixed after save.
grant update (emotion, note, place_label, lat, lng, accuracy_m, location_source, updated_at) on public.soundmarks to authenticated;
grant select, delete on public.memory_playlists to authenticated; -- no direct insert: allowance is enforced by RPC
grant select on public.monthly_usage to authenticated;
grant select, insert on public.research_events to authenticated;
grant select on public.prototype_settings to authenticated;
grant select on public.recognition_usage to authenticated;
grant select on public.prototype_config to authenticated;

drop policy if exists soundmarks_select_own on public.soundmarks;
create policy soundmarks_select_own on public.soundmarks for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists soundmarks_insert_own on public.soundmarks;
create policy soundmarks_insert_own on public.soundmarks for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists soundmarks_update_own on public.soundmarks;
create policy soundmarks_update_own on public.soundmarks for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists soundmarks_delete_own on public.soundmarks;
create policy soundmarks_delete_own on public.soundmarks for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists playlists_select_own on public.memory_playlists;
create policy playlists_select_own on public.memory_playlists for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists playlists_delete_own on public.memory_playlists;
create policy playlists_delete_own on public.memory_playlists for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists usage_select_own on public.monthly_usage;
create policy usage_select_own on public.monthly_usage for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists events_select_own on public.research_events;
create policy events_select_own on public.research_events for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists events_insert_own on public.research_events;
create policy events_insert_own on public.research_events for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists settings_select_own on public.prototype_settings;
create policy settings_select_own on public.prototype_settings for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists recog_select_own on public.recognition_usage;
create policy recog_select_own on public.recognition_usage for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists config_read on public.prototype_config;
create policy config_read on public.prototype_config for select to authenticated using (true);

------------------------------------------------------------------------------
-- RPCs (security definer, fixed search_path, ownership from auth.uid())
------------------------------------------------------------------------------

create or replace function public._require_uid() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  return v;
end $$;

create or replace function public._usage_json(p_uid uuid, p_collection text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'collection', p_collection,
    'monthKey', to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM'),
    'count', coalesce((select u.generation_count from public.monthly_usage u
                        where u.user_id = p_uid and u.collection = p_collection
                          and u.month_key = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')), 0),
    'limit', 3,
    'premiumDemo', coalesce((select s.premium_demo from public.prototype_settings s where s.user_id = p_uid), false)
  )
$$;

create or replace function public.get_usage(p_collection text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_collection not in ('personal', 'sample') then raise exception 'invalid_collection' using errcode = '22023'; end if;
  return public._usage_json(public._require_uid(), p_collection);
end $$;

-- Quota check, playlist creation and usage increment in ONE transaction, serialized per user/collection/month.
create or replace function public.create_memory_playlist(
  p_request_id text, p_collection text, p_title text, p_preset text, p_criteria jsonb, p_soundmark_ids uuid[]
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_month text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
  v_count integer;
  v_existing public.memory_playlists;
  v_new public.memory_playlists;
  v_ids uuid[];
  v_valid integer;
  v_premium boolean;
begin
  if p_collection not in ('personal', 'sample') then raise exception 'invalid_collection' using errcode = '22023'; end if;
  if p_request_id is null or char_length(p_request_id) not between 8 and 100 then
    raise exception 'invalid_request_id' using errcode = '22023';
  end if;

  insert into public.monthly_usage (user_id, collection, month_key, generation_count)
  values (v_uid, p_collection, v_month, 0) on conflict do nothing;
  select generation_count into v_count from public.monthly_usage
   where user_id = v_uid and collection = p_collection and month_key = v_month
   for update;

  -- Idempotent retry: same request returns the stored playlist and charges nothing.
  select * into v_existing from public.memory_playlists where user_id = v_uid and request_id = p_request_id;
  if found then
    return jsonb_build_object('status', 'existing', 'playlist', to_jsonb(v_existing),
                              'usage', public._usage_json(v_uid, v_existing.collection));
  end if;

  -- De-duplicate while preserving the caller's order.
  select array_agg(x order by o) into v_ids
    from (select x, min(o) as o from unnest(p_soundmark_ids) with ordinality as t(x, o) group by x) s;
  if v_ids is null or cardinality(v_ids) = 0 then
    return jsonb_build_object('status', 'empty');
  end if;
  if cardinality(v_ids) > 500 then raise exception 'too_many_soundmarks' using errcode = '22023'; end if;

  select count(*) into v_valid from public.soundmarks
   where user_id = v_uid and collection = p_collection and id = any (v_ids);
  if v_valid <> cardinality(v_ids) then
    raise exception 'invalid_soundmarks' using errcode = '22023';
  end if;

  select coalesce((select premium_demo from public.prototype_settings where user_id = v_uid), false) into v_premium;
  if not v_premium and v_count >= 3 then
    return jsonb_build_object('status', 'limit_reached', 'usage', public._usage_json(v_uid, p_collection));
  end if;

  insert into public.memory_playlists (user_id, collection, title, preset, criteria, soundmark_ids, request_id, tier)
  values (v_uid, p_collection, left(coalesce(nullif(btrim(p_title), ''), 'Memory Playlist'), 80), p_preset,
          coalesce(p_criteria, '{}'::jsonb), v_ids, p_request_id,
          case when v_premium then 'premium_demo' else 'free' end)
  returning * into v_new;

  update public.monthly_usage set generation_count = generation_count + 1
   where user_id = v_uid and collection = p_collection and month_key = v_month;

  return jsonb_build_object('status', 'created', 'playlist', to_jsonb(v_new),
                            'usage', public._usage_json(v_uid, p_collection));
end $$;

create or replace function public.set_premium_demo(p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  if p_enabled and not (select premium_demo_allowed from public.prototype_config where id) then
    raise exception 'premium_demo_disabled' using errcode = '42501';
  end if;
  insert into public.prototype_settings (user_id, premium_demo) values (v_uid, p_enabled)
  on conflict (user_id) do update set premium_demo = excluded.premium_demo, updated_at = now();
  return jsonb_build_object('premiumDemo', p_enabled);
end $$;

-- Internal: replace the caller's sample collection with the provided fixtures (always forced to sample provenance).
create or replace function public._replace_sample(p_uid uuid, p_fixtures jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_fixtures) <> 'array' or jsonb_array_length(p_fixtures) > 100 then
    raise exception 'invalid_fixtures' using errcode = '22023';
  end if;
  delete from public.memory_playlists where user_id = p_uid and collection = 'sample';
  delete from public.monthly_usage where user_id = p_uid and collection = 'sample';
  delete from public.soundmarks where user_id = p_uid and collection = 'sample';
  insert into public.soundmarks (
    user_id, client_request_id, collection, capture_source, app_mode, title, artist, album,
    captured_at, timezone, lat, lng, accuracy_m, location_source, place_label, emotion, note)
  select p_uid, f.client_request_id, 'sample', 'sample', 'live', f.title, f.artist, f.album,
         f.captured_at, coalesce(f.timezone, 'Asia/Seoul'), f.lat, f.lng, f.accuracy_m, f.location_source,
         f.place_label, f.emotion, f.note
    from jsonb_to_recordset(p_fixtures) as f(
      client_request_id text, title text, artist text, album text, captured_at timestamptz, timezone text,
      lat double precision, lng double precision, accuracy_m real, location_source text, place_label text,
      emotion text, note text);
  insert into public.prototype_settings (user_id, sample_seeded) values (p_uid, true)
  on conflict (user_id) do update set sample_seeded = true, updated_at = now();
end $$;

create or replace function public.seed_sample_collection(p_fixtures jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  -- Serialize concurrent first-open seeding for this user.
  insert into public.prototype_settings (user_id) values (v_uid) on conflict do nothing;
  perform 1 from public.prototype_settings where user_id = v_uid for update;
  if (select sample_seeded from public.prototype_settings where user_id = v_uid) then return false; end if;
  perform public._replace_sample(v_uid, p_fixtures);
  return true;
end $$;

create or replace function public.reset_sample_collection(p_fixtures jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  if not (select test_tools_allowed from public.prototype_config where id) then
    raise exception 'test_tools_disabled' using errcode = '42501';
  end if;
  perform public._replace_sample(v_uid, p_fixtures);
end $$;

create or replace function public.set_sample_usage_to_limit() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_month text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
begin
  if not (select test_tools_allowed from public.prototype_config where id) then
    raise exception 'test_tools_disabled' using errcode = '42501';
  end if;
  insert into public.monthly_usage (user_id, collection, month_key, generation_count)
  values (v_uid, 'sample', v_month, 3)
  on conflict (user_id, collection, month_key) do update set generation_count = greatest(public.monthly_usage.generation_count, 3);
  return public._usage_json(v_uid, 'sample');
end $$;

-- Called by the server route before each paid AudD request. Counts attempts per study day.
create or replace function public.consume_recognition_quota(p_cap integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_day text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  v_cap integer := least(greatest(coalesce(p_cap, 40), 1), 1000);
  v_count integer;
begin
  insert into public.recognition_usage (user_id, day_key, request_count) values (v_uid, v_day, 0)
  on conflict do nothing;
  select request_count into v_count from public.recognition_usage where user_id = v_uid and day_key = v_day for update;
  if v_count >= v_cap then
    return jsonb_build_object('allowed', false, 'count', v_count, 'cap', v_cap);
  end if;
  update public.recognition_usage set request_count = request_count + 1 where user_id = v_uid and day_key = v_day;
  return jsonb_build_object('allowed', true, 'count', v_count + 1, 'cap', v_cap);
end $$;

-- Function privileges: internal helpers are not callable by clients.
revoke all on function public._require_uid() from public, anon, authenticated;
revoke all on function public._usage_json(uuid, text) from public, anon, authenticated;
revoke all on function public._replace_sample(uuid, jsonb) from public, anon, authenticated;

revoke all on function public.get_usage(text) from public, anon;
revoke all on function public.create_memory_playlist(text, text, text, text, jsonb, uuid[]) from public, anon;
revoke all on function public.set_premium_demo(boolean) from public, anon;
revoke all on function public.seed_sample_collection(jsonb) from public, anon;
revoke all on function public.reset_sample_collection(jsonb) from public, anon;
revoke all on function public.set_sample_usage_to_limit() from public, anon;
revoke all on function public.consume_recognition_quota(integer) from public, anon;

grant execute on function public.get_usage(text) to authenticated;
grant execute on function public.create_memory_playlist(text, text, text, text, jsonb, uuid[]) to authenticated;
grant execute on function public.set_premium_demo(boolean) to authenticated;
grant execute on function public.seed_sample_collection(jsonb) to authenticated;
grant execute on function public.reset_sample_collection(jsonb) to authenticated;
grant execute on function public.set_sample_usage_to_limit() to authenticated;
grant execute on function public.consume_recognition_quota(integer) to authenticated;
