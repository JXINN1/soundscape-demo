-- Soundscape — Contributor ranking (calendar week / month / year, Asia/Seoul).
--
-- ADDITIVE and re-runnable: three new functions, no table or row is changed, nothing existing is replaced.
--
-- 1 Contribution Point = one valid pickup of a listener's community Drop by ANOTHER registered listener:
--   one per (collector, Drop) — pickup_facts already holds one row per (collector, Drop, song), so repeat saves
--   and the other songs of the same Drop add nothing; self-pickups, guest (anonymous) sessions and curated
--   starter songs never count. No minimum: a contributor appears with their first point.
-- Contributors are shown only by their opaque public handle (contributor_handles) and latest public alias.
-- Credits for the top three of a closed period are reported as PENDING for the signed-in listener (settlement and
-- redemption are not enabled in this release). Existing recognition limits and budgets are untouched.

create or replace function public._contributor_period(p_period text, p_at timestamptz, out p_start timestamptz, out p_end timestamptz)
language sql stable set search_path = '' as $$
  select (date_trunc(u, p_at at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'),
         ((date_trunc(u, p_at at time zone 'Asia/Seoul') + ('1 ' || u)::interval) at time zone 'Asia/Seoul')
    from (select case p_period when 'week' then 'week' when 'month' then 'month' else 'year' end as u) x
$$;

-- points per contributor in [p_start, p_end)
create or replace function public._contributor_points(p_field_key text, p_start timestamptz, p_end timestamptz)
returns table (user_id uuid, points bigint, pickups bigint, collectors bigint, last_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select d.user_id,
         count(distinct (f.user_id, f.drop_id)) as points,
         count(*) as pickups,
         count(distinct f.user_id) as collectors,
         max(f.first_at) as last_at
    from public.pickup_facts f
    join public.drops d on d.id = f.drop_id
    join public.places p on p.id = d.place_id
    join auth.users u on u.id = f.user_id
   where f.content_source = 'community' and d.content_source = 'community' and d.user_id is not null
     and f.user_id <> d.user_id
     and p.field_key = p_field_key
     and f.first_at >= p_start and f.first_at < p_end
     and coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false) = false
   group by d.user_id
$$;

create or replace function public.field_contributor_board(p_field_key text, p_period text default 'week', p_at timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_at timestamptz := coalesce(p_at, now());
  v_start timestamptz; v_end timestamptz;
  v_pstart timestamptz; v_pend timestamptz;
  v_me uuid := auth.uid();
  v_rows jsonb; v_prev jsonb; v_me_row jsonb; v_rewards jsonb := '[]'::jsonb;
  v_kind text; v_n integer; v_i integer; v_s timestamptz; v_e timestamptz; v_rank integer; v_table integer[];
begin
  if p_period not in ('week', 'month', 'year') then raise exception 'invalid_period: %', p_period; end if;
  select x.p_start, x.p_end into v_start, v_end from public._contributor_period(p_period, v_at) x;
  select x.p_start, x.p_end into v_pstart, v_pend from public._contributor_period(p_period, v_start - interval '1 second') x;

  -- current period, ranked: points ↓, collectors ↓, reached first ↑, handle
  with pts as (select * from public._contributor_points(p_field_key, v_start, v_end)),
  ranked as (
    select pts.*, h.public_id,
           row_number() over (order by pts.points desc, pts.collectors desc, pts.last_at asc, h.public_id) as rk
      from pts join public.contributor_handles h on h.user_id = pts.user_id)
  select coalesce(jsonb_agg(public._contributor_row(r.user_id, r.public_id, r.rk::integer, r.points, r.pickups, r.collectors, p_field_key, v_start, v_end)
                            order by r.rk), '[]'::jsonb),
         (select public._contributor_row(r2.user_id, r2.public_id, r2.rk::integer, r2.points, r2.pickups, r2.collectors, p_field_key, v_start, v_end)
            from ranked r2 where r2.user_id = v_me)
    into v_rows, v_me_row
    from (select * from ranked where rk <= 50) r;

  if v_me is not null and v_me_row is null then
    -- signed in but no points yet this period: still show their line (rank null)
    select public._contributor_row(v_me, coalesce(h.public_id, ''), null, 0, 0, 0, p_field_key, v_start, v_end)
      into v_me_row from (select 1) one left join public.contributor_handles h on h.user_id = v_me;
  end if;
  if v_me_row is not null then v_me_row := v_me_row || jsonb_build_object('isMe', true); end if;

  -- previous period's top three
  with pts as (select * from public._contributor_points(p_field_key, v_pstart, v_pend)),
  ranked as (
    select pts.*, h.public_id,
           row_number() over (order by pts.points desc, pts.collectors desc, pts.last_at asc, h.public_id) as rk
      from pts join public.contributor_handles h on h.user_id = pts.user_id)
  select coalesce(jsonb_agg(public._contributor_row(r.user_id, r.public_id, r.rk::integer, r.points, r.pickups, r.collectors, p_field_key, v_pstart, v_pend)
                            order by r.rk), '[]'::jsonb)
    into v_prev from ranked r where r.rk <= 3;

  -- the listener's earned credits in recently closed periods (pending: no settlement in this release)
  if v_me is not null then
    foreach v_kind in array array['week', 'month', 'year'] loop
      v_n := case v_kind when 'week' then 8 when 'month' then 6 else 2 end;
      v_table := case v_kind when 'week' then array[10, 5, 3] when 'month' then array[30, 20, 10] else array[100, 60, 30] end;
      select x.p_start into v_s from public._contributor_period(v_kind, v_at) x;
      for v_i in 1..v_n loop
        select x.p_start, x.p_end into v_s, v_e from public._contributor_period(v_kind, v_s - interval '1 second') x;
        select q.rk into v_rank from (
          select pts.user_id, row_number() over (order by pts.points desc, pts.collectors desc, pts.last_at asc, h.public_id) as rk
            from public._contributor_points(p_field_key, v_s, v_e) pts join public.contributor_handles h on h.user_id = pts.user_id) q
         where q.user_id = v_me;
        if v_rank is not null and v_rank <= 3 then
          v_rewards := v_rewards || jsonb_build_object(
            'id', v_kind || ':' || to_char(v_s at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
            'at', v_e, 'kind', 'pending', 'credits', v_table[v_rank],
            'label', initcap(v_kind) || 'ly · ' || case v_rank when 1 then '1st' when 2 then '2nd' else '3rd' end || ' place');
        end if;
        v_rank := null;
      end loop;
    end loop;
  end if;

  return jsonb_build_object(
    'field', p_field_key, 'period', p_period, 'start', v_start, 'end', v_end, 'generatedAt', now(),
    'rows', v_rows, 'me', v_me_row, 'previousWinners', v_prev,
    'rewards', coalesce((select jsonb_agg(x order by x->>'at' desc) from jsonb_array_elements(v_rewards) x), '[]'::jsonb));
end $$;

-- one public line: handle, latest public alias, the period's Drops, the feeling of their public Drops
create or replace function public._contributor_row(
  p_user uuid, p_public_id text, p_rank integer, p_points bigint, p_pickups bigint, p_collectors bigint,
  p_field_key text, p_start timestamptz, p_end timestamptz)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rank', p_rank,
    'contributorId', p_public_id,
    'displayName', (select d.alias from public.drops d join public.places p on p.id = d.place_id
                     where d.user_id = p_user and p.field_key = p_field_key and d.content_source = 'community'
                       and d.alias is not null and public._drop_public_ok(d.id)
                     order by d.created_at desc limit 1),
    'points', p_points, 'pickupsReceived', p_pickups, 'collectors', p_collectors,
    'drops', (select count(*) from public.drops d join public.places p on p.id = d.place_id
               where d.user_id = p_user and p.field_key = p_field_key and d.content_source = 'community'
                 and d.created_at >= p_start and d.created_at < p_end),
    'emotion', (select d.emotion from public.drops d join public.places p on p.id = d.place_id
                 where d.user_id = p_user and p.field_key = p_field_key and d.content_source = 'community'
                   and d.emotion is not null and public._drop_public_ok(d.id)
                 group by d.emotion order by count(*) desc, max(d.created_at) desc limit 1))
$$;

revoke all on function public._contributor_points(text, timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public._contributor_row(uuid, text, integer, bigint, bigint, bigint, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.field_contributor_board(text, text, timestamptz) to anon, authenticated;
