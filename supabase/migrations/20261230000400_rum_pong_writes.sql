create function jingle.roster_for_intro(room_id uuid)
returns uuid[] language sql stable set search_path = '' as $$
  select coalesce(array_agg(id order by created_at, id), '{}'::uuid[])
  from jingle.players where tournament_id = room_id and status = 'active';
$$;

create function jingle.following_game(room_id uuid, ordinal smallint)
returns uuid language sql stable set search_path = '' as $$
  select id from jingle.games g
  where g.tournament_id = room_id and g.ordinal > $2 and g.status = 'pending'
  order by g.ordinal limit 1;
$$;

create function jingle.playback_done(room jingle.tournaments, game jingle.games)
returns boolean language sql stable set search_path = '' as $$
  select statement_timestamp() >= room.stage_at + case
    when game.code = 'rum_pong' and game.status = 'intro' and room.last_result is null then interval '6 seconds'
    when game.status = 'completed' and (room.last_result->>'game_id')::uuid = game.id then interval '5 seconds'
    when game.id is distinct from (room.last_result->>'game_id')::uuid and exists (
      select 1 from jingle.games g where g.tournament_id = room.id
        and g.id = (room.last_result->>'game_id')::uuid
        and (g.result->>'confirmed_at')::timestamptz = room.stage_at
    ) then interval '10 seconds'
    else interval '0 seconds'
  end;
$$;

create function jingle.rum_draw(room_id uuid, candidates uuid[])
returns jsonb language sql volatile set search_path = '' as $$
  with shuffled as (
    select id, row_number() over (order by random()) as position
    from jingle.players where tournament_id = room_id and id = any(candidates) and status = 'active'
  )
  select jsonb_build_object('teams', jsonb_build_object(
    'A', coalesce(jsonb_agg(id order by position) filter (where position % 2 = 1), '[]'::jsonb),
    'B', coalesce(jsonb_agg(id order by position) filter (where position % 2 = 0), '[]'::jsonb)
  ), 'starts', case when random() < 0.5 then 'A' else 'B' end) from shuffled;
$$;

create function jingle.rum_progress(room jingle.tournaments, game jingle.games, request jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  action text := request->>'action';
  target uuid := (request->>'game_id')::uuid;
  setup jsonb;
  first_game uuid;
begin
  if action = 'start' then
    if room.phase <> 'lobby' then return 'wrong_phase'; end if;
    select id into first_game from jingle.games where tournament_id = room.id and ordinal = 1 and status = 'pending';
    if first_game is null then return 'wrong_phase'; end if;
    update jingle.games set status = 'intro', roster = jingle.roster_for_intro(room.id) where id = first_game;
    update jingle.tournaments set phase = 'running', current_game_id = first_game,
      stage_at = statement_timestamp() where id = room.id;
    return null;
  end if;

  if room.phase <> 'running' or game.id is null then return 'wrong_phase'; end if;

  case action
    when 'introduce' then
      if target is null or target is distinct from jingle.following_game(room.id, game.ordinal)
         or game.status not in ('completed','skipped') or not jingle.playback_done(room, game) then
        return 'wrong_phase';
      end if;
      update jingle.games set status = 'intro', roster = jingle.roster_for_intro(room.id) where id = target;
      update jingle.tournaments set current_game_id = target, stage_at = statement_timestamp() where id = room.id;
    when 'skip' then
      if target is distinct from game.id or game.status <> 'intro' or game.started_at is not null
         or not jingle.playback_done(room, game) then return 'wrong_phase'; end if;
      update jingle.games set status = 'skipped' where id = game.id;
      update jingle.tournaments set stage_at = statement_timestamp() where id = room.id;
    when 'start_team' then
      if target is distinct from game.id or game.code <> 'rum_pong' or game.status <> 'intro'
         or not jingle.playback_done(room, game) then return 'wrong_phase'; end if;
      setup := jingle.rum_draw(room.id, game.roster);
      if jsonb_array_length(setup #> '{teams,B}') = 0 then return 'not_eligible'; end if;
      update jingle.games set status = 'playing', state = setup, started_at = statement_timestamp(),
        roster = array(select item::uuid from jsonb_array_elements_text(
          (setup #> '{teams,A}') || (setup #> '{teams,B}')) item)
      where id = game.id;
      update jingle.tournaments set undo_open = false, stage_at = statement_timestamp() where id = room.id;
    when 'show_rules' then
      if game.status not in ('intro','playing','review') or not jingle.playback_done(room,game) then return 'wrong_phase'; end if;
      update jingle.tournaments set tv_rules_until = statement_timestamp() + interval '30 seconds' where id = room.id;
    when 'hide_rules' then
      update jingle.tournaments set tv_rules_until = null where id = room.id;
    else return 'invalid_input';
  end case;
  return null;
end;
$$;

create function jingle.rum_score(room jingle.tournaments, game jingle.games, request jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  action text := request->>'action';
  proposed jsonb := game.draft;
  excluded uuid[];
begin
  if room.phase <> 'running' or game.code is distinct from 'rum_pong'
     or game.id is distinct from (request->>'game_id')::uuid
     or game.status not in ('playing','review') then return 'wrong_phase'; end if;
  if action = 'rum_result' then
    if coalesce(request->>'winner','') not in ('A','B','draw') then return 'invalid_input'; end if;
    proposed := jsonb_build_object('type','team','winner',request->>'winner',
      'excluded',coalesce(proposed->'excluded','[]'::jsonb));
  elsif action = 'set_exclusions' then
    if proposed is null then return 'wrong_phase'; end if;
    if jsonb_typeof(request->'excluded') is distinct from 'array' then return 'invalid_input'; end if;
    if exists (select 1 from jsonb_array_elements(request->'excluded') item where jsonb_typeof(item) <> 'string') then
      return 'invalid_input';
    end if;
    excluded := array(select distinct item::uuid from jsonb_array_elements_text(request->'excluded') item order by 1);
    if not excluded <@ game.roster or cardinality(excluded) <> jsonb_array_length(request->'excluded') then
      return 'not_eligible';
    end if;
    proposed := jsonb_set(proposed,'{excluded}',to_jsonb(excluded));
  elsif action = 'undo_step' then
    if jsonb_array_length(game.undo_stack) = 0 then return 'wrong_phase'; end if;
    proposed := nullif(game.undo_stack->-1,'null'::jsonb);
    update jingle.games set draft = proposed, undo_stack = game.undo_stack - (-1),
      status = case when proposed is null then 'playing' else 'review' end where id = game.id;
    return null;
  else
    return 'invalid_input';
  end if;
  update jingle.games set draft = proposed, status = 'review',
    undo_stack = game.undo_stack || jsonb_build_array(game.draft) where id = game.id;
  return null;
end;
$$;

create function jingle.rum_standings(room_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  with active as (
    select p.id, coalesce((select sum(posting.delta)
      from jingle.visible_postings(room_id,p.id,false) posting),0) as balance
    from jingle.players p where p.tournament_id = room_id and p.status = 'active'
  ), ranked as (
    select id, balance, dense_rank() over (order by balance desc) as rank from active
  )
  select coalesce(jsonb_agg(jsonb_build_object('player_id',id,'balance',balance,'rank',rank)
    order by rank,id),'[]'::jsonb) from ranked;
$$;

create function jingle.rum_confirm(room jingle.tournaments, game jingle.games, request jsonb, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  settlement uuid := gen_random_uuid();
  posted_at timestamptz := statement_timestamp();
  before_rows jsonb;
  awards jsonb;
  winner text := game.draft->>'winner';
  previous_result jsonb;
begin
  if jsonb_typeof(request->'duel_id') <> 'null' then return 'invalid_input'; end if;
  if room.phase <> 'running' or game.code is distinct from 'rum_pong'
    or game.id is distinct from (request->>'game_id')::uuid or game.status <> 'review' or game.draft is null then
    return 'wrong_phase';
  end if;
  select g.result into previous_result from jingle.games g where g.tournament_id = room.id
    and g.id = (room.last_result->>'game_id')::uuid;
  before_rows := coalesce(previous_result->'after','[]'::jsonb);
  with eligible as (
    select p.id, case when winner = 'draw' then 20 else 40 end as reward
    from jingle.players p where p.tournament_id = room.id and p.id = any(game.roster)
      and not (game.draft->'excluded') ? p.id::text
      and (winner = 'draw' or (game.state->'teams'->winner) ? p.id::text)
  ), credited as (
    update jingle.players p set balance = p.balance + e.reward from eligible e
    where p.tournament_id = room.id and p.id = e.id returning p.id,p.balance,e.reward
  ), posted as (
    insert into jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after)
    select room.id,id,game.id,operation,settlement,'team_award',reward,balance from credited returning player_id,delta
  )
  select coalesce(jsonb_object_agg(player_id,delta),'{}'::jsonb) into awards from posted;
  update jingle.games set status = 'completed', completed_at = posted_at,
    result = jsonb_build_object('id',settlement,'outcome',game.draft,'confirmed_at',posted_at,
      'before',before_rows,'after',jingle.rum_standings(room.id),'awards',awards)
    where id = game.id;
  update jingle.tournaments set undo_open = true,
    last_result = jsonb_build_object('game_id',game.id,'duel_id',null,'result_id',settlement),
    current_game_id = coalesce((room.resume_after_correction->>'game_id')::uuid,game.id),
    resume_after_correction = null, stage_at = posted_at, tv_rules_until = null where id = room.id;
  return null;
end;
$$;

create function jingle.rum_reverse(room jingle.tournaments, game jingle.games, result_id uuid, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  original jingle.games;
begin
  if room.phase <> 'running' or not room.undo_open or result_id is distinct from (room.last_result->>'result_id')::uuid
     or room.current_duel_id is not null then return 'undo_closed'; end if;
  select * into original from jingle.games where tournament_id = room.id and id = (room.last_result->>'game_id')::uuid;
  if original.code is distinct from 'rum_pong' or original.status <> 'completed'
     or (original.result->>'id')::uuid is distinct from result_id then return 'undo_closed'; end if;
  with postings as (
    select t.id,t.player_id,t.delta from jingle.transactions t
    where t.tournament_id = room.id and t.result_id = rum_reverse.result_id and t.reason = 'team_award'
  ), adjusted as (
    update jingle.players p set balance = p.balance - t.delta
    from postings t where p.tournament_id = room.id and p.id = t.player_id
    returning p.id,p.balance,t.id as entry_id,t.delta
  )
  insert into jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after,reverses_id)
  select room.id,id,original.id,operation,rum_reverse.result_id,'reversal',-delta,balance,entry_id from adjusted;
  update jingle.games set status = 'review', draft = original.result->'outcome',
    result = null, completed_at = null where id = original.id;
  update jingle.tournaments set undo_open = false, last_result = null,
    resume_after_correction = case when game.id <> original.id then
      jsonb_build_object('game_id',game.id,'duel_id',null,'reopen_bets',false) end,
    current_game_id = original.id, stage_at = statement_timestamp(), tv_rules_until = null where id = room.id;
  return null;
end;
$$;

create function jingle.rum_command(rpc text, request jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room jingle.tournaments;
  game jingle.games;
  operation uuid;
  receipt jsonb;
  fingerprint text;
  action text := request->>'action';
  keys text[];
  failure text;
  person record;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object'
     or jsonb_typeof(request->'tournament_id') is distinct from 'string'
     or jsonb_typeof(request->'operation_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
  operation := (request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id = (request->>'tournament_id')::uuid for update;
  if room.id is null then return jingle.failure('access_denied'); end if;
  fingerprint := jingle.digest_text(jsonb_build_array(rpc, request)::text);
  receipt := room.receipts->operation::text;
  if receipt is not null then
    if receipt->>'actor' = actor::text and receipt->>'fingerprint' = fingerprint then
      return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',true));
    end if;
    return jingle.failure('operation_conflict');
  end if;
  if not exists (select 1 from jingle.players where tournament_id = room.id and auth_user_id = actor and role = 'organizer') then
    return jingle.failure('access_denied');
  end if;
  if jsonb_typeof(request->'control_version') is distinct from 'number'
     or request->>'control_version' !~ '^[0-9]+$' then return jingle.failure('invalid_input'); end if;
  if (request->>'control_version')::integer <> room.control_version then return jingle.failure('stale_state'); end if;
  select * into game from jingle.games where tournament_id = room.id and id = room.current_game_id;

  keys := case rpc
    when 'tournament_step' then case
      when action in ('start','show_rules','hide_rules') then array['action']
      when action in ('introduce','skip','start_team') then array['action','game_id']
      when action = 'undo_result' then array['action','result_id'] end
    when 'score_team' then case
      when action = 'rum_result' then array['action','game_id','winner']
      when action = 'set_exclusions' then array['action','game_id','excluded']
      when action = 'undo_step' then array['action','game_id'] end
    when 'confirm_result' then array['game_id','duel_id'] end;
  if keys is null or not request ?& keys
     or request - (keys || array['tournament_id','operation_id','control_version']) <> '{}'::jsonb then
    return jingle.failure('invalid_input');
  end if;
  if request ? 'game_id' and jsonb_typeof(request->'game_id') is distinct from 'string'
     or request ? 'result_id' and jsonb_typeof(request->'result_id') is distinct from 'string' then
    return jingle.failure('invalid_input');
  end if;

  failure := case
    when rpc = 'confirm_result' then jingle.rum_confirm(room,game,request,operation)
    when rpc = 'score_team' then jingle.rum_score(room,game,request)
    when action = 'undo_result' then jingle.rum_reverse(room,game,(request->>'result_id')::uuid,operation)
    else jingle.rum_progress(room,game,request) end;
  if failure is not null then return jingle.failure(failure); end if;
  update jingle.tournaments set control_version = control_version + 1,
    receipts = receipts || jsonb_build_object(operation::text,jsonb_build_object('actor',actor,'fingerprint',fingerprint))
  where id = room.id;

  if rpc = 'score_team' then
    perform jingle.send_refresh(jingle.player_topic(room.id, actor));
  else
    for person in select auth_user_id from jingle.players where tournament_id = room.id loop
      perform jingle.send_refresh(jingle.player_topic(room.id, person.auth_user_id));
    end loop;
    perform jingle.send_refresh(jingle.avatar_topic(room.id));
    perform jingle.send_refresh(jingle.tv_topic(room.tv_invite_hash));
  end if;
  return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',false));
exception
  when invalid_text_representation or numeric_value_out_of_range then return jingle.failure('invalid_input');
end;
$$;

create function public.tournament_step(p_request jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select jingle.rum_command('tournament_step', p_request);
$$;
create function public.score_team(p_request jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select jingle.rum_command('score_team', p_request);
$$;
create function public.confirm_result(p_request jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select jingle.rum_command('confirm_result', p_request);
$$;
revoke execute on function public.tournament_step(jsonb), public.score_team(jsonb), public.confirm_result(jsonb)
  from public, anon, authenticated;
grant execute on function public.tournament_step(jsonb), public.score_team(jsonb), public.confirm_result(jsonb)
  to authenticated;
