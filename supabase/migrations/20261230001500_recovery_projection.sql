-- Keep the queue projection behind the access recovery projection.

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
  if view->>'ok'<>'true' or view#>>'{data,game}' is distinct from 'internal_timer' or view#>>'{data,phase}'<>'running' then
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
          'stakes',jsonb_build_array(10,20),'ticket',own_ticket,'version',coalesce(ticket.version,0),'editable',duel.status='betting_open');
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
      'active_play',case when duel.status in ('playing','review') then duel.state end,
      'timer_results',case when duel.status='review' and duel.state is not null then (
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

create or replace function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb := jingle.timer_state(p_tournament_id);
  actor uuid := auth.uid();
  room jingle.tournaments;
  person jingle.players;
  game jingle.games;
  position jsonb;
  details jsonb;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  select * into room from jingle.tournaments where id=p_tournament_id;
  if room.id is null then return jingle.failure('access_denied'); end if;
  select * into person from jingle.players where tournament_id=room.id and auth_user_id=actor;

  if room.phase='finished' and person.status='active' and view->>'ok'<>'true' then
    select item into position from jsonb_array_elements(room.finish_state->'ordered') item
      where item->>'player_id'=person.id::text;
    if position is null then return view; end if;
    select * into game from jingle.games where id=room.current_game_id;
    view := jingle.success(jsonb_build_object('tournament_id',room.id,'phase',room.phase,'game_id',game.id,
      'game',game.code,'status',game.status,'duel_id',room.current_duel_id,
      'personal',jsonb_build_object('screen','finished','me',jingle.face(person),'rank',position->'rank','balance',person.balance),
      'control',null));
    if person.role='organizer' then
      select jsonb_build_object('control_version',room.control_version,'roster',coalesce(jsonb_agg(
        jingle.face(p)||jsonb_build_object('status',p.status,'visible_balance',p.balance)
          order by p.created_at,p.id),'[]'::jsonb),
        'scoring',null,'duel_status',null,'available','[]'::jsonb,'assigned','[]'::jsonb,
        'response',null,'count_sheet',null,'allocation',null,'shortage',false,'draft',null,'undoable',null,
        'finish',null,'can_undo_step',false,'rules_until',null,'review_ready',false,'active_play',null,
        'next_duel_id',null,'schedule','[]'::jsonb,'casino_stage',null,'first_actor',null,
        'can_skip',false,'can_finish',false,'timer_results',null,'next_game_id',null)
      into details from jingle.players p where p.tournament_id=room.id;
      view := jsonb_set(view,'{data,control}',details,true);
    end if;
  end if;
  if view->>'ok'<>'true' then return view; end if;
  if person.id is null then
    select jsonb_build_object('players',coalesce(jsonb_agg(jingle.face(p) order by p.nickname,p.id)
      filter(where p.role='player' and p.status in ('active','withdrawn')),'[]'::jsonb),
      'pending_player_id',(select key from jsonb_each(room.recovery_requests) r where r.value->>'auth_user_id'=actor::text),
      'organizer_registered',coalesce(bool_or(p.role='organizer'),false))
    into details from jingle.players p where p.tournament_id=room.id;
    view := jsonb_set(view,'{data,recovery}',details,true);
  elsif person.role='organizer' then
    select coalesce(jsonb_agg(jsonb_build_object('request_id',r.value->'request_id','player_id',r.key)),'[]'::jsonb)
      into details from jsonb_each(room.recovery_requests) r;
    view := jsonb_set(view,'{data,control,recovery_requests}',details,true);
  end if;
  return view;
end;
$$;
