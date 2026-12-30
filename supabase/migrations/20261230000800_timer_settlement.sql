create function jingle.latest_settlement(room_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('game_id',game_id,'duel_id',duel_id,'result_id',result->'id')
  from (
    select g.id as game_id,null::uuid as duel_id,g.result from jingle.games g where g.tournament_id=room_id
    union all
    select d.game_id,d.id,d.result from jingle.duels d where d.tournament_id=room_id
  ) settlements
  where result is not null order by (result->>'confirmed_at')::timestamptz desc limit 1;
$$;

create function jingle.last_payload(room jingle.tournaments)
returns jsonb language sql stable set search_path = '' as $$
  select case when room.last_result->>'duel_id' is null then (
    select result from jingle.games where id=(room.last_result->>'game_id')::uuid and tournament_id=room.id
  ) else (
    select result from jingle.duels where id=(room.last_result->>'duel_id')::uuid and tournament_id=room.id
  ) end;
$$;

create function jingle.resume_duel_cursor(room_id uuid, resume jsonb, settled_game uuid, settled_duel uuid)
returns void language plpgsql set search_path = '' as $$
declare
  saved_game uuid := (resume->>'game_id')::uuid;
  saved_duel uuid := (resume->>'duel_id')::uuid;
  upcoming jingle.duels;
begin
  if (resume->>'reopen_bets')::boolean is true then
    select * into upcoming from jingle.duels where tournament_id=room_id and id=saved_duel;
    perform jingle.open_window(upcoming,upcoming.available_ids);
  end if;
  update jingle.tournaments set current_game_id=coalesce(saved_game,settled_game),
    current_duel_id=case when saved_game is null then settled_duel else saved_duel end,
    resume_after_correction=null where id=room_id;
end;
$$;

create function jingle.settle_duel(room jingle.tournaments, duel jingle.duels, outcome jsonb, operation uuid)
returns void language plpgsql set search_path = '' as $$
declare
  result_id uuid := gen_random_uuid();
  result_time timestamptz := statement_timestamp();
  winner uuid;
  player_place record;
  ticket jingle.bets;
  gross integer;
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
      award := case when player_place.place=1 then 40
        when player_place.place=2 and cardinality(duel.available_ids)=3 then 20 else 0 end;
      if player_place.place=1 then winner := player_place.player_id; end if;
      if award>0 then
        perform jingle.post_duel(duel,player_place.player_id,operation,result_id,null,'duel_award',award);
        awards := awards||jsonb_build_object(player_place.player_id::text,award);
      end if;
    end loop;
    for ticket in select * from jingle.bets b where b.duel_id=duel.id and b.window_no=duel.window_no and b.status='locked'
    loop
      gross := case when ticket.pick_id=winner
        then ticket.stake * greatest(2,cardinality(duel.available_ids)) else 0 end;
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

create function jingle.undo_timer_result(room jingle.tournaments, active jingle.duels, result_id uuid, operation uuid)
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
  if previous.code is distinct from 'internal_timer' or previous.status<>'settled'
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

create function jingle.timer_readings(duel jingle.duels)
returns table(player_id uuid, elapsed_cs integer, error_cs integer) language sql stable set search_path = '' as $$
  select s.player_id,s.value,abs(s.value-(duel.state->>'target_s')::integer*100)
  from jsonb_each_text(duel.state->'attempts') attempt
  join jingle.submissions s on s.tournament_id=duel.tournament_id and s.duel_id=duel.id
    and s.player_id=attempt.key::uuid and s.attempt_no=attempt.value::integer and s.kind='timer'
  order by s.player_id;
$$;

create function jingle.timer_places(duel jingle.duels)
returns jsonb language sql stable set search_path = '' as $$
  with readings as (
    select *, count(*) over(partition by error_cs) as tied,
      row_number() over(order by error_cs,player_id) as placement from jingle.timer_readings(duel)
  ), free_places as (
    select n,row_number() over(order by n) as placement from generate_series(1,cardinality(duel.available_ids)) n
    where not exists(select 1 from jsonb_array_elements(duel.state->'fixed') fixed where (fixed->>'place')::integer=n)
  )
  select jsonb_build_object(
    'tied',coalesce(jsonb_agg(r.player_id order by r.placement) filter(where r.tied>1),'[]'::jsonb),
    'fixed',(duel.state->'fixed')||coalesce(jsonb_agg(
      jsonb_build_object('player_id',r.player_id,'place',f.n) order by f.n) filter(where r.tied=1),'[]'::jsonb)
  )
  from readings r join free_places f using(placement);
$$;

create function jingle.begin_timer(duel jingle.duels,new_contenders uuid[],fixed jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  target integer;
  serial integer := duel.attempt_no+1;
begin
  if duel.state->>'target_s' is null then
    target := 10+floor(random()*51);
  else
    target := 10+floor(random()*50);
    if target >= (duel.state->>'target_s')::integer then target := target+1; end if;
  end if;
  update jingle.duels set status='playing',started_at=coalesce(started_at,statement_timestamp()),
    attempt_no=serial,draft=null,state=jsonb_build_object('target_s',target,'contenders',new_contenders,'fixed',fixed,
      'attempts',(select jsonb_object_agg(id::text,serial) from unnest(new_contenders) id))
  where id=duel.id;
  update jingle.tournaments set undo_open=false,stage_at=statement_timestamp() where id=duel.tournament_id;
end;
$$;

create function jingle.stop_timer(duel jingle.duels, player jingle.players, request jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  attempt integer := (duel.state->'attempts'->>player.id::text)::integer;
  ranking jsonb;
begin
  if duel.status <> 'playing' or attempt is null or attempt::text is distinct from request->>'attempt_no' then
    return 'attempt_expired';
  end if;
  if exists(select 1 from jingle.submissions where duel_id=duel.id and attempt_no=attempt and player_id=player.id) then
    return 'attempt_expired';
  end if;
  insert into jingle.submissions(tournament_id,game_id,player_id,kind,duel_id,attempt_no,value)
  values(duel.tournament_id,duel.game_id,player.id,'timer',duel.id,attempt,(request->>'elapsed_cs')::integer);
  if (select count(*) from jingle.timer_readings(duel))=jsonb_array_length(duel.state->'contenders') then
    ranking := jingle.timer_places(duel);
    update jingle.duels set status='review',draft=case when ranking->'tied'='[]'::jsonb then
      jsonb_build_object('type','played','places',ranking->'fixed') end where id=duel.id;
    update jingle.tournaments set stage_at=statement_timestamp() where id=duel.tournament_id;
  end if;
  return null;
end;
$$;
