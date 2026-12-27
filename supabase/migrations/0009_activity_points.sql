-- Soundscape — Activity points: every real contribution counts on the Top Contributors board.
--
-- ADDITIVE and re-runnable. Replaces public._contributor_points (same signature, used by the board and by credit
-- settlement) and public._settle_contributor_credits (new milestone thresholds), adds a trigger that gives every
-- listener a public contributor handle on their first pickup (before, only publishing a Drop created one), and
-- backfills handles for existing listeners.
--
-- Points in an Asia/Seoul period (registered accounts only; guests never earn and never give points):
--   +2  each community Drop you leave in the field (published)
--   +1  each song you pick up from someone else's Drop or a map song (once per song — pickup_facts is unique)
--   +3  each registered listener who picks up one of your Drops (once per listener per Drop)
-- Weekly milestones (credits at reset): 10 points → +1 C, 30 points → +2 C. Rank rewards unchanged.

create or replace function public._contributor_points(p_field_key text, p_start timestamptz, p_end timestamptz)
returns table (user_id uuid, points bigint, pickups bigint, collectors bigint, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with received as (
    select d.user_id as owner, f.user_id as collector, f.drop_id, min(f.first_at) as at
      from public.pickup_facts f
      join public.drops d on d.id = f.drop_id
      join public.places p on p.id = d.place_id
      join auth.users u on u.id = f.user_id
     where f.content_source = 'community' and d.content_source = 'community' and d.user_id is not null
       and f.user_id <> d.user_id and p.field_key = p_field_key
       and f.first_at >= p_start and f.first_at < p_end
       and coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false) = false
     group by d.user_id, f.user_id, f.drop_id
  ),
  made as (
    select f.user_id, f.first_at as at
      from public.pickup_facts f
      join public.drops d on d.id = f.drop_id
      join public.places p on p.id = d.place_id
     where p.field_key = p_field_key and (d.user_id is null or d.user_id <> f.user_id)
       and f.first_at >= p_start and f.first_at < p_end
  ),
  dropped as (
    select d.user_id, d.created_at as at
      from public.drops d join public.places p on p.id = d.place_id
     where d.content_source = 'community' and d.status = 'published' and d.user_id is not null
       and p.field_key = p_field_key and d.created_at >= p_start and d.created_at < p_end
  ),
  events as (
    select owner as user_id, 3 as pts, at from received
    union all select user_id, 1, at from made
    union all select user_id, 2, at from dropped
  )
  select e.user_id,
         sum(e.pts)::bigint as points,
         (select count(*) from received r where r.owner = e.user_id)::bigint as pickups,
         (select count(distinct r.collector) from received r where r.owner = e.user_id)::bigint as collectors,
         max(e.at) as last_at
    from events e
    join auth.users u on u.id = e.user_id
   where coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false) = false
   group by e.user_id
$$;

create or replace function public._settle_contributor_credits(p_field_key text, p_at timestamptz default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz := coalesce(p_at, now());
  v_kind text; v_n integer; v_i integer; v_s timestamptz; v_e timestamptz; v_table integer[];
  v_count integer := 0; v_add integer; v_key text; v_label text;
begin
  if p_at is null then
    -- at most one settlement per field every 5 minutes (period boundaries are days apart)
    insert into public.credit_settlements as s (field_key, settled_at) values (p_field_key, now())
    on conflict (field_key) do update set settled_at = now() where s.settled_at < now() - interval '5 minutes';
    get diagnostics v_add = row_count;
    if v_add = 0 then return 0; end if;
  end if;

  foreach v_kind in array array['week', 'month', 'year'] loop
    v_n := case v_kind when 'week' then 8 when 'month' then 6 else 2 end;
    v_table := case v_kind when 'week' then array[10, 5, 3] when 'month' then array[30, 20, 10] else array[100, 60, 30] end;
    select x.p_start into v_s from public._contributor_period(v_kind, v_at) x;
    for v_i in 1..v_n loop
      select x.p_start, x.p_end into v_s, v_e from public._contributor_period(v_kind, v_s - interval '1 second') x;
      v_key := p_field_key || ':' || v_kind || ':' || to_char(v_s at time zone 'Asia/Seoul', 'YYYY-MM-DD');
      v_label := public._period_label(v_kind, v_s);

      with ranked as (
        select pts.user_id, pts.points,
               row_number() over (order by pts.points desc, pts.collectors desc, pts.last_at asc, h.public_id) as rk
          from public._contributor_points(p_field_key, v_s, v_e) pts
          join public.contributor_handles h on h.user_id = pts.user_id)
      insert into public.credit_ledger (user_id, entry_key, kind, credits, label, created_at)
      select r.user_id, 'rank:' || v_key, 'rank', v_table[r.rk],
             initcap(v_kind) || 'ly · ' || case r.rk when 1 then '1st' when 2 then '2nd' else '3rd' end || ' place · ' || v_label, v_e
        from ranked r where r.rk <= 3
      on conflict (user_id, entry_key) do nothing;
      get diagnostics v_add = row_count; v_count := v_count + v_add;

      if v_kind = 'week' then
        insert into public.credit_ledger (user_id, entry_key, kind, credits, label, created_at)
        select pts.user_id, 'milestone:' || v_key || ':' || m.points, 'milestone', m.credits,
               'Weekly milestone · ' || m.points || ' points · ' || v_label, v_e
          from public._contributor_points(p_field_key, v_s, v_e) pts
          cross join (values (10, 1), (30, 2)) as m (points, credits)
         where pts.points >= m.points
        on conflict (user_id, entry_key) do nothing;
        get diagnostics v_add = row_count; v_count := v_count + v_add;
      end if;
    end loop;
  end loop;
  return v_count;
end $$;

-- every listener who picks up a song gets an opaque public handle (needed to appear on the board)
create or replace function public._ensure_contributor_handle() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.contributor_handles (user_id) values (new.user_id) on conflict do nothing;
  return new;
end $$;
drop trigger if exists pickup_facts_contributor_handle on public.pickup_facts;
create trigger pickup_facts_contributor_handle after insert on public.pickup_facts
  for each row execute function public._ensure_contributor_handle();
insert into public.contributor_handles (user_id) select distinct user_id from public.pickup_facts on conflict do nothing;

revoke all on function public._contributor_points(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public._settle_contributor_credits(text, timestamptz) from public, anon, authenticated;
revoke all on function public._ensure_contributor_handle() from public, anon, authenticated;
