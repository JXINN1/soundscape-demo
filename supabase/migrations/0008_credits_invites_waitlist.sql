-- Soundscape — Working credits (automatic settlement, redemption into bonus recognitions), invites, and the
-- keepsake / partner waitlist.
--
-- ADDITIVE and re-runnable. New tables (RLS on, no direct writes from clients) and functions; two existing
-- functions are replaced with compatible versions that keep every existing limit:
--   consume_recognition_quota_v2()  — same checks and order; when a listener's own daily/monthly cap is reached it may
--                                     spend one bonus recognition they redeemed. The beta's global monthly budget
--                                     still stops everyone (bonus never bypasses the real AudD budget).
--   recognition_status()            — same fields + bonusRemaining.
--
-- Credits (1 credit = 1 bonus song recognition):
--   * Rank rewards for each CLOSED Asia/Seoul period, top three by the 0007 board order:
--       weekly 10 / 5 / 3 · monthly 30 / 20 / 10 · yearly 100 / 60 / 30
--   * Weekly milestones for everyone: 3 points → +1, 10 points → +2 more.
--   * Invites: when an invited friend (new registered account) saves their first personal memory,
--     both get +2 (an inviter is rewarded for at most 10 friends).
-- Settlement is lazy and idempotent: my_credit_wallet() settles closed periods (unique entry keys, so concurrent or
-- repeated runs never pay twice). Guests (anonymous sessions) neither earn nor redeem. prototype_config.credits_enabled
-- pauses settlement and redemption without touching balances.
--
-- Waitlist: registered listeners can join the waitlist of a proposed keepsake (NFC tag, printed album) or partner
-- offer. No order, no payment, no address. Public counts only (never who); each listener sees their own position.

------------------------------------------------------------------------------
-- 1. Configuration
------------------------------------------------------------------------------

alter table public.prototype_config add column if not exists credits_enabled boolean not null default true;
alter table public.prototype_config add column if not exists invite_reward_credits integer not null default 2;
alter table public.prototype_config add column if not exists invite_max_rewarded integer not null default 10;

------------------------------------------------------------------------------
-- 2. Tables (owner-only reads; every write goes through the functions below)
------------------------------------------------------------------------------

create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_key text not null check (char_length(entry_key) between 3 and 120),
  kind text not null check (kind in ('rank', 'milestone', 'invite', 'redeem')),
  credits integer not null check (credits <> 0 and credits between -100 and 200),
  label text not null check (char_length(label) between 1 and 120),
  created_at timestamptz not null default now(),
  unique (user_id, entry_key)
);
create index if not exists credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);

create table if not exists public.recognition_bonus (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted integer not null default 0 check (granted >= 0),
  used integer not null default 0 check (used >= 0),
  updated_at timestamptz not null default now(),
  check (used <= granted)
);

create table if not exists public.credit_settlements (
  field_key text primary key,
  settled_at timestamptz not null default now()
);

create table if not exists public.invite_codes (
  user_id uuid primary key references auth.users (id) on delete cascade,
  code text not null unique check (code ~ '^[a-z0-9]{8}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.referrals (
  invitee uuid primary key references auth.users (id) on delete cascade,
  inviter uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz,
  check (invitee <> inviter)
);
create index if not exists referrals_inviter_idx on public.referrals (inviter);

alter table public.credit_ledger enable row level security;
alter table public.recognition_bonus enable row level security;
alter table public.credit_settlements enable row level security;
alter table public.invite_codes enable row level security;
alter table public.referrals enable row level security;
revoke all on public.credit_ledger, public.recognition_bonus, public.credit_settlements, public.invite_codes, public.referrals from anon, authenticated;
grant select on public.credit_ledger to authenticated;
drop policy if exists credit_ledger_own_read on public.credit_ledger;
create policy credit_ledger_own_read on public.credit_ledger for select to authenticated using (user_id = auth.uid());

------------------------------------------------------------------------------
-- 3. Helpers
------------------------------------------------------------------------------

create or replace function public._is_registered(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users u where u.id = p_uid and coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false) = false)
$$;

create or replace function public._period_label(p_kind text, p_start timestamptz) returns text
language sql stable set search_path = '' as $$
  select case p_kind
    when 'week' then 'week of ' || to_char(p_start at time zone 'Asia/Seoul', 'Mon FMDD')
    when 'month' then to_char(p_start at time zone 'Asia/Seoul', 'FMMonth YYYY')
    else to_char(p_start at time zone 'Asia/Seoul', 'YYYY') end
$$;

-- Pays rank rewards and weekly milestones for recently closed periods. Idempotent (unique entry keys).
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
          cross join (values (3, 1), (10, 2)) as m (points, credits)
         where pts.points >= m.points
        on conflict (user_id, entry_key) do nothing;
        get diagnostics v_add = row_count; v_count := v_count + v_add;
      end if;
    end loop;
  end loop;
  return v_count;
end $$;

-- Rewards invites whose friend has saved a first personal memory (for both sides, once).
create or replace function public._claim_invite_rewards(p_uid uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_cfg public.prototype_config;
  r record; v_done integer; v_count integer := 0;
begin
  select * into v_cfg from public.prototype_config where id;
  for r in
    select f.invitee, f.inviter from public.referrals f
     where (f.invitee = p_uid or f.inviter = p_uid) and f.rewarded_at is null
       and exists (select 1 from public.soundmarks s where s.user_id = f.invitee and s.collection = 'personal')
     for update of f skip locked
  loop
    insert into public.credit_ledger (user_id, entry_key, kind, credits, label)
    values (r.invitee, 'invite:welcome', 'invite', v_cfg.invite_reward_credits, 'Welcome bonus · joined with a friend''s invite')
    on conflict (user_id, entry_key) do nothing;
    select count(*) into v_done from public.referrals where inviter = r.inviter and rewarded_at is not null;
    if v_done < v_cfg.invite_max_rewarded then
      insert into public.credit_ledger (user_id, entry_key, kind, credits, label)
      values (r.inviter, 'invite:' || r.invitee::text, 'invite', v_cfg.invite_reward_credits, 'Invite · a friend saved their first memory')
      on conflict (user_id, entry_key) do nothing;
    end if;
    update public.referrals set rewarded_at = now() where invitee = r.invitee;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create or replace function public._wallet_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'balance', coalesce((select sum(l.credits) from public.credit_ledger l where l.user_id = p_uid), 0),
    'history', coalesce((select jsonb_agg(jsonb_build_object(
                  'id', l.id, 'at', l.created_at, 'kind', case when l.credits < 0 then 'redeemed' else 'earned' end,
                  'source', l.kind, 'credits', l.credits, 'label', l.label) order by l.created_at desc, l.id)
                from (select * from public.credit_ledger where user_id = p_uid order by created_at desc, id limit 40) l), '[]'::jsonb),
    'bonusRemaining', coalesce((select b.granted - b.used from public.recognition_bonus b where b.user_id = p_uid), 0),
    'settlement', case when (select c.credits_enabled from public.prototype_config c where c.id) then 'live' else 'paused' end,
    'registered', public._is_registered(p_uid))
$$;

------------------------------------------------------------------------------
-- 4. Public functions
------------------------------------------------------------------------------

-- The signed-in listener's wallet; settles closed periods and invite rewards first.
create or replace function public.my_credit_wallet(p_field_key text default 'kaist') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  if public._is_registered(v_uid) and (select credits_enabled from public.prototype_config where id) then
    perform public._settle_contributor_credits(p_field_key);
    perform public._claim_invite_rewards(v_uid);
  end if;
  return public._wallet_json(v_uid);
end $$;

-- Spend credits for bonus recognitions (1 credit = 1). Retrying with the same request id changes nothing.
create or replace function public.redeem_credits(p_credits integer, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_bal integer; v_new integer;
begin
  if not public._is_registered(v_uid) then raise exception 'not_registered' using errcode = '42501'; end if;
  if not (select credits_enabled from public.prototype_config where id) then raise exception 'credits_paused' using errcode = '22023'; end if;
  if p_credits is null or p_credits not in (1, 3, 5, 10) then raise exception 'invalid_amount' using errcode = '22023'; end if;
  if p_request_id is null then raise exception 'invalid_request_id' using errcode = '22023'; end if;
  insert into public.recognition_bonus (user_id) values (v_uid) on conflict do nothing;
  perform 1 from public.recognition_bonus where user_id = v_uid for update; -- one redemption at a time per listener
  if exists (select 1 from public.credit_ledger where user_id = v_uid and entry_key = 'redeem:' || p_request_id::text) then
    return public._wallet_json(v_uid);
  end if;
  select coalesce(sum(credits), 0) into v_bal from public.credit_ledger where user_id = v_uid;
  if v_bal < p_credits then raise exception 'insufficient_credits' using errcode = '22023'; end if;
  insert into public.credit_ledger (user_id, entry_key, kind, credits, label)
  values (v_uid, 'redeem:' || p_request_id::text, 'redeem', -p_credits,
          p_credits || case when p_credits = 1 then ' bonus recognition' else ' bonus recognitions' end);
  get diagnostics v_new = row_count;
  if v_new > 0 then
    update public.recognition_bonus set granted = granted + p_credits, updated_at = now() where user_id = v_uid;
  end if;
  return public._wallet_json(v_uid);
end $$;

-- My invite code (created on first use).
create or replace function public.my_invite_code() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_code text; v_try integer := 0;
begin
  if not public._is_registered(v_uid) then raise exception 'not_registered' using errcode = '42501'; end if;
  select code into v_code from public.invite_codes where user_id = v_uid;
  while v_code is null and v_try < 5 loop
    begin
      insert into public.invite_codes (user_id, code) values (v_uid, substr(md5(gen_random_uuid()::text), 1, 8))
      on conflict (user_id) do nothing;
    exception when unique_violation then null; -- code collision: try another
    end;
    select code into v_code from public.invite_codes where user_id = v_uid;
    v_try := v_try + 1;
  end loop;
  return jsonb_build_object(
    'code', v_code,
    'joined', (select count(*) from public.referrals where inviter = v_uid),
    'rewarded', (select count(*) from public.referrals where inviter = v_uid and rewarded_at is not null),
    'rewardCredits', (select invite_reward_credits from public.prototype_config where id),
    'maxRewarded', (select invite_max_rewarded from public.prototype_config where id));
end $$;

-- A new listener accepts a friend's invite (once; only within 14 days of creating their account).
create or replace function public.accept_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_inviter uuid; v_created timestamptz;
begin
  if not public._is_registered(v_uid) then raise exception 'not_registered' using errcode = '42501'; end if;
  select user_id into v_inviter from public.invite_codes where code = lower(trim(coalesce(p_code, '')));
  if v_inviter is null then return jsonb_build_object('status', 'unknown_code'); end if;
  if v_inviter = v_uid then return jsonb_build_object('status', 'own_code'); end if;
  if exists (select 1 from public.referrals where invitee = v_uid) then return jsonb_build_object('status', 'already_invited'); end if;
  select (to_jsonb(u) ->> 'created_at')::timestamptz into v_created from auth.users u where u.id = v_uid;
  if v_created is not null and v_created < now() - interval '14 days' then return jsonb_build_object('status', 'not_new'); end if;
  insert into public.referrals (invitee, inviter) values (v_uid, v_inviter) on conflict do nothing;
  perform public._claim_invite_rewards(v_uid);
  return jsonb_build_object('status', 'accepted',
    'rewarded', (select rewarded_at is not null from public.referrals where invitee = v_uid));
end $$;

-- My community Drops with the points they earned this period and in total (own data only).
create or replace function public.my_contributor_drops(p_field_key text, p_period text default 'week') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid(); v_start timestamptz; v_end timestamptz;
begin
  if p_period not in ('week', 'month', 'year') then raise exception 'invalid_period: %', p_period; end if;
  select x.p_start, x.p_end into v_start, v_end from public._contributor_period(p_period, now()) x;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'dropId', q.id, 'title', q.title, 'placeName', q.place_name, 'emotion', q.emotion, 'createdAt', q.created_at,
             'status', q.status, 'periodPoints', q.period_points, 'totalPoints', q.total_points)
           order by q.period_points desc, q.total_points desc, q.created_at desc)
      from (
        select d.id, d.title, p.name as place_name, d.emotion, d.created_at, d.status,
               (select count(distinct f.user_id) from public.pickup_facts f join auth.users u on u.id = f.user_id
                 where f.drop_id = d.id and f.user_id <> d.user_id and f.content_source = 'community'
                   and coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false) = false
                   and f.first_at >= v_start and f.first_at < v_end) as period_points,
               (select count(distinct f.user_id) from public.pickup_facts f join auth.users u on u.id = f.user_id
                 where f.drop_id = d.id and f.user_id <> d.user_id and f.content_source = 'community'
                   and coalesce((to_jsonb(u) ->> 'is_anonymous')::boolean, false) = false) as total_points
          from public.drops d join public.places p on p.id = d.place_id
         where d.user_id = v_uid and d.content_source = 'community' and p.field_key = p_field_key
         order by d.created_at desc limit 30) q), '[]'::jsonb);
end $$;

------------------------------------------------------------------------------
-- 5. Recognition budget: bonus recognitions after the listener's own caps (global budget still applies)
------------------------------------------------------------------------------

create or replace function public.consume_recognition_quota_v2() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := public._require_uid();
  v_cfg public.prototype_config;
  v_day text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  v_month text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
  v_daily integer; v_monthly integer; v_global integer; v_last timestamptz;
  v_reason text := null; v_bonus integer := 0; v_use_bonus boolean := false;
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
  if v_monthly >= v_cfg.recognition_user_monthly_cap then v_reason := 'user_monthly';
  elsif v_daily >= v_cfg.recognition_user_daily_cap then v_reason := 'user_daily';
  end if;
  if v_reason is not null then
    select b.granted - b.used into v_bonus from public.recognition_bonus b where b.user_id = v_uid for update;
    if coalesce(v_bonus, 0) <= 0 then
      return jsonb_build_object('allowed', false, 'reason', v_reason,
        'cap', case v_reason when 'user_monthly' then v_cfg.recognition_user_monthly_cap else v_cfg.recognition_user_daily_cap end);
    end if;
    v_use_bonus := true;
  end if;
  if v_last is not null and v_last > now() - make_interval(secs => v_cfg.recognition_min_interval_seconds) then
    return jsonb_build_object('allowed', false, 'reason', 'too_soon');
  end if;

  update public.recognition_global set request_count = request_count + 1 where month_key = v_month;
  update public.recognition_usage set request_count = request_count + 1, last_request_at = now() where user_id = v_uid and day_key = v_day;
  update public.recognition_monthly set request_count = request_count + 1 where user_id = v_uid and month_key = v_month;
  if v_use_bonus then
    update public.recognition_bonus set used = used + 1, updated_at = now() where user_id = v_uid;
  end if;
  return jsonb_build_object('allowed', true, 'reason', null, 'bonusUsed', v_use_bonus,
    'bonusRemaining', case when v_use_bonus then v_bonus - 1 else coalesce((select b.granted - b.used from public.recognition_bonus b where b.user_id = v_uid), 0) end,
    'monthlyRemaining', greatest(v_cfg.recognition_user_monthly_cap - v_monthly - 1, 0),
    'dailyRemaining', greatest(v_cfg.recognition_user_daily_cap - v_daily - 1, 0));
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
       where month_key = to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM')), 0) < c.recognition_global_monthly_budget,
    'bonusRemaining', coalesce((select b.granted - b.used from public.recognition_bonus b where b.user_id = public._require_uid()), 0))
  from public.prototype_config c where c.id
$$;


------------------------------------------------------------------------------
-- 6. Keepsake & partner waitlist (no orders, no payments)
------------------------------------------------------------------------------

create table if not exists public.waitlist_entries (
  user_id uuid not null references auth.users (id) on delete cascade,
  product text not null check (product in ('nfc_tag', 'printed_album', 'partner_featured', 'partner_insights', 'campus_event')),
  note text check (note is null or char_length(note) <= 200),
  spec jsonb not null default '{}'::jsonb check (jsonb_typeof(spec) = 'object' and pg_column_size(spec) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, product)
);
alter table public.waitlist_entries enable row level security;
revoke all on public.waitlist_entries from anon, authenticated;

create or replace function public.waitlist_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(w.product, w.n) from (
                select product, count(*) as n from public.waitlist_entries group by product) w), '{}'::jsonb),
    'mine', coalesce((select jsonb_object_agg(m.product, jsonb_build_object('position', m.pos, 'since', m.created_at)) from (
                select e.product, e.user_id, e.created_at,
                       row_number() over (partition by e.product order by e.created_at, e.user_id) as pos
                  from public.waitlist_entries e) m
               where m.user_id = auth.uid()), '{}'::jsonb))
$$;

create or replace function public.join_waitlist(p_product text, p_note text default null, p_spec jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  if not public._is_registered(v_uid) then raise exception 'not_registered' using errcode = '42501'; end if;
  insert into public.waitlist_entries (user_id, product, note, spec)
  values (v_uid, p_product, nullif(trim(coalesce(p_note, '')), ''), coalesce(p_spec, '{}'::jsonb))
  on conflict (user_id, product) do update set note = excluded.note, spec = excluded.spec, updated_at = now();
  return public.waitlist_state();
end $$;

create or replace function public.leave_waitlist(p_product text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := public._require_uid();
begin
  delete from public.waitlist_entries where user_id = v_uid and product = p_product;
  return public.waitlist_state();
end $$;

------------------------------------------------------------------------------
-- 7. Privileges
------------------------------------------------------------------------------

revoke all on function public._is_registered(uuid) from public, anon, authenticated;
revoke all on function public._settle_contributor_credits(text, timestamptz) from public, anon, authenticated;
revoke all on function public._claim_invite_rewards(uuid) from public, anon, authenticated;
revoke all on function public._wallet_json(uuid) from public, anon, authenticated;
revoke all on function public.my_credit_wallet(text) from public, anon;
revoke all on function public.redeem_credits(integer, uuid) from public, anon;
revoke all on function public.my_invite_code() from public, anon;
revoke all on function public.accept_invite(text) from public, anon;
revoke all on function public.my_contributor_drops(text, text) from public, anon;
grant execute on function public.my_credit_wallet(text) to authenticated;
grant execute on function public.redeem_credits(integer, uuid) to authenticated;
grant execute on function public.my_invite_code() to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.my_contributor_drops(text, text) to authenticated;
revoke all on function public.join_waitlist(text, text, jsonb) from public, anon;
revoke all on function public.leave_waitlist(text) from public, anon;
grant execute on function public.waitlist_state() to anon, authenticated;
grant execute on function public.join_waitlist(text, text, jsonb) to authenticated;
grant execute on function public.leave_waitlist(text) to authenticated;
-- consume_recognition_quota_v2 / recognition_status keep the grants from 0002 (create or replace preserves them)
