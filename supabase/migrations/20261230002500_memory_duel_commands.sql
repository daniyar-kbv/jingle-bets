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
    when 'undo_step' then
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
      else '{}'::text[] end
    when 'write_bet' then array['duel_id','window_no','bet_version','action']||case
      when action='set' then array['pick_id','stake'] else '{}'::text[] end
    when 'submit_timer' then array['duel_id','attempt_no','elapsed_cs']
  end;
  if host_action then keys := keys||array['control_version']; end if;
  if keys is null or not request ?& keys
     or request-(keys||array['operation_id','tournament_id'])<>'{}'::jsonb
     or exists(select 1 from unnest(array['game_id','duel_id','player_id','result_id']) k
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

create or replace function jingle.roulette_tournament_step(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  room jingle.tournaments;
  action text:=p_request->>'action';
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  select * into room from jingle.tournaments where id=(p_request->>'tournament_id')::uuid for update;
  if action='issue_chips' or (action='undo_result' and room.current_duel_id is null and exists(select 1 from jingle.games g
    where g.id=(room.last_result->>'game_id')::uuid and jingle.supports_casino(g.code))) then
    return jingle.casino_command('tournament_step',p_request);
  end if;
  return jingle.timer_tournament_step(p_request);
exception when invalid_text_representation then return jingle.failure('invalid_input');
end;
$$;

create or replace function jingle.settle_casino(room jingle.tournaments, game jingle.games, operation uuid)
returns text language plpgsql set search_path='' as $$
declare
  result_id uuid:=gen_random_uuid();
  posted_at timestamptz:=statement_timestamp();
  baseline jsonb:=coalesce(jingle.last_payload(room)->'after','[]'::jsonb);
begin
  if game.status<>'review' or game.draft->>'type' is distinct from 'casino' then return 'wrong_phase'; end if;
  with postings as (
    select key::uuid as player_id,value::integer as closing,value::integer-(game.state->'opening'->>key)::integer as delta
    from jsonb_each_text(game.draft->'closing')
  ), changed as (
    update jingle.players p set balance=postings.closing from postings
    where p.tournament_id=room.id and p.id=postings.player_id and postings.delta<>0
    returning p.id,p.balance,postings.delta
  ) insert into jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after)
    select room.id,id,game.id,operation,result_id,'casino_close',delta,balance from changed;
  update jingle.games set status='completed',completed_at=posted_at,
    result=jsonb_build_object('id',result_id,'outcome',game.draft,'confirmed_at',posted_at,
      'before',baseline,'after',jingle.rum_standings(room.id),'awards','{}'::jsonb) where id=game.id;
  perform jingle.resume_duel_cursor(room.id,room.resume_after_correction,game.id,null);
  update jingle.tournaments set last_result=jsonb_build_object('game_id',game.id,'duel_id',null,'result_id',result_id),
    undo_open=true,stage_at=posted_at where id=room.id;
  return null;
end;
$$;
