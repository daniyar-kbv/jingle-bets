begin;

create or replace function jingle.supports_duel(code text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(code in ('internal_timer','air_hockey','memory'),false);
$$;

create function jingle.hockey_lineup(assigned uuid[], available uuid[])
returns uuid[] language sql immutable set search_path='' as $$
  select array(select member.id from unnest(assigned) with ordinality member(id,position)
    where member.id=any(available) order by member.position);
$$;

create function jingle.begin_hockey(room jingle.tournaments, duel jingle.duels)
returns text language plpgsql set search_path='' as $$
begin
  if duel.status='locked' then
    if cardinality(duel.available_ids) not in (2,3) or exists(select 1 from jingle.players p
      where p.tournament_id=room.id and p.id=any(duel.available_ids) and p.status<>'active') then
      return 'not_eligible';
    end if;
  elsif duel.status is distinct from 'review' or duel.draft is not null
     or cardinality(duel.available_ids)<>3
     or jsonb_array_length(duel.state->'matches') is distinct from 3 then
    return 'wrong_phase';
  end if;
  update jingle.duels set status='playing',started_at=coalesce(started_at,statement_timestamp()),
    state='{"matches":[]}'::jsonb,draft=null,undo_stack='[]'::jsonb where id=duel.id;
  update jingle.tournaments set undo_open=false,stage_at=statement_timestamp() where id=room.id;
  return null;
end;
$$;

create function jingle.hockey_round_places(lineup uuid[], matches jsonb)
returns jsonb language sql immutable set search_path='' as $$
  with wins as (
    select player.id,count(match.winner) as total
    from unnest(lineup) player(id)
    left join jsonb_to_recordset(matches) match(winner uuid) on match.winner=player.id
    group by player.id
  ), places as (
    select id,rank() over(order by total desc) as place from wins
  )
  select case when count(distinct place)=cardinality(lineup) then jsonb_agg(
    jsonb_build_object('player_id',id,'place',place) order by place) end
  from places;
$$;

create function jingle.record_hockey_win(duel jingle.duels, winner uuid)
returns text language plpgsql set search_path='' as $$
declare
  lineup uuid[] := jingle.hockey_lineup(duel.assigned_ids,duel.available_ids);
  matches jsonb := duel.state->'matches';
  match_no integer := jsonb_array_length(matches)+1;
  match_count integer := case when cardinality(lineup)=3 then 3 else 1 end;
  seats uuid[];
  places jsonb;
begin
  if duel.status<>'playing' or match_no is null or match_no>match_count then return 'wrong_phase'; end if;
  seats := array[lineup[match_no],lineup[case when match_no=3 then 1 else match_no+1 end]];
  if winner is null or not winner=any(seats) then return 'not_eligible'; end if;
  matches := matches||jsonb_build_array(jsonb_build_object('seats',seats,'winner',winner));
  if match_no=match_count then places := jingle.hockey_round_places(lineup,matches); end if;
  update jingle.duels set state=jsonb_build_object('matches',matches),undo_stack=undo_stack||jsonb_build_array(duel.state),
    status=case when match_no=match_count then 'review' else 'playing' end,
    draft=case when places is not null then jsonb_build_object('type','played','places',places) end
  where id=duel.id;
  return null;
end;
$$;

create function jingle.undo_hockey_match(duel jingle.duels)
returns text language plpgsql set search_path='' as $$
begin
  if duel.status not in ('playing','review') or duel.state->'matches' is null
     or jsonb_array_length(duel.undo_stack)=0 then return 'wrong_phase'; end if;
  update jingle.duels set state=undo_stack->-1,undo_stack=undo_stack-(-1),draft=null,status='playing'
  where id=duel.id;
  return null;
end;
$$;

create or replace function jingle.act_on_duel(room jingle.tournaments, game jingle.games, duel jingle.duels, request jsonb, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  action text := request->>'action';
  available uuid[];
  absent uuid[];
  target uuid;
  tied jsonb;
  result jsonb;
  next_id uuid := jingle.next_group(game.id);
  current_status text;
begin
  if room.phase <> 'running' or not jingle.supports_duel(game.code) or duel.game_id is distinct from game.id
     or game.id is distinct from (request->>'game_id')::uuid or game.status not in ('intro','playing') then return 'wrong_phase'; end if;
  select status into current_status from jingle.duels where id=room.current_duel_id;
  if duel.id is distinct from room.current_duel_id and (
    action not in ('advance','availability','postpone') or duel.id is distinct from next_id
    or current_status in ('betting_open','locked','playing','review')
    or (current_status='settled' and statement_timestamp() < (jingle.last_payload(room)->>'confirmed_at')::timestamptz+interval '5 seconds')
  ) then return 'wrong_phase'; end if;

  case action
    when 'advance' then
      if duel.status<>'queued' or duel.id is distinct from next_id then return 'wrong_phase'; end if;
      available := array(select member.id from unnest(duel.available_ids) member(id) join jingle.players p on p.id=member.id
         where p.tournament_id=room.id and p.status='active');
      if duel.code='air_hockey' then available := jingle.hockey_lineup(duel.assigned_ids,available); end if;
      if cardinality(available)<2 then
        update jingle.duels set available_ids=available where id=duel.id;
        update jingle.tournaments set current_duel_id=duel.id,stage_at=statement_timestamp() where id=room.id;
      else
        perform jingle.open_window(duel,available);
      end if;
    when 'close_bets' then
      if duel.status<>'betting_open' then return 'wrong_phase'; end if;
      perform jingle.reveal_window(duel);
      update jingle.duels set status='locked' where id=duel.id;
      update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
    when 'postpone' then
      if duel.status not in ('queued','betting_open','locked')
         or not exists (select 1 from jingle.duels d where d.game_id=game.id and d.status='queued' and d.id<>duel.id) then
        return 'wrong_phase';
      end if;
      perform jingle.refund_window(duel,operation);
      update jingle.duels set status='queued',available_ids=duel.assigned_ids,
        queue_position=(select max(d.queue_position)+1 from jingle.duels d where d.game_id=game.id)
      where id=duel.id;
      if duel.id is not distinct from room.current_duel_id then
        update jingle.tournaments set current_duel_id=null,stage_at=statement_timestamp() where id=room.id;
      elsif room.current_duel_id is null then
        update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
      end if;
    when 'start' then
      if duel.code='memory' then return jingle.begin_memory(room,duel); end if;
      if duel.code='air_hockey' then return jingle.begin_hockey(room,duel); end if;
      if duel.status='locked' then
        perform jingle.begin_timer(duel,duel.available_ids,'[]'::jsonb);
      elsif duel.status='review' and duel.draft is null and duel.state is not null then
        tied := jingle.timer_places(duel);
        if tied->'tied' = '[]'::jsonb then return 'wrong_phase'; end if;
        perform jingle.begin_timer(duel,array(select id::uuid from jsonb_array_elements_text(tied->'tied') id),tied->'fixed');
      else return 'wrong_phase';
      end if;
    when 'memory_result' then
      if duel.code<>'memory' then return 'wrong_phase'; end if;
      return jingle.memory_result(duel,request->'places');
    when 'hockey_win' then
      if duel.code<>'air_hockey' then return 'wrong_phase'; end if;
      return jingle.record_hockey_win(duel,(request->>'winner')::uuid);
    when 'undo_step' then
      if duel.code='air_hockey' then return jingle.undo_hockey_match(duel); end if;
      if duel.code<>'memory' then return 'wrong_phase'; end if;
      return jingle.undo_memory_draft(duel);
    when 'restart_timer' then
      if duel.code<>'internal_timer' then return 'wrong_phase'; end if;
      target := (request->>'player_id')::uuid;
      if duel.status not in ('playing','review') or not coalesce((duel.state->'attempts') ? target::text,false) then
        return 'not_eligible';
      end if;
      update jingle.duels set status='playing',draft=null,attempt_no=duel.attempt_no+1,
        state=jsonb_set(duel.state,array['attempts',target::text],to_jsonb(duel.attempt_no+1)) where id=duel.id;
      if duel.status='review' then
        update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
      end if;
    when 'availability' then
      if duel.status not in ('queued','betting_open','locked')
         and not (duel.status='review' and duel.draft->>'type' in ('forfeit','absent')) then return 'wrong_phase'; end if;
      if jsonb_typeof(request->'available_ids') is distinct from 'array'
         or jsonb_typeof(request->'confirm_no_play') is distinct from 'boolean' then return 'invalid_input'; end if;
      available := array(select distinct id::uuid from jsonb_array_elements_text(request->'available_ids') id order by 1);
      if cardinality(available)<>jsonb_array_length(request->'available_ids') or not available<@duel.assigned_ids then
        return 'not_eligible';
      end if;
      if duel.code='air_hockey' then available := jingle.hockey_lineup(duel.assigned_ids,available); end if;
      if cardinality(available)<2 then
        if (request->>'confirm_no_play')::boolean is not true then return 'wrong_phase'; end if;
        if cardinality(available)=0 then result := '{"type":"absent"}';
        else
          perform jingle.reveal_window(duel);
          result := jsonb_build_object('type','forfeit','places',jsonb_build_array(jsonb_build_object('player_id',available[1],'place',1)));
        end if;
        update jingle.duels set available_ids=available where id=duel.id returning * into duel;
        perform jingle.settle_duel(room,duel,result,operation);
      else
        if (request->>'confirm_no_play')::boolean then return 'invalid_input'; end if;
        if duel.status in ('betting_open','locked') and not available<@duel.available_ids then return 'wrong_phase'; end if;
        absent := array(select id from unnest(duel.assigned_ids) id where not id=any(available));
        perform jingle.refund_window(duel,operation,null,absent);
        if duel.status='review' then
          if duel.window_no=0 then perform jingle.open_window(duel,available);
          else
            perform jingle.reveal_window(duel);
            update jingle.duels set status='locked',available_ids=available,draft=null,
              before_betting=case when cardinality(available)=2 then duel.before_betting-ARRAY(
                select id::text from unnest(absent) id) else duel.before_betting end where id=duel.id;
          end if;
        else
          update jingle.duels set available_ids=available,
            before_betting=duel.before_betting-ARRAY(select id::text from unnest(absent) id) where id=duel.id;
        end if;
        update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
      end if;
    else return 'invalid_input';
  end case;
  return null;
end;
$$;

create or replace function jingle.timer_command(rpc text, request jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room jingle.tournaments;
  game jingle.games;
  duel jingle.duels;
  active jingle.duels;
  caller jingle.players;
  operation uuid;
  receipt jsonb;
  fingerprint text;
  action text := request->>'action';
  keys text[];
  failure text;
  host_action boolean := rpc not in ('write_bet','submit_timer');
  public_change boolean;
  original_open boolean;
  actual_open boolean;
  organizer uuid;
  restarted_actor uuid;
  previous_code text;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object'
     or jsonb_typeof(request->'tournament_id') is distinct from 'string'
     or jsonb_typeof(request->'operation_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
  operation := (request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id=(request->>'tournament_id')::uuid for update;
  if room.id is null then return jingle.failure('access_denied'); end if;
  receipt := room.receipts->operation::text;
  fingerprint := jingle.digest_text(jsonb_build_array(rpc,request)::text);
  if receipt is not null then
    if receipt->>'actor'=actor::text and receipt->>'fingerprint'=fingerprint then
      return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',true));
    end if;
    return jingle.failure('operation_conflict');
  end if;
  select * into caller from jingle.players where tournament_id=room.id and auth_user_id=actor;
  if caller.id is null or (host_action and caller.role<>'organizer') then return jingle.failure('access_denied'); end if;
  if host_action then
    if jsonb_typeof(request->'control_version') is distinct from 'number' or coalesce(request->>'control_version','') !~ '^[0-9]+$'
       then return jingle.failure('invalid_input'); end if;
    if room.control_version<>(request->>'control_version')::integer then return jingle.failure('stale_state'); end if;
  end if;
  keys := case rpc
    when 'tournament_step' then case when action='undo_result' then array['action','result_id'] else array['action','game_id'] end
    when 'confirm_result' then array['game_id','duel_id']
    when 'duel_step' then array['game_id','duel_id','action']||case action
      when 'availability' then array['available_ids','confirm_no_play']
      when 'restart_timer' then array['player_id']
      when 'memory_result' then array['places']
      when 'hockey_win' then array['winner']
      else '{}'::text[] end
    when 'write_bet' then array['duel_id','window_no','bet_version','action']||case
      when action='set' then array['pick_id','stake'] else '{}'::text[] end
    when 'submit_timer' then array['duel_id','attempt_no','elapsed_cs']
  end;
  if host_action then keys := keys||array['control_version']; end if;
  if keys is null or not request ?& keys
     or request-(keys||array['operation_id','tournament_id'])<>'{}'::jsonb
     or exists(select 1 from unnest(array['game_id','duel_id','player_id','result_id','winner']) k
       where request ? k and jsonb_typeof(request->k) is distinct from 'string')
     or exists(select 1 from unnest(array['window_no','bet_version','attempt_no','elapsed_cs']) k
       where request ? k and (jsonb_typeof(request->k) is distinct from 'number' or request->>k !~ '^[0-9]+$'))
     then return jingle.failure('invalid_input'); end if;
  select * into game from jingle.games where tournament_id=room.id and id=room.current_game_id;
  select * into active from jingle.duels where tournament_id=room.id and id=room.current_duel_id;
  select * into duel from jingle.duels where tournament_id=room.id and id=(request->>'duel_id')::uuid;
  if request ? 'duel_id' and duel.id is null then return jingle.failure('access_denied'); end if;
  public_change := host_action;

  case rpc
    when 'duel_step' then
      failure:=jingle.act_on_duel(room,game,duel,request,operation);
      if action='restart_timer' and duel.status='playing' then
        public_change:=false;
        select auth_user_id into restarted_actor from jingle.players
          where tournament_id=room.id and id=(request->>'player_id')::uuid;
      end if;
    when 'confirm_result' then
      if room.phase<>'running' or not jingle.supports_duel(duel.code) or duel.id is distinct from active.id
        or game.id is distinct from (request->>'game_id')::uuid
        or duel.status<>'review' or duel.draft->>'type' is distinct from 'played' then failure:='wrong_phase';
      else perform jingle.settle_duel(room,duel,duel.draft,operation);
      end if;
    when 'tournament_step' then
      if action='undo_result' and room.last_result->>'duel_id' is not null then
        failure:=jingle.undo_timer_result(room,active,(request->>'result_id')::uuid,operation);
      elsif action='undo_result' then
        if not room.undo_open or room.phase<>'running' or active.status not in ('queued','betting_open','locked')
           or (request->>'result_id')::uuid is distinct from (room.last_result->>'result_id')::uuid then
          failure:='undo_closed';
        else
          if active.status in ('betting_open','locked') then
            perform jingle.refund_window(active,operation);
            update jingle.duels set status='queued' where id=active.id;
          end if;
          update jingle.tournaments set current_duel_id=null where id=room.id;
          room.current_duel_id := null;
          select code into previous_code from jingle.games where tournament_id=room.id and id=(room.last_result->>'game_id')::uuid;
          if jingle.supports_casino(previous_code) then
            failure:=jingle.reverse_casino(room,game,(request->>'result_id')::uuid,operation);
          else
            failure:=jingle.rum_reverse(room,game,(request->>'result_id')::uuid,operation);
          end if;
          if failure is not null then raise exception using errcode='J0001',message=failure; end if;
          update jingle.tournaments set current_duel_id=null,
            resume_after_correction=jsonb_build_object('game_id',active.game_id,'duel_id',active.id,'reopen_bets',active.status in ('betting_open','locked'))
          where id=room.id;
        end if;
      else failure:=jingle.timer_progress(room,game,active,request); end if;
    when 'write_bet' then
      select exists(select 1 from jingle.bets b where b.duel_id=duel.id and b.window_no=duel.window_no
        and b.bettor_id=caller.id and b.status='open') into original_open;
      failure:=jingle.write_ticket(room,duel,caller,request,operation);
      actual_open := action='set';
    when 'submit_timer' then
      if room.phase<>'running' or duel.code is distinct from 'internal_timer' or duel.id is distinct from active.id then
        failure:='attempt_expired';
      else
        failure:=jingle.stop_timer(duel,caller,request);
        public_change:=exists(select 1 from jingle.duels d where d.id=duel.id and d.status='review');
      end if;
    else failure:='invalid_input';
  end case;
  if failure is not null then return jingle.failure(failure); end if;
  update jingle.tournaments set control_version=control_version+case when host_action or public_change then 1 else 0 end,
    receipts=receipts||jsonb_build_object(operation::text,jsonb_build_object('actor',actor,'fingerprint',fingerprint))
  where id=room.id;
  if public_change then perform jingle.refresh_duel_audiences(room);
  else
    perform jingle.send_refresh(jingle.player_topic(room.id,actor));
    if restarted_actor is not null and restarted_actor is distinct from actor then
      perform jingle.send_refresh(jingle.player_topic(room.id,restarted_actor));
    end if;
    if rpc='write_bet' and original_open<>actual_open then
      select auth_user_id into organizer from jingle.players where tournament_id=room.id and role='organizer';
      if organizer is distinct from actor then perform jingle.send_refresh(jingle.player_topic(room.id,organizer)); end if;
      perform jingle.send_refresh(jingle.tv_topic(room.tv_invite_hash));
    end if;
  end if;
  return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',false));
exception when invalid_text_representation or numeric_value_out_of_range then
  return jingle.failure('invalid_input');
when sqlstate 'J0001' then
  return jingle.failure(sqlerrm);
end;
$$;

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
      'can_undo_step',coalesce(jsonb_array_length(duel.undo_stack)>0 and (
        (duel.code='memory' and duel.status='review' and duel.draft->>'type'='played')
        or (duel.code='air_hockey' and duel.status in ('playing','review') and duel.state->'matches' is not null)
      ),false),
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
  elsif duel.code='air_hockey' and duel.status in ('playing','review') and duel.state->'matches' is not null then
    return jsonb_build_object('scene','duel','contestants',jingle.duel_choices(duel,
        jingle.hockey_lineup(duel.assigned_ids,duel.available_ids),false),
      'bets',jingle.shown_tickets(duel,false),'starts',null,'matches',duel.state->'matches');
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

commit;
