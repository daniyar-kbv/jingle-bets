create or replace function jingle.timer_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb := jingle.rum_state(p_tournament_id);
  room jingle.tournaments;
  game jingle.games;
  duel jingle.duels;
  queued jingle.duels;
  caller uuid;
  ticket jingle.bets;
  task jsonb;
  own_ticket jsonb;
  attempt integer;
  submitted boolean;
  control jsonb := view#>'{data,control}';
  latest jsonb;
  can_advance boolean;
  multiplier integer;
begin
  if view->>'ok'<>'true' or not jingle.supports_duel(view#>>'{data,game}') or view#>>'{data,phase}'<>'running' then
    return view;
  end if;
  select * into room from jingle.tournaments where id=p_tournament_id;
  select * into game from jingle.games where id=room.current_game_id;
  select * into duel from jingle.duels where id=room.current_duel_id;
  select * into queued from jingle.duels where id=jingle.next_group(game.id);
  latest := jingle.last_payload(room);
  can_advance := duel.id is null or (duel.status='settled' and statement_timestamp()>=(latest->>'confirmed_at')::timestamptz+interval '5 seconds');
  multiplier := greatest(2,cardinality(duel.available_ids));

  if view#>>'{data,personal,screen}'='playing' and duel.status in ('betting_open','locked','playing','review') then
    caller := (view#>>'{data,personal,me,id}')::uuid;
    if caller=any(duel.assigned_ids) then
      if duel.status in ('playing','review') and (duel.state->'attempts') ? caller::text then
        attempt := (duel.state->'attempts'->>caller::text)::integer;
        submitted := exists(select 1 from jingle.submissions where duel_id=duel.id and player_id=caller and attempt_no=attempt);
        task := jsonb_build_object('kind','timer','duel_id',duel.id,'attempt_no',attempt,
          'target_s',duel.state->'target_s','can_start',duel.status='playing' and not submitted,'mine_submitted',submitted);
      else
        task := jsonb_build_object('kind','duel','opponents',
          jingle.duel_choices(duel,array_remove(duel.available_ids,caller),false));
      end if;
    else
      select * into ticket from jingle.bets b where b.duel_id=duel.id and b.window_no=duel.window_no and b.bettor_id=caller;
      if ticket.status in ('open','locked') then
        own_ticket := jsonb_build_object('pick_id',ticket.pick_id,'stake',ticket.stake,'version',ticket.version,
          'multiplier',multiplier,'status',ticket.status);
      end if;
      if duel.status='betting_open' or own_ticket is not null then
        task := jsonb_build_object('kind','bet','duel_id',duel.id,'window_no',duel.window_no,
          'choices',jingle.duel_choices(duel,case when duel.available_ids='{}' then duel.assigned_ids else duel.available_ids end,false),
          'stakes',jingle.duel_stakes(duel.code),'ticket',own_ticket,'version',coalesce(ticket.version,0),'editable',duel.status='betting_open');
      end if;
    end if;
    if task is not null then view := jsonb_set(view,'{data,personal,task}',task); end if;
  end if;

  if jsonb_typeof(control)='object' then
    control := control||jsonb_build_object(
      'duel_status',duel.status,
      'assigned',coalesce(case when can_advance then queued.assigned_ids else duel.assigned_ids end,'{}'),
      'available',coalesce(case when can_advance then queued.available_ids else duel.available_ids end,'{}'),
      'response',case when duel.status='betting_open' then jingle.betting_response(duel) end,
      'draft',case when duel.status='review' then duel.draft end,
      'review_ready',coalesce(duel.status='review' and duel.draft->>'type'='played',false),
      'schedule',coalesce((select jsonb_agg(to_jsonb(d.assigned_ids) order by d.queue_position)
        from jingle.duels d where d.game_id=game.id),'[]'::jsonb),
      'can_undo_step',coalesce(duel.code='memory' and duel.status='review' and duel.draft->>'type'='played'
        and jsonb_array_length(duel.undo_stack)>0,false),
      'active_play',case when duel.status in ('playing','review') then duel.state end,
      'timer_results',case when duel.code='internal_timer' and duel.status='review' and duel.state is not null then (
        select coalesce(jsonb_agg(jsonb_build_object('player_id',r.player_id,'elapsed_cs',r.elapsed_cs)),'[]'::jsonb)
        from jingle.timer_readings(duel) r) end,
      'next_duel_id',case when can_advance and game.status in ('intro','playing') then queued.id end,
      'next_game_id',case when game.status in ('completed','skipped') and can_advance then jingle.following_game(room.id,game.ordinal) end
    );
    view := jsonb_set(view,'{data,control}',control);
  end if;
  return view;
end;
$$;

create or replace function jingle.timer_tv_scene(game jingle.games, duel jingle.duels)
returns jsonb language plpgsql stable set search_path='' as $$
begin
  if duel.status in ('betting_open','locked') then
    if duel.status='locked' then return jsonb_build_object('scene','locked','bets',jingle.shown_tickets(duel,false),
      'choices',jingle.duel_choices(duel,duel.available_ids,false)); end if;
    return jsonb_build_object('scene','betting','choices',jingle.duel_choices(duel,duel.available_ids,true),
      'confirmed',jingle.betting_response(duel)->'confirmed','award',jingle.duel_win_award(duel.code),'multiplier',greatest(2,cardinality(duel.available_ids)));
  elsif duel.code='memory' and duel.status in ('playing','review') and duel.state->>'starts' is not null then
    return jsonb_build_object('scene','duel','contestants',jingle.duel_choices(duel,duel.available_ids,false),
      'bets',jingle.shown_tickets(duel,false),'starts',duel.state->'starts','matches','[]'::jsonb);
  elsif duel.status='playing' then
    return jsonb_build_object('scene','timer','contestants',jingle.rum_faces(duel.tournament_id,duel.state->'contenders'),
      'target_s',duel.state->'target_s');
  elsif duel.status='review' then
    if duel.state is null then return jsonb_build_object('scene','locked','bets',jingle.shown_tickets(duel,false),
      'choices',jingle.duel_choices(duel,duel.assigned_ids,false)); end if;
    return (select jsonb_build_object('scene','timer_results','readings',coalesce(jsonb_agg(
      jsonb_build_object('player',jingle.face(p),'elapsed_cs',r.elapsed_cs,'error_cs',r.error_cs)
      order by r.error_cs,p.created_at,p.id),'[]'::jsonb))
      from jingle.timer_readings(duel) r join jingle.players p on p.id=r.player_id);
  elsif game.state->>'schedule_shown'='true' and game.status<>'skipped' then
    return (select jsonb_build_object('scene','schedule','groups',coalesce(jsonb_agg(
      jingle.duel_choices(d,d.assigned_ids,false) order by d.queue_position),'[]'::jsonb))
      from jingle.duels d where d.game_id=game.id);
  end if;
  return jsonb_build_object('scene','intro','game',game.code);
end;
$$;

create or replace function jingle.timer_tv(p_tournament_id uuid, p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  room jingle.tournaments;
  game jingle.games;
  duel jingle.duels;
  latest jingle.duels;
  scene jsonb;
  upcoming jsonb;
  destination jsonb;
  at timestamptz;
  rules_until timestamptz;
  result_at timestamptz;
  team_result jsonb;
begin
  select * into room from jingle.tournaments where id=p_tournament_id and tv_invite_hash=jingle.digest_text(p_tv_invite);
  if room.id is null then return jingle.failure('access_denied'); end if;
  select * into game from jingle.games where id=room.current_game_id;
  select * into duel from jingle.duels where id=room.current_duel_id;
  select * into latest from jingle.duels where id=(room.last_result->>'duel_id')::uuid and tournament_id=room.id;
  result_at := (latest.result->>'confirmed_at')::timestamptz;
  if room.phase<>'running' or (not jingle.supports_duel(game.code)
      and (latest.id is null or room.stage_at is distinct from result_at)) then
    return jingle.rum_tv(p_tournament_id,p_tv_invite);
  end if;
  at := room.stage_at;
  destination := jingle.timer_tv_scene(game,duel);
  if latest.id is null and room.last_result is not null then
    team_result := jingle.last_payload(room);
  end if;
  if jingle.supports_duel(game.code) and team_result->>'confirmed_at' is not null
     and (team_result->>'confirmed_at')::timestamptz=room.stage_at then
    if statement_timestamp()<at+interval '5 seconds' then
      scene := jingle.rum_tv(p_tournament_id,p_tv_invite)#>'{data,current}';
      upcoming := jingle.rum_table(room.id,team_result->'before');
    elsif statement_timestamp()<at+interval '10 seconds' then
      scene := jingle.rum_table(room.id,team_result->'before');
      upcoming := destination;
      at := at+interval '5 seconds';
    else
      scene := destination;
      at := at+interval '10 seconds';
    end if;
  elsif latest.id is not null and at=result_at then
    if statement_timestamp()<at+interval '5 seconds' then
      select jsonb_build_object('scene','result','outcome',latest.result#>>'{outcome,type}','winning_team',null,
        'winner',(select jingle.face(p) from jsonb_array_elements(latest.result#>'{outcome,places}') place
          join jingle.players p on p.id=(place->>'player_id')::uuid where place->>'place'='1'),
        'awards',coalesce(jsonb_agg(jsonb_build_object('player',jingle.face(p),'delta',award.value::integer)
          order by p.created_at,p.id),'[]'::jsonb),
        'bets',jingle.shown_tickets(latest,true))
      into scene from jsonb_each_text(latest.result->'awards') award
      join jingle.players p on p.id=award.key::uuid;
      upcoming := jingle.rum_table(room.id,latest.result->'before');
    elsif duel.id=latest.id or statement_timestamp()<at+interval '10 seconds' then
      scene := jingle.rum_table(room.id,latest.result->'before');
      at := at+interval '5 seconds';
      if duel.id is distinct from latest.id then upcoming := destination; end if;
    else
      scene := destination;
      at := at+interval '10 seconds';
    end if;
  else scene := destination;
  end if;
  if room.tv_rules_until>statement_timestamp() then
    rules_until := room.tv_rules_until;
    upcoming := scene;
    scene := jsonb_build_object('scene','rules','game',game.code);
  end if;
  return jingle.success(jsonb_build_object('at',at,'game',case when scene->>'scene'='result' and latest.id is not null
    then latest.code else game.code end,'current',scene,'next',upcoming,'rules_until',rules_until));
end;
$$;

create or replace function jingle.roulette_tv(p_tournament_id uuid,p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  room jingle.tournaments;
  game jingle.games;
  settled jingle.games;
  duel jingle.duels;
  destination jsonb;
  payload jsonb;
  scene jsonb;
  upcoming jsonb;
  at timestamptz;
  rules_until timestamptz;
begin
  select * into room from jingle.tournaments where id=p_tournament_id and tv_invite_hash=jingle.digest_text(p_tv_invite);
  if room.id is null then return jingle.failure('access_denied'); end if;
  select * into game from jingle.games where id=room.current_game_id and tournament_id=room.id;
  select * into settled from jingle.games where id=(room.last_result->>'game_id')::uuid and tournament_id=room.id;
  at:=room.stage_at;
  if room.phase<>'running' then return jingle.timer_tv(p_tournament_id,p_tv_invite); end if;

  if jingle.supports_casino(settled.code) and (settled.result->>'confirmed_at')::timestamptz=at then
    if jingle.supports_duel(game.code) then
      select * into duel from jingle.duels where id=room.current_duel_id and tournament_id=room.id;
      destination:=jingle.timer_tv_scene(game,duel);
    else destination:=jsonb_build_object('scene','intro','game',game.code);
    end if;
    if statement_timestamp()<at+interval '5 seconds' then
      scene:=jsonb_build_object('scene','result','outcome','casino','winning_team',null,
        'winner',null,'bets','[]'::jsonb,'awards','[]'::jsonb);
      upcoming:=jingle.rum_table(room.id,settled.result->'before');
    elsif game.id=settled.id or game.status='skipped' or statement_timestamp()<at+interval '10 seconds' then
      scene:=jingle.rum_table(room.id,settled.result->'before');
      at:=at+interval '5 seconds';
      if game.id<>settled.id and game.status<>'skipped' then upcoming:=destination; end if;
    else
      scene:=destination;
      at:=at+interval '10 seconds';
    end if;
  elsif jingle.supports_casino(game.code) and game.status in ('playing','review') then
    scene:=jsonb_build_object('scene','casino','game',game.code,'first_actor',null);
  elsif jingle.supports_casino(game.code) and game.status='skipped' and room.last_result is not null then
    payload:=jingle.last_payload(room);
    scene:=jingle.rum_table(room.id,payload->'before');
  else return jingle.timer_tv(p_tournament_id,p_tv_invite);
  end if;

  if room.tv_rules_until>statement_timestamp() then
    rules_until:=room.tv_rules_until;
    upcoming:=scene;
    scene:=jsonb_build_object('scene','rules','game',game.code);
  end if;
  return jingle.success(jsonb_build_object('at',at,'game',case when scene->>'scene'='result' then settled.code else game.code end,
    'current',scene,'next',upcoming,'rules_until',rules_until));
end;
$$;
