-- Search exact stacks against the remaining common inventory. Larger denominations
-- are tried first after the optional change reservation. Failure backtracks across players.
create function jingle.match_chip_stacks(amounts integer[], ids uuid[], supply integer[],
  person integer, denomination integer, remainder integer, stack jsonb, plan jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  values integer[] := array[1000,500,100,50,20,10,5];
  remaining integer[];
  matched jsonb;
  maximum integer;
  minimum integer;
  lower_capacity integer;
  whole_capacity integer;
  future integer;
  odd_stacks integer;
begin
  if remainder=0 then
    if person=cardinality(ids) then return jsonb_set(plan,array[ids[person]::text],stack); end if;
    return jingle.match_chip_stacks(amounts,ids,supply,person+1,1,amounts[person+1],
      plan->ids[person+1]::text,jsonb_set(plan,array[ids[person]::text],stack));
  end if;
  if denomination>7 then return null; end if;
  if denomination=1 then
    select sum(supply[i]*values[i]) into whole_capacity from generate_subscripts(values,1) i;
    select coalesce(sum(amounts[i]),0),count(*) filter(where amounts[i]%10=5)
      into future,odd_stacks from generate_subscripts(amounts,1) i where i>person;
    if remainder+future>whole_capacity or odd_stacks+(case when remainder%10=5 then 1 else 0 end)>supply[7] then
      return null;
    end if;
  end if;
  select coalesce(sum(supply[i]*values[i]),0) into lower_capacity
    from generate_subscripts(values,1) i where i>denomination;
  maximum:=least(remainder/values[denomination],supply[denomination]);
  minimum:=greatest(0,(remainder-lower_capacity+values[denomination]-1)/values[denomination]);
  for quantity in reverse maximum..minimum loop
    remaining:=supply;
    remaining[denomination]:=remaining[denomination]-quantity;
    matched:=jingle.match_chip_stacks(amounts,ids,remaining,person,denomination+1,
      remainder-quantity*values[denomination],case when quantity=0 then stack else
        stack||jsonb_build_object(values[denomination]::text,quantity) end,plan);
    if matched is not null then return matched; end if;
  end loop;
  return null;
end;
$$;

create function jingle.roulette_allocation(opening jsonb)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  stock integer[] := array[20,20,60,40,40,100,20];
  reserved integer[] := stock;
  ids uuid[];
  amounts integer[];
  remainder integer[];
  blank jsonb;
  change_plan jsonb := '{}'::jsonb;
  matched jsonb;
  tens integer;
  twenties integer;
begin
  if opening='{}'::jsonb then return opening; end if;
  if exists(select 1 from jsonb_each_text(opening) entry where entry.value::integer%5<>0)
     or (select sum(entry.value::integer) from jsonb_each_text(opening) entry)>39900 then return null; end if;
  select array_agg(key::uuid order by value::integer,key),array_agg(value::integer order by value::integer,key),
    jsonb_object_agg(key,'{}'::jsonb) into ids,amounts,blank from jsonb_each_text(opening);
  remainder:=amounts;
  for i in 1..cardinality(ids) loop
    tens:=least(3,amounts[i]/10,reserved[6]);
    twenties:=least(1,(amounts[i]-10*tens)/20,reserved[5]);
    reserved[6]:=reserved[6]-tens;
    reserved[5]:=reserved[5]-twenties;
    remainder[i]:=amounts[i]-10*tens-20*twenties;
    change_plan:=change_plan||jsonb_build_object(ids[i]::text,jsonb_strip_nulls(jsonb_build_object(
      '10',nullif(tens,0),'20',nullif(twenties,0))));
  end loop;
  matched:=jingle.match_chip_stacks(remainder,ids,reserved,1,1,remainder[1],'{}'::jsonb,blank);
  if matched is not null then
    return (select jsonb_object_agg(key,coalesce(stacks,'{}'::jsonb)) from (
      select m.key,(select jsonb_object_agg(chip,sum_count) from (
        select part.key as chip,sum(part.value::integer) as sum_count
        from (select * from jsonb_each_text(m.value) union all
          select * from jsonb_each_text(change_plan->m.key)) part group by part.key
      ) combined) as stacks from jsonb_each(matched) m
    ) full_plan);
  end if;
  return jingle.match_chip_stacks(amounts,ids,stock,1,1,amounts[1],'{}'::jsonb,blank);
end;
$$;

create function jingle.issue_roulette(room jingle.tournaments, game jingle.games, operation uuid)
returns text language plpgsql set search_path='' as $$
declare
  issued_players uuid[];
  opening jsonb;
  stacks jsonb;
begin
  if game.status<>'intro' or game.started_at is not null or not jingle.playback_done(room,game) then return 'wrong_phase'; end if;
  select coalesce(array_agg(id order by created_at,id),'{}') into issued_players from jingle.players
    where tournament_id=room.id and status='active' and id=any(game.roster);
  if cardinality(issued_players)=0 then return 'not_eligible'; end if;

  with credited as (update jingle.players set balance=10 where id=any(issued_players) and balance=0 returning id)
  insert into jingle.transactions(tournament_id,player_id,game_id,operation_id,reason,delta,balance_after)
    select room.id,id,game.id,operation,'casino_credit',10,10 from credited;
  select jsonb_object_agg(id,balance) into opening from jingle.players where id=any(issued_players);
  stacks:=jingle.roulette_allocation(opening);
  insert into jingle.submissions(tournament_id,game_id,player_id,kind)
    select room.id,game.id,id,'count' from unnest(issued_players) id;
  update jingle.games set status='playing',roster=issued_players,started_at=statement_timestamp(),
    state=jsonb_build_object('stage','issued','opening',opening,'stacks',stacks,'shortage',stacks is null) where id=game.id;
  update jingle.tournaments set stage_at=statement_timestamp(),undo_open=false where id=room.id;
  return null;
end;
$$;

create function jingle.roulette_count(game jingle.games, caller jingle.players, request jsonb, self_report boolean)
returns text language plpgsql set search_path='' as $$
declare
  action text:=case when not self_report then request->>'action' end;
  stage text:=game.state->>'stage';
  player uuid:=case when self_report then caller.id else (request->>'player_id')::uuid end;
  count_row jingle.submissions;
  total integer;
begin
  if action='collect_early' and not self_report then
    if stage not in ('issued','playing','collecting') then return 'wrong_phase'; end if;
  elsif stage is distinct from 'collecting' then return 'wrong_phase'; end if;
  if not self_report and jsonb_typeof(request->'player_id') is distinct from 'string' then return 'invalid_input'; end if;
  if jsonb_typeof(request->'count_version') is distinct from 'number' or request->>'count_version' !~ '^[0-9]+$'
     then return 'invalid_input'; end if;
  if action='mark' and not self_report then
    if jsonb_typeof(request->'checked') is distinct from 'boolean' then return 'invalid_input'; end if;
  else
    if jsonb_typeof(request->'total') is distinct from 'number' or request->>'total' !~ '^[0-9]+$'
      then return 'invalid_input'; end if;
    total:=(request->>'total')::integer;
    if total%5<>0 then return 'invalid_input'; end if;
  end if;
  select * into count_row from jingle.submissions s where s.game_id=game.id and s.player_id=player and s.kind='count';
  if count_row.id is null then return 'not_eligible'; end if;
  if count_row.version<>(request->>'count_version')::integer then return 'stale_state'; end if;
  if self_report and (caller.status<>'active' or count_row.early or count_row.corrected) then return 'not_eligible'; end if;
  if action='collect_early' and (count_row.early or not exists(select 1 from jingle.players p
    where p.id=player and p.tournament_id=game.tournament_id and p.status='withdrawn')) then return 'not_eligible'; end if;
  if action='mark' and not self_report then
    update jingle.submissions set checked=(request->>'checked')::boolean,version=version+1 where id=count_row.id;
  else
    update jingle.submissions set value=total,version=version+1,checked=coalesce(action='collect_early',false),
      early=early or coalesce(action='collect_early',false),corrected=not self_report where id=count_row.id;
  end if;
  return null;
end;
$$;

create function jingle.roulette_stage(room jingle.tournaments, game jingle.games, action text)
returns text language plpgsql set search_path='' as $$
declare
  stage text:=game.state->>'stage';
  next_stage text;
  closing jsonb;
  frozen jsonb;
begin
  case action
    when 'play' then
      if stage is distinct from 'issued' then return 'wrong_phase'; end if;
      next_stage:='playing';
    when 'collect' then
      if stage is distinct from 'playing' then return 'wrong_phase'; end if;
      next_stage:='collecting';
    when 'review' then
      if stage is distinct from 'collecting' then return 'wrong_phase'; end if;
      if exists(select 1 from jingle.submissions where game_id=game.id and kind='count' and value is null)
        then return 'counts_incomplete'; end if;
      select jsonb_object_agg(player_id,value) into closing from jingle.submissions where game_id=game.id and kind='count';
      if closing is null then return 'counts_incomplete'; end if;
      next_stage:='review';
      frozen:=jsonb_build_object('type','casino','closing',closing);
    when 'resume_collection' then
      if stage is distinct from 'review' or game.status<>'review' then return 'wrong_phase'; end if;
      next_stage:='collecting';
    else return 'invalid_input';
  end case;
  update jingle.games set state=jsonb_set(state,'{stage}',to_jsonb(next_stage)),draft=frozen,
    status=case when next_stage='review' then 'review' else 'playing' end where id=game.id;
  update jingle.tournaments set stage_at=statement_timestamp() where id=room.id;
  return null;
end;
$$;

create function jingle.settle_roulette(room jingle.tournaments, game jingle.games, operation uuid)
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
  update jingle.tournaments set current_game_id=coalesce((room.resume_after_correction->>'game_id')::uuid,game.id),
    resume_after_correction=null,last_result=jsonb_build_object('game_id',game.id,'duel_id',null,'result_id',result_id),
    undo_open=true,stage_at=posted_at where id=room.id;
  return null;
end;
$$;

create function jingle.reverse_roulette(room jingle.tournaments, cursor_game jingle.games, target uuid, operation uuid)
returns text language plpgsql set search_path='' as $$
declare
  settled jingle.games;
begin
  if not room.undo_open or room.current_duel_id is not null or target is distinct from (room.last_result->>'result_id')::uuid
    then return 'undo_closed'; end if;
  select * into settled from jingle.games where tournament_id=room.id and id=(room.last_result->>'game_id')::uuid;
  if settled.code is distinct from 'card_roulette' or settled.status<>'completed' or (settled.result->>'id')::uuid is distinct from target
    then return 'undo_closed'; end if;
  with postings as (select id,player_id,delta from jingle.transactions
    where tournament_id=room.id and result_id=target and reason='casino_close'), changed as (
    update jingle.players p set balance=p.balance-postings.delta from postings
    where p.tournament_id=room.id and p.id=postings.player_id
    returning p.id,p.balance,postings.delta,postings.id as posting_id
  ) insert into jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after,reverses_id)
    select room.id,id,settled.id,operation,target,'reversal',-delta,balance,posting_id from changed;
  update jingle.games set status='review',draft=settled.result->'outcome',result=null,completed_at=null where id=settled.id;
  update jingle.tournaments set current_game_id=settled.id,last_result=jingle.latest_settlement(room.id),undo_open=false,
    resume_after_correction=case when cursor_game.id<>settled.id then
      jsonb_build_object('game_id',cursor_game.id,'duel_id',null,'reopen_bets',false) end,
    stage_at=statement_timestamp() where id=room.id;
  return null;
end;
$$;
