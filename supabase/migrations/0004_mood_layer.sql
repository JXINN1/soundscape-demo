-- Soundscape mood layer (design handoff: soundscape-mood-kit/HANDOFF.md)
--
-- Feelings become: sad · anger · romantic · happy · nostalgic · excited  (+ "unspecified" = NULL).
-- ADDITIVE and re-runnable. Existing rows are NOT rewritten: legacy values ('calm', 'bittersweet') stay stored
-- exactly as they were and are displayed as "unspecified" by the app. New writes may use the new feelings.

-- 1) Column checks: allow the new feelings, keep accepting the legacy ones so old rows stay valid.
alter table public.soundmarks drop constraint if exists soundmarks_emotion_check;
alter table public.soundmarks add constraint soundmarks_emotion_check
  check (emotion in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited', 'calm', 'bittersweet'));

alter table public.drops drop constraint if exists drops_emotion_check;
alter table public.drops add constraint drops_emotion_check
  check (emotion in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited', 'calm', 'bittersweet'));

alter table public.pickups drop constraint if exists pickups_emotion_check;
alter table public.pickups add constraint pickups_emotion_check
  check (emotion in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited', 'calm', 'bittersweet'));

-- 2) pick_up_drop validates its feeling argument explicitly. Rewrite only that list in the existing function
--    (same signature, body otherwise unchanged; grants are kept by CREATE OR REPLACE).
do $mood$
declare
  v_def text;
  v_old text := $q$not in ('calm', 'happy', 'sad', 'excited', 'nostalgic', 'bittersweet')$q$;
  v_new text := $q$not in ('sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited')$q$;
begin
  select pg_get_functiondef('public.pick_up_drop(text, uuid, integer[], text, text)'::regprocedure) into v_def;
  if position(v_old in v_def) > 0 then
    execute replace(v_def, v_old, v_new);
  end if;
end
$mood$;
