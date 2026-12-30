begin;

create or replace function jingle.supports_casino(code text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(code in ('card_roulette','blackjack','holdem'),false);
$$;

create or replace function jingle.issue_casino(room jingle.tournaments, game jingle.games, operation uuid)
returns text language plpgsql set search_path='' as $$
declare
  issued_players uuid[];
  opening jsonb;
  stacks jsonb;
  issued_state jsonb;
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
  issued_state:=jsonb_build_object('stage','issued','opening',opening,'stacks',stacks,'shortage',stacks is null);
  if game.code='holdem' then
    issued_state:=issued_state||jsonb_build_object('first_actor',issued_players[1+floor(random()*cardinality(issued_players))::integer]);
  end if;
  update jingle.games set status='playing',roster=issued_players,started_at=statement_timestamp(),
    state=issued_state where id=game.id;
  update jingle.tournaments set stage_at=statement_timestamp(),undo_open=false where id=room.id;
  return null;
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
      'casino_stage',stage,'count_sheet',sheet,'allocation',game.state->'stacks','shortage',game.state->'shortage',
      'first_actor',game.state->'first_actor'));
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
    scene:=jsonb_build_object('scene','casino','game',game.code,'first_actor',case
      when game.code='holdem' and game.state->>'stage' in ('issued','playing') then (
        select jingle.face(p) from jingle.players p
        where p.tournament_id=room.id and p.id=(game.state->>'first_actor')::uuid
      ) end);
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

create or replace function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb:=jingle.roulette_state(p_tournament_id);
  control jsonb:=view#>'{data,control}';
  room jingle.tournaments;
  embargo boolean;
  finish jsonb;
begin
  if view->>'ok'<>'true' then return view; end if;
  select * into room from jingle.tournaments where id=p_tournament_id;
  embargo:=jingle.final_result_embargo(room);
  if embargo then view:=jsonb_set(view,'{data,personal}','{"screen":"awards"}'::jsonb); end if;
  if jsonb_typeof(control)='object' then
    if room.phase='awards' then finish:=room.finish_state;
    elsif embargo then finish:=jingle.start_podium(room.id,room.stage_at);
    end if;
    if embargo then
      control:=jsonb_set(control,'{roster}',(
        select coalesce(jsonb_agg(jsonb_set(member,'{visible_balance}','null'::jsonb) order by position),'[]'::jsonb)
        from jsonb_array_elements(control->'roster') with ordinality roster(member,position)
      ));
    end if;
    control:=control||jsonb_build_object('can_finish',jingle.can_finish_tournament(room),'finish',finish);
    view:=jsonb_set(view,'{data,control}',control);
  end if;
  return view;
end;
$$;

create or replace function jingle.settled_history(p_tournament_id uuid, p_player_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller jingle.players;
  phase text;
  entries jsonb;
begin
  select * into caller from jingle.players where tournament_id = p_tournament_id and auth_user_id = auth.uid();
  if caller.id is null or (caller.role <> 'organizer' and caller.id is distinct from p_player_id)
     or not exists (select 1 from jingle.players where tournament_id = p_tournament_id and id = p_player_id) then
    return jingle.failure('access_denied');
  end if;

  select t.phase into phase from jingle.tournaments t where t.id = p_tournament_id;
  if phase = 'awards' then return jingle.failure('wrong_phase'); end if;

  select coalesce(jsonb_agg(to_jsonb(visible) order by visible.seq desc), '[]'::jsonb) into entries
  from (
    select row_number() over posting_order as seq, created_at, reason, delta,
      sum(delta) over posting_order as balance_after
    from jingle.visible_postings(p_tournament_id,p_player_id,caller.id=p_player_id) posting
    where phase='finished' or not (
      posting.reason in ('casino_close','reversal') and exists(
        select 1 from jingle.games g where g.id=posting.game_id and g.tournament_id=p_tournament_id and g.code='holdem'
      )
    )
    window posting_order as (order by seq rows unbounded preceding)
  ) visible;
  return jingle.success(entries);
end;
$$;

commit;
