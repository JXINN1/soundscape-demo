-- Soundscape — clear TEST activity before the usability study opens (run once, in the Supabase SQL Editor).
--
-- KEEPS   the 55 Soundscape Picks (curated Drops + their songs), the 10 KAIST hubs, the field boundary,
--         app settings (prototype_config), the activity secret hash, AudD global quota counters, track aliases,
--         and every non-guest account (study ID accounts, your own login) — only their test data is removed
--         (an optional line below also removes the test ID accounts themselves).
-- REMOVES every listener's memories (Archive), public Drops, pickups, play/open events, reports, research events,
--         playlists, per-user usage counters, user-created places, and all guest (anonymous) accounts.
--
-- Photos are NOT stored in these tables: empty the `memory-photos` and `drop-photos` buckets in Storage yourself.
-- Everything runs in one transaction: if any line fails, nothing is changed. Safe to run again (it just finds 0).
-- The last result shows what is left — expect curated_drops = 55 and every other count = 0.

begin;

-- private memories first: a picked-up memory must keep its pickup, so memories go before pickups
delete from public.pickup_facts;
delete from public.soundmarks;       -- pickup_items cascade
delete from public.memory_playlists;

-- activity on any Drop (curated ones included): plays/opens, pickups, reports
delete from public.listen_events;
delete from public.pickups;
delete from public.reports;

-- every listener-made Drop (drop_items cascade); curated Picks stay
delete from public.drops where content_source is distinct from 'curated';
update public.drops set report_count = 0 where content_source = 'curated' and report_count <> 0;

-- per-user records
delete from public.research_events;
delete from public.monthly_usage;

-- places that listeners created (catalog hubs stay)
delete from public.places p
where p.kind = 'user'
  and not exists (select 1 from public.drops d where d.place_id = p.id);

-- guest sessions (their handles, settings and quota rows cascade)
delete from auth.users where is_anonymous;

-- OPTIONAL — also remove the study ACCOUNTS created while testing (ID + password accounts). Their data is already
-- gone above; this frees the IDs. Remove the two leading dashes to run it. Replace the domain if you changed
-- NEXT_PUBLIC_ACCOUNT_EMAIL_DOMAIN.
-- delete from auth.users where email like '%@accounts.soundscape.app';

commit;

select
  (select count(*) from public.drops where content_source = 'curated')                    as curated_drops,
  (select count(*) from public.drops where content_source is distinct from 'curated')     as listener_drops,
  (select count(*) from public.pickups)                                                   as pickups,
  (select count(*) from public.pickup_facts)                                              as pickup_facts,
  (select count(*) from public.listen_events)                                             as listen_events,
  (select count(*) from public.soundmarks)                                                as memories,
  (select count(*) from auth.users where is_anonymous)                                    as guest_accounts;
