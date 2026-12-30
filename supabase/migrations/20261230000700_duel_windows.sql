create function jingle.next_group(game_id uuid)
returns uuid language sql stable set search_path = '' as $$
  select id from jingle.duels d where d.game_id = $1 and d.status = 'queued'
  order by queue_position limit 1;
$$;

create function jingle.timer_schedule(room jingle.tournaments, game jingle.games)
returns text language plpgsql set search_path = '' as $$
declare
  ordered uuid[];
  group_ids uuid[];
  n integer;
  first_trio integer;
  offset_no integer := 1;
  position integer;
begin
  if room.phase <> 'running' or game.code is distinct from 'internal_timer' or game.status <> 'intro'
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

create function jingle.post_duel(duel jingle.duels, person uuid, operation uuid, result uuid,
  bet_id uuid, reason text, delta integer, reversed uuid default null)
returns void language plpgsql set search_path = '' as $$
declare
  new_balance integer;
begin
  if delta = 0 then return; end if;
  update jingle.players set balance=balance+delta where tournament_id=duel.tournament_id and id=person
    returning balance into new_balance;
  insert into jingle.transactions(tournament_id,player_id,game_id,duel_id,operation_id,
    result_id,bet_id,reason,delta,balance_after,reverses_id)
  values(duel.tournament_id,person,duel.game_id,duel.id,operation,result,bet_id,reason,delta,new_balance,reversed);
end;
$$;

create function jingle.refund_window(duel jingle.duels, operation uuid, result uuid default null, picks uuid[] default null)
returns void language plpgsql set search_path = '' as $$
declare ticket jingle.bets;
begin
  for ticket in
    update jingle.bets b set status='refunded',return_amount=b.stake,version=b.version+1
    where b.tournament_id=duel.tournament_id and b.duel_id=duel.id and b.window_no=duel.window_no
      and b.status in ('open','locked') and (picks is null or b.pick_id=any(picks))
    returning b.*
  loop
    perform jingle.post_duel(duel,ticket.bettor_id,operation,result,ticket.id,'refund',ticket.stake);
  end loop;
end;
$$;

create function jingle.reveal_window(duel jingle.duels)
returns void language plpgsql set search_path = '' as $$
declare ids jsonb;
begin
  update jingle.bets b set status='locked'
  where b.duel_id=duel.id and b.tournament_id=duel.tournament_id and b.window_no=duel.window_no and b.status='open';
  select coalesce(jsonb_agg(b.id),'[]'::jsonb) into ids from jingle.bets b
  join jingle.games g on g.id=duel.game_id
  where b.duel_id=duel.id and b.window_no=duel.window_no and b.status='locked'
    and not coalesce((g.state->'revealed_bet_ids') ? b.id::text,false);
  update jingle.games g set state=jsonb_set(g.state,'{revealed_bet_ids}',
    coalesce(g.state->'revealed_bet_ids','[]'::jsonb)||ids) where g.id=duel.game_id;
end;
$$;

create function jingle.open_window(duel jingle.duels, available uuid[])
returns void language plpgsql set search_path = '' as $$
begin
  update jingle.duels set status='betting_open',window_no=window_no+1,available_ids=available,
    before_betting=coalesce((select jsonb_object_agg(p.id,p.balance) from jingle.players p
      where p.tournament_id=duel.tournament_id and p.id=any(duel.assigned_ids)),'{}'::jsonb)
  where id=duel.id;
  update jingle.games set status='playing',started_at=coalesce(started_at,statement_timestamp()) where id=duel.game_id;
  update jingle.tournaments set current_game_id=duel.game_id,current_duel_id=duel.id,stage_at=statement_timestamp()
    where id=duel.tournament_id;
end;
$$;

create function jingle.write_ticket(room jingle.tournaments, duel jingle.duels, player jingle.players, request jsonb, operation uuid)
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
       or coalesce(request->>'stake','') not in ('10','20') then return 'invalid_input'; end if;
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

create or replace function jingle.visible_postings(p_tournament uuid, p_player uuid, show_private boolean)
returns setof jingle.transactions language sql stable set search_path = '' as $$
  with revealed as (
    select b.id,b.stake,max(t.seq) as stake_seq
    from jingle.bets b join jingle.duels d on d.id=b.duel_id and d.tournament_id=b.tournament_id
      join jingle.games g on g.id=d.game_id and g.tournament_id=b.tournament_id
      join jingle.transactions t on t.bet_id=b.id and t.tournament_id=b.tournament_id and t.reason='stake'
    where b.tournament_id=p_tournament and b.bettor_id=p_player and (g.state->'revealed_bet_ids') ? b.id::text
    group by b.id,b.stake
  )
  select t.id,t.created_at,t.tournament_id,t.seq,t.player_id,t.game_id,t.duel_id,t.bet_id,t.operation_id,
    t.result_id,t.reason,case when not show_private and t.seq=r.stake_seq then -r.stake else t.delta end,
    t.balance_after,t.reverses_id
  from jingle.transactions t left join revealed r on r.id=t.bet_id
  where t.tournament_id=p_tournament and t.player_id=p_player and (
    show_private or t.bet_id is null or t.seq=r.stake_seq
    or (t.seq>r.stake_seq and t.reason in ('refund','return','reversal'))
  );
$$;
