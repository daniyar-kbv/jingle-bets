create function jingle.supports_duel(code text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(code in ('internal_timer','memory'),false);
$$;

create function jingle.duel_win_award(code text)
returns integer language sql immutable set search_path='' as $$
  select case when code='memory' then 80 else 40 end;
$$;

create function jingle.duel_stakes(code text)
returns jsonb language sql immutable set search_path='' as $$
  select case when code='memory' then '[10,20,30,40]'::jsonb else '[10,20]'::jsonb end;
$$;

create function jingle.begin_memory(room jingle.tournaments, duel jingle.duels)
returns text language plpgsql set search_path='' as $$
declare starter uuid;
begin
  if duel.status<>'locked' then return 'wrong_phase'; end if;
  if cardinality(duel.available_ids)<2 or exists(select 1 from jingle.players p
    where p.tournament_id=room.id and p.id=any(duel.available_ids) and p.status<>'active') then
    return 'not_eligible';
  end if;
  select id into starter from unnest(duel.available_ids) participant(id) order by random() limit 1;
  update jingle.duels set status='playing',started_at=coalesce(started_at,statement_timestamp()),
    state=jsonb_build_object('starts',starter),draft=null,undo_stack='[]'::jsonb where id=duel.id;
  update jingle.tournaments set undo_open=false,stage_at=statement_timestamp() where id=room.id;
  return null;
end;
$$;
create or replace function jingle.timer_schedule(room jingle.tournaments, game jingle.games)
returns text language plpgsql set search_path = '' as $$
declare
  ordered uuid[];
  group_ids uuid[];
  n integer;
  first_trio integer;
  offset_no integer := 1;
  position integer;
begin
  if room.phase <> 'running' or not jingle.supports_duel(game.code) or game.status <> 'intro'
     or not jingle.playback_done(room,game) then return 'wrong_phase'; end if;
  if game.state->>'schedule_shown' = 'true' then return 'wrong_phase'; end if;
  select array_agg(id order by balance desc,random()) into ordered
  from jingle.players where tournament_id = room.id and id = any(game.roster) and status = 'active';
  n := coalesce(cardinality(ordered),0);
  if n < 2 then return 'not_eligible'; end if;
  if mod(n,2) = 1 then
    select candidate into first_trio from generate_series(1,n-2,2) candidate
    order by (select count(*) from jingle.duels d
      cross join unnest(d.assigned_ids) prior_player
      where d.tournament_id = room.id and d.game_id <> game.id and cardinality(d.assigned_ids)=3
        and prior_player = any(ordered[candidate:candidate+2])), random() limit 1;
  end if;
  position := n / 2;
  while offset_no <= n loop
    group_ids := ordered[offset_no:offset_no+case when offset_no = first_trio then 2 else 1 end];
    insert into jingle.duels(tournament_id,game_id,code,queue_position,assigned_ids,available_ids)
    values (room.id,game.id,game.code,position,group_ids,group_ids);
    offset_no := offset_no + cardinality(group_ids);
    position := position - 1;
  end loop;
  update jingle.games set roster=ordered,state='{"schedule_shown":true,"revealed_bet_ids":[]}' where id=game.id;
  update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
  return null;
end;
$$;

create or replace function jingle.write_ticket(room jingle.tournaments, duel jingle.duels, player jingle.players, request jsonb, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  ticket jingle.bets;
  previous integer;
  size integer;
  pick uuid;
  cancelled boolean := request->>'action'='cancel';
  action text := request->>'action';
begin
  if room.phase <> 'running' or duel.id is distinct from room.current_duel_id or duel.status <> 'betting_open'
     or not jingle.supports_duel(duel.code)
     or request->>'window_no' is distinct from duel.window_no::text then return 'bets_closed'; end if;
  if player.status is distinct from 'active' or player.id=any(duel.assigned_ids) then return 'not_eligible'; end if;
  select * into ticket from jingle.bets b where b.duel_id=duel.id and b.window_no=duel.window_no and b.bettor_id=player.id;
  if request->>'bet_version' is distinct from coalesce(ticket.version,0)::text then return 'stale_state'; end if;
  previous := case when ticket.status='open' then ticket.stake else 0 end;
  if cancelled then
    if previous=0 then return 'not_eligible'; end if;
    update jingle.bets set status='cancelled',version=version+1,return_amount=stake where id=ticket.id;
    perform jingle.post_duel(duel,player.id,operation,null,ticket.id,'refund',previous);
  elsif action='set' then
    if jsonb_typeof(request->'pick_id') is distinct from 'string'
       or jsonb_typeof(request->'stake') is distinct from 'number'
       or not jingle.duel_stakes(duel.code) @> jsonb_build_array(request->'stake') then return 'invalid_input'; end if;
    pick := (request->>'pick_id')::uuid;
    size := (request->>'stake')::integer;
    if not pick=any(duel.available_ids) then return 'not_eligible'; end if;
    if size-previous>player.balance then return 'insufficient_balance'; end if;
    insert into jingle.bets(tournament_id,duel_id,window_no,bettor_id,pick_id,stake,version,status)
    values(room.id,duel.id,duel.window_no,player.id,pick,size,1,'open')
    on conflict(duel_id,window_no,bettor_id) do update
      set pick_id=excluded.pick_id,stake=excluded.stake,version=bets.version+1,status='open',return_amount=null
    returning * into ticket;
    perform jingle.post_duel(duel,player.id,operation,null,ticket.id,
      case when previous=0 then 'stake' else 'stake_edit' end,previous-size);
  else return 'invalid_input';
  end if;
  return null;
end;
$$;

create or replace function jingle.settle_duel(room jingle.tournaments, duel jingle.duels, outcome jsonb, operation uuid)
returns void language plpgsql set search_path = '' as $$
declare
  result_id uuid := gen_random_uuid();
  result_time timestamptz := statement_timestamp();
  winner uuid;
  player_place record;
  ticket jingle.bets;
  gross integer;
  win_award integer := jingle.duel_win_award(duel.code);
  share_second boolean := (select count(*)=2 from jsonb_array_elements(outcome->'places') place where place->>'place'='2');
  award integer;
  awards jsonb := '{}'::jsonb;
  baseline jsonb := coalesce(jingle.last_payload(room)->'after','[]'::jsonb);
begin
  if outcome->>'type'='absent' then
    perform jingle.refund_window(duel,operation,result_id);
  else
    for player_place in
      select p.player_id,p.place from jsonb_to_recordset(outcome->'places') p(player_id uuid,place integer)
    loop
      award := case when player_place.place=1 then win_award
        when player_place.place=2 and cardinality(duel.available_ids)=3 then
          case when share_second then win_award/4 else win_award/2 end
        else 0 end;
      if player_place.place=1 then winner := player_place.player_id; end if;
      if award>0 then
        perform jingle.post_duel(duel,player_place.player_id,operation,result_id,null,'duel_award',award);
        awards := awards||jsonb_build_object(player_place.player_id::text,award);
      end if;
    end loop;
    for ticket in select * from jingle.bets b where b.duel_id=duel.id and b.window_no=duel.window_no and b.status='locked'
    loop
      gross := case when ticket.pick_id=winner
        then ticket.stake * case when outcome->>'type'='forfeit'
          then greatest(2,(select count(*)::integer from jsonb_object_keys(duel.before_betting)))
          else greatest(2,cardinality(duel.available_ids)) end else 0 end;
      update jingle.bets set status=case when gross>0 then 'won' else 'lost' end,return_amount=gross where id=ticket.id;
      perform jingle.post_duel(duel,ticket.bettor_id,operation,result_id,ticket.id,'return',gross);
    end loop;
  end if;

  update jingle.duels set status='settled',started_at=coalesce(started_at,result_time),draft=outcome,
    result=jsonb_build_object('id',result_id,'outcome',outcome,'confirmed_at',result_time,
      'before',baseline,'after',jingle.rum_standings(room.id),'awards',awards)
  where id=duel.id;
  update jingle.games g set status=case when jingle.next_group(g.id) is null then 'completed' else 'playing' end,
    started_at=coalesce(g.started_at,result_time),
    completed_at=case when jingle.next_group(g.id) is null then result_time end
  where g.id=duel.game_id;
  perform jingle.resume_duel_cursor(room.id,room.resume_after_correction,duel.game_id,duel.id);
  update jingle.tournaments set last_result=jsonb_build_object('game_id',duel.game_id,'duel_id',duel.id,'result_id',result_id),
    undo_open=true,stage_at=result_time,tv_rules_until=null where id=room.id;
end;
$$;

create or replace function jingle.undo_timer_result(room jingle.tournaments, active jingle.duels, result_id uuid, operation uuid)
returns text language plpgsql set search_path = '' as $$
declare
  previous jingle.duels;
  posting jingle.transactions;
  resume jsonb;
begin
  if not room.undo_open or room.phase<>'running' or result_id is distinct from (room.last_result->>'result_id')::uuid then
    return 'undo_closed';
  end if;
  select * into previous from jingle.duels where tournament_id=room.id and id=(room.last_result->>'duel_id')::uuid;
  if not jingle.supports_duel(previous.code) or previous.status<>'settled'
     or active.status in ('playing','review') then return 'undo_closed'; end if;
  if room.current_game_id<>previous.game_id or active.id is distinct from previous.id then
    resume := jsonb_build_object('game_id',room.current_game_id,'duel_id',active.id,
      'reopen_bets',coalesce(active.status in ('betting_open','locked'),false));
    if active.status in ('betting_open','locked') then
      perform jingle.refund_window(active,operation);
      update jingle.duels set status='queued' where id=active.id;
    end if;
  end if;
  for posting in select t.* from jingle.transactions t
    where t.tournament_id=room.id and t.result_id=undo_timer_result.result_id and t.reason in ('duel_award','return','refund')
    order by t.seq desc
  loop
    perform jingle.post_duel(previous,posting.player_id,operation,undo_timer_result.result_id,
      posting.bet_id,'reversal',-posting.delta,posting.id);
  end loop;
  update jingle.bets b set status='locked',return_amount=null
  where b.duel_id=previous.id and b.window_no=previous.window_no and (
    b.status in ('won','lost') or (b.status='refunded' and exists(
      select 1 from jingle.transactions t where t.bet_id=b.id and t.result_id=undo_timer_result.result_id and t.reason='refund'
    ))
  );
  update jingle.duels set status='review',result=null where id=previous.id;
  update jingle.games set status='playing',completed_at=null where id=previous.game_id;
  update jingle.tournaments set last_result=jingle.latest_settlement(room.id),undo_open=false,
    resume_after_correction=resume,current_game_id=previous.game_id,current_duel_id=previous.id,
    stage_at=statement_timestamp(),tv_rules_until=null where id=room.id;
  return null;
end;
$$;

create function jingle.memory_result(duel jingle.duels, places jsonb)
returns text language plpgsql set search_path='' as $$
declare
  submitted uuid[];
  ranks integer[];
begin
  if duel.status not in ('playing','review') or duel.state->>'starts' is null then return 'wrong_phase'; end if;
  if jsonb_typeof(places) is distinct from 'array' then return 'invalid_input'; end if;
  if jsonb_array_length(places)<>cardinality(duel.available_ids) or exists(
    select 1 from jsonb_array_elements(places) p where case when jsonb_typeof(p)<>'object' then true else
      p-array['player_id','place']<>'{}'::jsonb or jsonb_typeof(p->'player_id') is distinct from 'string'
      or jsonb_typeof(p->'place') is distinct from 'number' or (p->>'place') not in ('1','2','3') end
  ) then return 'invalid_input'; end if;
  select array_agg(distinct (p->>'player_id')::uuid),array_agg((p->>'place')::integer order by (p->>'place')::integer)
    into submitted,ranks from jsonb_array_elements(places) p;
  if not submitted@>duel.available_ids or not submitted<@duel.available_ids then return 'not_eligible'; end if;
  if not (ranks=array[1,2] or ranks=array[1,2,2] or ranks=array[1,2,3]) then return 'invalid_input'; end if;
  update jingle.duels set undo_stack=undo_stack||jsonb_build_array(duel.draft),
    draft=jsonb_build_object('type','played','places',places),status='review' where id=duel.id;
  return null;
end;
$$;

create function jingle.undo_memory_draft(duel jingle.duels)
returns text language plpgsql set search_path='' as $$
declare previous jsonb;
begin
  if duel.status<>'review' or duel.draft->>'type' is distinct from 'played' or jsonb_array_length(duel.undo_stack)=0
     then return 'wrong_phase'; end if;
  previous:=nullif(duel.undo_stack->-1,'null'::jsonb);
  update jingle.duels set undo_stack=undo_stack-(-1),draft=previous,
    status=case when previous is null then 'playing' else 'review' end where id=duel.id;
  return null;
end;
$$;
