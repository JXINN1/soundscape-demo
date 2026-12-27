-- Soundscape — Board names you choose, and the points breakdown on your own line.
--
-- ADDITIVE and re-runnable.
--   * contributor_handles.display_name: the name a listener chooses for the Top Contributors board. Before this,
--     the board showed the alias typed on their latest public Drop (still the fallback when no name is set).
--   * set_contributor_name(p_name): registered listeners set or clear their own board name (1–24 characters,
--     unique ignoring case). Login usernames are never published automatically.
--   * _contributor_row (same signature) now returns the chosen name first and "picked": songs the listener picked
--     up in the period (the +1 part of their points), so the board can show 2×Drops + 1×picked + 3×received.

alter table public.contributor_handles add column if not exists display_name text;

do $$ begin
  alter table public.contributor_handles add constraint contributor_handles_display_name_check
    check (display_name is null or (char_length(display_name) between 1 and 24 and display_name = btrim(display_name)));
exception when duplicate_object then null; end $$;

create unique index if not exists contributor_handles_display_name_key
  on public.contributor_handles (lower(display_name)) where display_name is not null;

create or replace function public.set_contributor_name(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from auth.users u where u.id = v_uid
              and coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false)) then
    raise exception 'account_required';
  end if;
  if v_name is not null and char_length(v_name) > 24 then raise exception 'name_too_long'; end if;
  if v_name is not null and exists (select 1 from public.contributor_handles h
                                     where lower(h.display_name) = lower(v_name) and h.user_id <> v_uid) then
    raise exception 'name_taken';
  end if;
  insert into public.contributor_handles (user_id, display_name) values (v_uid, v_name)
  on conflict (user_id) do update set display_name = excluded.display_name;
  return v_name;
end $$;

create or replace function public._contributor_row(
  p_user uuid, p_public_id text, p_rank integer, p_points bigint, p_pickups bigint, p_collectors bigint,
  p_field_key text, p_start timestamptz, p_end timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rank', p_rank,
    'contributorId', p_public_id,
    'displayName', coalesce(
      (select h.display_name from public.contributor_handles h where h.user_id = p_user),
      (select d.alias from public.drops d join public.places p on p.id = d.place_id
        where d.user_id = p_user and p.field_key = p_field_key and d.content_source = 'community'
          and d.alias is not null and public._drop_public_ok(d.id)
        order by d.created_at desc limit 1)),
    'points', p_points, 'pickupsReceived', p_pickups, 'collectors', p_collectors,
    'drops', (select count(*) from public.drops d join public.places p on p.id = d.place_id
               where d.user_id = p_user and p.field_key = p_field_key and d.content_source = 'community'
                 and d.status = 'published' and d.created_at >= p_start and d.created_at < p_end),
    -- the +1 part of the points: same rule as _contributor_points (0009)
    'picked', (select count(*) from public.pickup_facts f
                 join public.drops d on d.id = f.drop_id
                 join public.places p on p.id = d.place_id
                where f.user_id = p_user and p.field_key = p_field_key
                  and (d.user_id is null or d.user_id <> f.user_id)
                  and f.first_at >= p_start and f.first_at < p_end),
    'emotion', (select d.emotion from public.drops d join public.places p on p.id = d.place_id
                 where d.user_id = p_user and p.field_key = p_field_key and d.content_source = 'community'
                   and d.emotion is not null and public._drop_public_ok(d.id)
                 group by d.emotion order by count(*) desc, max(d.created_at) desc limit 1))
$$;

revoke all on function public._contributor_row(uuid, text, integer, bigint, bigint, bigint, text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.set_contributor_name(text) from public, anon;
grant execute on function public.set_contributor_name(text) to authenticated;
