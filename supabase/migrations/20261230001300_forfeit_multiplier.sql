create or replace function jingle.open_window(duel jingle.duels, available uuid[])
returns void language plpgsql set search_path = '' as $$
begin
  update jingle.duels set status='betting_open',window_no=window_no+1,available_ids=available,
    before_betting=coalesce((select jsonb_object_agg(p.id,p.balance) from jingle.players p
      where p.tournament_id=duel.tournament_id and p.id=any(available)),'{}'::jsonb)
  where id=duel.id;
  update jingle.games set status='playing',started_at=coalesce(started_at,statement_timestamp()) where id=duel.game_id;
  update jingle.tournaments set current_game_id=duel.game_id,current_duel_id=duel.id,stage_at=statement_timestamp()
    where id=duel.tournament_id;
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
  if room.phase <> 'running' or game.code is distinct from 'internal_timer' or duel.game_id is distinct from game.id
     or game.id is distinct from (request->>'game_id')::uuid or game.status not in ('intro','playing') then return 'wrong_phase'; end if;
  select status into current_status from jingle.duels where id=room.current_duel_id;
  if duel.id is distinct from room.current_duel_id and (
    action not in ('advance','availability') or duel.id is distinct from next_id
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
      update jingle.tournaments set current_duel_id=null,stage_at=statement_timestamp() where id=room.id;
    when 'start' then
      if duel.status='locked' then
        perform jingle.begin_timer(duel,duel.available_ids,'[]'::jsonb);
      elsif duel.status='review' and duel.draft is null and duel.state is not null then
        tied := jingle.timer_places(duel);
        if tied->'tied' = '[]'::jsonb then return 'wrong_phase'; end if;
        perform jingle.begin_timer(duel,array(select id::uuid from jsonb_array_elements_text(tied->'tied') id),tied->'fixed');
      else return 'wrong_phase';
      end if;
    when 'restart_timer' then
      target := (request->>'player_id')::uuid;
      if duel.status not in ('playing','review') or not coalesce((duel.state->'attempts') ? target::text,false) then
        return 'not_eligible';
      end if;
      update jingle.duels set status='playing',draft=null,attempt_no=duel.attempt_no+1,
        state=jsonb_set(duel.state,array['attempts',target::text],to_jsonb(duel.attempt_no+1)) where id=duel.id;
      update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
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
