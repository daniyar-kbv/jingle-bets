-- Extend the existing physical-chip settlement to Blackjack without changing the wire contract.

alter function jingle.roulette_allocation(jsonb) rename to casino_allocation;
alter function jingle.issue_roulette(jingle.tournaments,jingle.games,uuid) rename to issue_casino;
alter function jingle.roulette_count(jingle.games,jingle.players,jsonb,boolean) rename to casino_count;
alter function jingle.roulette_stage(jingle.tournaments,jingle.games,text) rename to casino_stage;
alter function jingle.settle_roulette(jingle.tournaments,jingle.games,uuid) rename to settle_casino;
alter function jingle.reverse_roulette(jingle.tournaments,jingle.games,uuid,uuid) rename to reverse_casino;
alter function jingle.roulette_command(text,jsonb) rename to casino_command;

create function jingle.supports_casino(code text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(code in ('card_roulette','blackjack'),false);
$$;

create or replace function jingle.issue_casino(room jingle.tournaments, game jingle.games, operation uuid)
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
  stacks:=jingle.casino_allocation(opening);
  insert into jingle.submissions(tournament_id,game_id,player_id,kind)
    select room.id,game.id,id,'count' from unnest(issued_players) id;
  update jingle.games set status='playing',roster=issued_players,started_at=statement_timestamp(),
    state=jsonb_build_object('stage','issued','opening',opening,'stacks',stacks,'shortage',stacks is null) where id=game.id;
  update jingle.tournaments set stage_at=statement_timestamp(),undo_open=false where id=room.id;
  return null;
end;
$$;

create or replace function jingle.reverse_casino(room jingle.tournaments, cursor_game jingle.games, target uuid, operation uuid)
returns text language plpgsql set search_path='' as $$
declare
  settled jingle.games;
begin
  if not room.undo_open or room.current_duel_id is not null or target is distinct from (room.last_result->>'result_id')::uuid
    then return 'undo_closed'; end if;
  select * into settled from jingle.games where tournament_id=room.id and id=(room.last_result->>'game_id')::uuid;
  if not jingle.supports_casino(settled.code) or settled.status<>'completed' or (settled.result->>'id')::uuid is distinct from target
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

create or replace function jingle.casino_command(rpc text, request jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  actor uuid:=auth.uid();
  room jingle.tournaments;
  game jingle.games;
  caller jingle.players;
  operation uuid;
  action text:=request->>'action';
  keys text[];
  receipt jsonb;
  fingerprint text;
  failure text;
  changed_actor uuid;
  host_actor uuid;
  private_change boolean:=false;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object' or jsonb_typeof(request->'tournament_id') is distinct from 'string'
    or jsonb_typeof(request->'operation_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
  operation:=(request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id=(request->>'tournament_id')::uuid for update;
  if room.id is null then return jingle.failure('access_denied'); end if;
  receipt:=room.receipts->operation::text;
  fingerprint:=jingle.digest_text(jsonb_build_array(rpc,request)::text);
  if receipt is not null then
    if receipt->>'actor'=actor::text and receipt->>'fingerprint'=fingerprint then
      return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',true));
    end if;
    return jingle.failure('operation_conflict');
  end if;
  select * into caller from jingle.players where tournament_id=room.id and auth_user_id=actor;
  if caller.id is null or (rpc<>'submit_count' and caller.role<>'organizer') then return jingle.failure('access_denied'); end if;
  if rpc<>'submit_count' then
    if jsonb_typeof(request->'control_version') is distinct from 'number' or request->>'control_version' !~ '^[0-9]+$'
      then return jingle.failure('invalid_input'); end if;
    if room.control_version<>(request->>'control_version')::integer then return jingle.failure('stale_state'); end if;
  end if;
  keys:=case rpc
    when 'submit_count' then array['game_id','count_version','total']
    when 'confirm_result' then array['game_id','duel_id']
    when 'tournament_step' then case action
      when 'issue_chips' then array['action','game_id'] when 'undo_result' then array['action','result_id'] end
    when 'casino_step' then case
      when action in ('play','collect','review','resume_collection') then array['action','game_id']
      when action in ('correct','collect_early') then array['action','game_id','player_id','count_version','total']
      when action='mark' then array['action','game_id','player_id','count_version','checked'] end
  end;
  if keys is null then return jingle.failure('invalid_input'); end if;
  if rpc<>'submit_count' then keys:=keys||array['control_version']; end if;
  if not request ?& keys or request-(keys||array['tournament_id','operation_id'])<>'{}'::jsonb
     or (request ? 'game_id' and jsonb_typeof(request->'game_id') is distinct from 'string')
     or (request ? 'result_id' and jsonb_typeof(request->'result_id') is distinct from 'string')
     or (rpc='confirm_result' and jsonb_typeof(request->'duel_id') is distinct from 'null') then
    return jingle.failure('invalid_input');
  end if;
  if room.phase<>'running' then return jingle.failure('wrong_phase'); end if;
  select * into game from jingle.games where id=room.current_game_id and tournament_id=room.id;
  if action='undo_result' and rpc='tournament_step' then
    failure:=jingle.reverse_casino(room,game,(request->>'result_id')::uuid,operation);
  else
    if not jingle.supports_casino(game.code) or game.id is distinct from (request->>'game_id')::uuid
      then return jingle.failure('wrong_phase'); end if;
    case rpc
      when 'tournament_step' then failure:=jingle.issue_casino(room,game,operation);
      when 'confirm_result' then failure:=jingle.settle_casino(room,game,operation);
      when 'submit_count' then
        failure:=jingle.casino_count(game,caller,request,true);
        private_change:=true;
        changed_actor:=actor;
      when 'casino_step' then
        if action in ('correct','collect_early','mark') then
          failure:=jingle.casino_count(game,caller,request,false);
          private_change:=true;
          select auth_user_id into changed_actor from jingle.players where tournament_id=room.id and id=(request->>'player_id')::uuid;
        else failure:=jingle.casino_stage(room,game,action);
        end if;
    end case;
  end if;
  if failure is not null then return jingle.failure(failure); end if;
  update jingle.tournaments set control_version=control_version+case when private_change then 0 else 1 end,
    receipts=receipts||jsonb_build_object(operation::text,jsonb_build_object('actor',actor,'fingerprint',fingerprint)) where id=room.id;
  if private_change then
    select auth_user_id into host_actor from jingle.players where tournament_id=room.id and role='organizer';
    perform jingle.send_refresh(jingle.player_topic(room.id,host_actor));
    if changed_actor is distinct from host_actor then perform jingle.send_refresh(jingle.player_topic(room.id,changed_actor)); end if;
  else perform jingle.refresh_duel_audiences(room);
  end if;
  return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',false));
exception when invalid_text_representation or numeric_value_out_of_range then
  return jingle.failure('invalid_input');
end;
$$;

create or replace function public.casino_step(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.casino_command('casino_step',p_request);
$$;

create or replace function public.submit_count(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.casino_command('submit_count',p_request);
$$;

create or replace function jingle.roulette_tournament_step(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  room jingle.tournaments;
  action text:=p_request->>'action';
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  select * into room from jingle.tournaments where id=(p_request->>'tournament_id')::uuid for update;
  if action='issue_chips' or (action='undo_result' and exists(select 1 from jingle.games g
    where g.id=(room.last_result->>'game_id')::uuid and jingle.supports_casino(g.code))) then
    return jingle.casino_command('tournament_step',p_request);
  end if;
  return jingle.timer_tournament_step(p_request);
exception when invalid_text_representation then return jingle.failure('invalid_input');
end;
$$;

create or replace function public.confirm_result(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  if exists(select 1 from jingle.games g where g.id=(p_request->>'game_id')::uuid
    and g.tournament_id=(p_request->>'tournament_id')::uuid and jingle.supports_casino(g.code)) then
    return jingle.casino_command('confirm_result',p_request);
  end if;
  return jingle.timer_confirm_result(p_request);
exception when invalid_text_representation then return jingle.failure('invalid_input');
end;
$$;

create or replace function jingle.roulette_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb:=jingle.recovery_state(p_tournament_id);
  game jingle.games;
  stage text;
  count_row jingle.submissions;
  sheet jsonb;
begin
  if view#>>'{data,phase}' is distinct from 'running' or not jingle.supports_casino(view#>>'{data,game}') then
    return view;
  end if;
  select * into game from jingle.games where id=(view#>>'{data,game_id}')::uuid and tournament_id=p_tournament_id;
  stage:=game.state->>'stage';
  if stage is null or game.status='completed' then return view; end if;

  if view#>>'{data,personal,screen}'='playing' and stage in ('collecting','review') then
    select * into count_row from jingle.submissions where game_id=game.id and kind='count'
      and player_id=(view#>>'{data,personal,me,id}')::uuid;
    if count_row.id is not null then
      view:=jsonb_set(view,'{data,personal,task}',jsonb_build_object('kind','count','game_id',game.id,
        'value',count_row.value,'version',count_row.version,
        'editable',stage='collecting' and not count_row.early and not count_row.corrected));
    end if;
  end if;
  if jsonb_typeof(view#>'{data,control}')='object' then
    select coalesce(jsonb_agg(jsonb_build_object('player_id',s.player_id,'opening',game.state->'opening'->s.player_id::text,
      'value',s.value,'version',s.version,'checked',s.checked,'early',s.early,'corrected',s.corrected) order by p.created_at,p.id),
      '[]'::jsonb) into sheet
    from jingle.submissions s join jingle.players p on p.tournament_id=game.tournament_id and p.id=s.player_id
    where s.game_id=game.id and s.kind='count';
    view:=jsonb_set(view,'{data,control}',view#>'{data,control}'||jsonb_build_object(
      'casino_stage',stage,'count_sheet',sheet,'allocation',game.state->'stacks','shortage',game.state->'shortage'));
  end if;
  return view;
end;
$$;

create or replace function jingle.roulette_tv(p_tournament_id uuid,p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  room jingle.tournaments;
  game jingle.games;
  settled jingle.games;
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
    if statement_timestamp()<at+interval '5 seconds' then
      scene:=jsonb_build_object('scene','result','outcome','casino','winning_team',null,
        'winner',null,'bets','[]'::jsonb,'awards','[]'::jsonb);
      upcoming:=jingle.rum_table(room.id,settled.result->'before');
    elsif game.id=settled.id or game.status='skipped' or statement_timestamp()<at+interval '10 seconds' then
      scene:=jingle.rum_table(room.id,settled.result->'before');
      at:=at+interval '5 seconds';
      if game.id<>settled.id and game.status<>'skipped' then upcoming:=jsonb_build_object('scene','intro','game',game.code); end if;
    else
      scene:=jsonb_build_object('scene','intro','game',game.code);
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
