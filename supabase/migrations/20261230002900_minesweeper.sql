begin;

create function jingle.scoring_team_draw(room_id uuid, candidates uuid[])
returns jsonb language sql volatile set search_path='' as $$
  with recursive roster as (
    select array_agg(p.id order by p.created_at,p.id) as ids,
      array_agg(p.balance order by p.created_at,p.id) as balances,
      count(*)::integer as player_count, coalesce(sum(p.balance),0) as total
    from jingle.players p
    where p.tournament_id=room_id and p.id=any(candidates) and p.status='active'
  ), splits(last_position, positions, chips) as (
    select 0, '{}'::integer[], 0::bigint
    union all
    select pick.position, splits.positions||pick.position, splits.chips+roster.balances[pick.position]
    from splits cross join roster
    cross join lateral generate_series(splits.last_position+1,
      roster.player_count-(roster.player_count/2-cardinality(splits.positions)-1)) pick(position)
    where cardinality(splits.positions)<roster.player_count/2
  ), best as (
    select splits.positions from splits cross join roster
    where cardinality(splits.positions)=roster.player_count/2
    order by abs(roster.total-2*splits.chips),splits.positions limit 1
  ), draw as (
    select jsonb_build_object(
      'A',array(select roster.ids[position] from unnest(best.positions) position order by position),
      'B',array(select roster.ids[position] from generate_subscripts(roster.ids,1) position
        where not position=any(best.positions) order by position)
      ) as teams,
      case when random()<0.5 then 'A' else 'B' end as starts
    from roster cross join best
    where roster.player_count>=2
  )
  select jsonb_build_object('teams',teams,'starts',starts,'active',starts,
    'scores','{"A":0,"B":0}'::jsonb,'turns','{"A":0,"B":0}'::jsonb)
  from draw;
$$;

create or replace function jingle.bounce_setup(room_id uuid, candidates uuid[])
returns jsonb language sql volatile set search_path='' as $$
  select jingle.scoring_team_draw(room_id,candidates)
    || '{"remaining":{"1":5,"2":5,"3":5,"5":5},"round":"regular"}'::jsonb;
$$;

create function jingle.mines_setup(room_id uuid, candidates uuid[])
returns jsonb language sql volatile set search_path='' as $$
  select jingle.scoring_team_draw(room_id,candidates)
    || '{"mode":"regular","scouts_left":{"A":3,"B":3},"scouted":false,"cups_left":{"A":16,"B":16},"mines_left":{"A":4,"B":4}}'::jsonb;
$$;

alter function jingle.bounce_frame(jingle.games) rename to team_score_frame;
alter function jingle.undo_bounce_action(jingle.games) rename to undo_team_score;

create or replace function jingle.bounce_throw(game jingle.games, points jsonb)
returns text language plpgsql set search_path='' as $$
declare
  cup text := points #>> '{}';
  active text := game.state->>'active';
  next_state jsonb := game.state;
  score integer;
  turns integer := (game.state->'turns'->>active)::integer;
  cups_left integer;
  won boolean;
begin
  if game.status<>'playing' or game.state is null then return 'wrong_phase'; end if;
  if jsonb_typeof(points) is distinct from 'number' or cup not in ('0','1','2','3','5') then return 'invalid_input'; end if;
  score := (game.state->'scores'->>active)::integer+cup::integer;
  if cup<>'0' then
    cups_left := (game.state->'remaining'->>cup)::integer;
    if cups_left<=0 then return 'not_eligible'; end if;
    next_state := jsonb_set(next_state,array['remaining',cup],to_jsonb(cups_left-1));
    next_state := jsonb_set(next_state,array['scores',active],to_jsonb(score));
  end if;
  next_state := jsonb_set(next_state,array['turns',active],to_jsonb(turns+1));
  won := score>=28;
  if not won then
    next_state := jsonb_set(next_state,'{active}',to_jsonb(case when active='A' then 'B' else 'A' end));
  end if;
  update jingle.games set state=next_state, status=case when won then 'review' else 'playing' end,
    draft=case when won then jsonb_build_object('type','team','winner',active,'excluded','[]'::jsonb) end,
    undo_stack=game.undo_stack||jsonb_build_array(jingle.team_score_frame(game)) where id=game.id;
  return null;
end;
$$;

create function jingle.mines_scout(game jingle.games)
returns text language plpgsql set search_path='' as $$
declare
  active text := game.state->>'active';
  requests integer := (game.state->'scouts_left'->>active)::integer;
begin
  if game.status<>'playing' or game.state is null or game.state->>'mode'='mini' then return 'wrong_phase'; end if;
  if (game.state->>'scouted')::boolean or requests<=0 then return 'not_eligible'; end if;
  update jingle.games set
    state=jsonb_set(game.state,array['scouts_left',active],to_jsonb(requests-1))||'{"scouted":true}'::jsonb,
    undo_stack=game.undo_stack||jsonb_build_array(jingle.team_score_frame(game)) where id=game.id;
  return null;
end;
$$;

create function jingle.new_mines_mini(state jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select state||jsonb_build_object('mode','mini','active',state->'starts','scouted',false,
    'scores','{"A":0,"B":0}'::jsonb,'turns','{"A":0,"B":0}'::jsonb,
    'cups_left','{"A":4,"B":4}'::jsonb,'mines_left','{"A":1,"B":1}'::jsonb);
$$;

create function jingle.mines_reveal(game jingle.games, outcome jsonb)
returns text language plpgsql set search_path='' as $$
declare
  reveal text := outcome #>> '{}';
  active text := game.state->>'active';
  opponent text := case when active='A' then 'B' else 'A' end;
  mode text := game.state->>'mode';
  cups integer := (game.state->'cups_left'->>opponent)::integer;
  mines integer := (game.state->'mines_left'->>opponent)::integer;
  mine_revealed boolean := reveal in ('explosion','defused');
  delta integer;
  active_score integer;
  opponent_score integer := (game.state->'scores'->>opponent)::integer;
  turns integer := (game.state->'turns'->>active)::integer+1;
  next_state jsonb := game.state;
  proposed jsonb;
begin
  if game.status<>'playing' or game.state is null then return 'wrong_phase'; end if;
  if jsonb_typeof(outcome) is distinct from 'string' then return 'invalid_input'; end if;
  delta := case reveal when 'safe' then 1 when 'explosion' then -2
    when 'defused' then 2 when 'false_alarm' then -1 end;
  if delta is null then return 'invalid_input'; end if;
  if cups<=0 or (mine_revealed and mines<=0) or (not mine_revealed and cups<=mines) then return 'not_eligible'; end if;

  active_score := (game.state->'scores'->>active)::integer+delta;
  next_state := jsonb_set(next_state,array['scores',active],to_jsonb(active_score));
  next_state := jsonb_set(next_state,array['turns',active],to_jsonb(turns));
  next_state := jsonb_set(next_state,array['cups_left',opponent],to_jsonb(cups-1));
  if mine_revealed then next_state := jsonb_set(next_state,array['mines_left',opponent],to_jsonb(mines-1)); end if;
  next_state := next_state||jsonb_build_object('active',opponent,'scouted',false);

  if turns=(game.state->'turns'->>opponent)::integer and (mode<>'regular' or turns=12) then
    if active_score<>opponent_score then
      proposed := jsonb_build_object('type','team','winner',case when active_score>opponent_score then active else opponent end,
        'excluded','[]'::jsonb);
    elsif mode='regular' then
      next_state := jsonb_set(next_state,'{mode}','"extra"'::jsonb);
    elsif (mode='extra' and next_state->'cups_left'='{"A":0,"B":0}'::jsonb)
       or (mode='mini' and next_state->'mines_left'='{"A":0,"B":0}'::jsonb) then
      next_state := jingle.new_mines_mini(next_state);
    end if;
  end if;
  update jingle.games set state=next_state,draft=proposed,
    status=case when proposed is null then 'playing' else 'review' end,
    undo_stack=game.undo_stack||jsonb_build_array(jingle.team_score_frame(game))
  where id=game.id;
  return null;
end;
$$;

create or replace function jingle.rum_progress(room jingle.tournaments, game jingle.games, request jsonb)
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
      if target is distinct from game.id or game.code not in ('rum_pong','bounce_pong','minesweeper') or game.status <> 'intro'
         or not jingle.playback_done(room, game) then return 'wrong_phase'; end if;
      setup := case game.code
        when 'bounce_pong' then jingle.bounce_setup(room.id,game.roster)
        when 'minesweeper' then jingle.mines_setup(room.id,game.roster)
        else jingle.rum_draw(room.id,game.roster) end;
      if coalesce(jsonb_array_length(setup #> '{teams,B}'),0) = 0 then return 'not_eligible'; end if;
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

create or replace function jingle.rum_score(room jingle.tournaments, game jingle.games, request jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  action text := request->>'action';
  proposed jsonb := game.draft;
  excluded uuid[];
begin
  if room.phase <> 'running' or game.code not in ('rum_pong','bounce_pong','minesweeper')
     or game.id is distinct from (request->>'game_id')::uuid
     or game.status not in ('playing','review') then return 'wrong_phase'; end if;
  if game.code in ('bounce_pong','minesweeper') then
    if action='undo_step' then return jingle.undo_team_score(game); end if;
    if game.code='minesweeper' then
      if action='scout' then return jingle.mines_scout(game); end if;
      if action='mine' then return jingle.mines_reveal(game,request->'outcome'); end if;
    elsif action='throw' then
      return jingle.bounce_throw(game,request->'points');
    end if;
    if action<>'set_exclusions' then return 'wrong_phase'; end if;
  end if;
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
    undo_stack = game.undo_stack || jsonb_build_array(
      case when game.code in ('bounce_pong','minesweeper') then jingle.team_score_frame(game) else game.draft end) where id = game.id;
  return null;
end;
$$;

create or replace function jingle.rum_confirm(room jingle.tournaments, game jingle.games, request jsonb, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  settlement uuid := gen_random_uuid();
  posted_at timestamptz := statement_timestamp();
  before_rows jsonb;
  awards jsonb;
  winner text := game.draft->>'winner';
begin
  if jsonb_typeof(request->'duel_id') <> 'null' then return 'invalid_input'; end if;
  if room.phase <> 'running' or game.code not in ('rum_pong','bounce_pong','minesweeper')
    or game.id is distinct from (request->>'game_id')::uuid or game.status <> 'review' or game.draft is null then
    return 'wrong_phase';
  end if;
  before_rows := coalesce(jingle.last_payload(room)->'after','[]'::jsonb);
  with eligible as (
    select p.id, case when game.code='bounce_pong' then 80 when winner='draw' then 20 else 40 end as reward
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

create or replace function jingle.rum_reverse(room jingle.tournaments, game jingle.games, result_id uuid, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  original jingle.games;
begin
  if room.phase <> 'running' or not room.undo_open or result_id is distinct from (room.last_result->>'result_id')::uuid
     or room.current_duel_id is not null then return 'undo_closed'; end if;
  select * into original from jingle.games where tournament_id = room.id and id = (room.last_result->>'game_id')::uuid;
  if original.code not in ('rum_pong','bounce_pong','minesweeper') or original.status <> 'completed'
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
  update jingle.tournaments set undo_open = false, last_result = jingle.latest_settlement(room.id),
    resume_after_correction = case when game.id <> original.id then
      jsonb_build_object('game_id',game.id,'duel_id',null,'reopen_bets',false) end,
    current_game_id = original.id, stage_at = statement_timestamp(), tv_rules_until = null where id = room.id;
  return null;
end;
$$;

create or replace function jingle.rum_command(rpc text, request jsonb)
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
      when action = 'throw' then array['action','game_id','points']
      when action = 'scout' then array['action','game_id']
      when action = 'mine' then array['action','game_id','outcome']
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
    if game.code in ('bounce_pong','minesweeper') and action in ('throw','mine','scout','undo_step')
       and exists(select 1 from jingle.games g where g.id=game.id and g.state is distinct from game.state) then
      perform jingle.refresh_duel_audiences(room);
    else
      perform jingle.send_refresh(jingle.player_topic(room.id,actor));
    end if;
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

create or replace function jingle.rum_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb := jingle.registration_state(p_tournament_id);
  room jingle.tournaments;
  game jingle.games;
  control jsonb := base#>'{data,control}';
  ready boolean;
begin
  if jsonb_typeof(control) is distinct from 'object' then return base; end if;
  select * into room from jingle.tournaments where id = p_tournament_id;
  select * into game from jingle.games where tournament_id = room.id and id = room.current_game_id;
  if room.phase <> 'running' or game.id is null then return base; end if;
  ready := jingle.playback_done(room,game);
  control := control || jsonb_build_object(
    'scoring', case when game.code in ('rum_pong','bounce_pong','minesweeper') then game.state end,
    'draft', case when game.status = 'review' then game.draft end,
    'undoable', case when room.undo_open then room.last_result end,
    'can_undo_step', game.status in ('playing','review') and jsonb_array_length(game.undo_stack) > 0,
    'review_ready', game.status = 'review' and game.draft is not null,
    'rules_until', case when room.tv_rules_until > statement_timestamp() then room.tv_rules_until end,
    'can_skip', game.status = 'intro' and game.started_at is null and ready,
    'next_game_id', case when game.status in ('completed','skipped') and ready
      then jingle.following_game(room.id,game.ordinal) end
  );
  return jsonb_set(base,'{data,control}',control);
end;
$$;

create or replace function jingle.rum_tv(p_tournament_id uuid, p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  room jingle.tournaments;
  game jingle.games;
  settled jingle.games;
  scene jsonb;
  upcoming jsonb;
  intro jsonb;
  table_scene jsonb;
  at timestamptz;
  rules_until timestamptz;
begin
  select * into room from jingle.tournaments where id = p_tournament_id
    and tv_invite_hash = jingle.digest_text(p_tv_invite);
  if room.id is null then return jingle.failure('access_denied'); end if;
  if room.phase <> 'running' or room.current_game_id is null then
    return jingle.registration_tv(p_tournament_id,p_tv_invite);
  end if;
  select * into game from jingle.games where tournament_id = room.id and id = room.current_game_id;
  select * into settled from jingle.games where tournament_id = room.id and id = (room.last_result->>'game_id')::uuid;
  at := room.stage_at;
  intro := jsonb_build_object('scene','intro','game',game.code);

  if settled.result is not null and (settled.result->>'confirmed_at')::timestamptz = room.stage_at then
    table_scene := jingle.rum_table(room.id,settled.result->'before');
    if statement_timestamp() < at + interval '5 seconds' then
      select jsonb_build_object('scene','result','outcome','team','winning_team',
        nullif(settled.result#>>'{outcome,winner}','draw'),'bets','[]'::jsonb,'winner',null,
        'awards',coalesce(jsonb_agg(jsonb_build_object('player',jingle.face(p),'delta',award.value::integer)
          order by p.created_at,p.id),'[]'::jsonb))
      into scene from jsonb_each_text(settled.result->'awards') award
      join jingle.players p on p.tournament_id = room.id and p.id = award.key::uuid;
      upcoming := table_scene;
    elsif game.status = 'intro' and statement_timestamp() >= at + interval '10 seconds' then
      scene := intro;
      at := at + interval '10 seconds';
    else
      scene := table_scene;
      at := at + interval '5 seconds';
      if game.status = 'intro' then upcoming := intro; end if;
    end if;
  elsif game.status = 'intro' then
    if game.ordinal = 1 and room.last_result is null and statement_timestamp() < at + interval '6 seconds' then
      scene := jsonb_build_object('scene','opening','count',cardinality(game.roster));
      upcoming := intro;
    else
      scene := intro;
      if game.ordinal = 1 then at := at + interval '6 seconds'; end if;
    end if;
  elsif game.status in ('playing','review') and game.code in ('rum_pong','bounce_pong','minesweeper') then
    scene := jsonb_build_object('scene','teams','starts',game.state->'starts',
      'scores',case when game.code in ('bounce_pong','minesweeper') then game.state end,'award',case when game.code='bounce_pong' then 80 else 40 end,
      'teams',jsonb_build_object('A',jingle.rum_faces(room.id,game.state#>'{teams,A}'),
        'B',jingle.rum_faces(room.id,game.state#>'{teams,B}')));
  elsif game.status = 'skipped' then
    scene := case when settled.result is not null then jingle.rum_table(room.id,settled.result->'before') else intro end;
  else
    return jingle.failure('wrong_phase');
  end if;

  if room.tv_rules_until > statement_timestamp() and game.status in ('intro','playing','review') then
    rules_until := room.tv_rules_until;
    upcoming := scene;
    scene := jsonb_build_object('scene','rules','game',game.code);
  end if;
  return jingle.success(jsonb_build_object('at',at,'game',case when scene->>'scene'='result' then settled.code else game.code end,'current',scene,'next',upcoming,'rules_until',rules_until));
end;
$$;

commit;
