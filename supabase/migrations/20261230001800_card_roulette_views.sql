alter function public.get_state(uuid) set schema jingle;
alter function jingle.get_state(uuid) rename to recovery_state;
revoke execute on function jingle.recovery_state(uuid) from authenticated;

create function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb:=jingle.recovery_state(p_tournament_id);
  game jingle.games;
  stage text;
  count_row jingle.submissions;
  sheet jsonb;
begin
  if view#>>'{data,phase}' is distinct from 'running' or view#>>'{data,game}' is distinct from 'card_roulette' then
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

revoke execute on function public.get_state(uuid) from public,anon,authenticated;
grant execute on function public.get_state(uuid) to authenticated;

alter function public.get_tv(uuid,text) set schema jingle;
alter function jingle.get_tv(uuid,text) rename to timer_tv;
revoke execute on function jingle.timer_tv(uuid,text) from anon,authenticated;

create function public.get_tv(p_tournament_id uuid,p_tv_invite text)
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

  if settled.code='card_roulette' and (settled.result->>'confirmed_at')::timestamptz=at then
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
  elsif game.code='card_roulette' and game.status in ('playing','review') then
    scene:=jsonb_build_object('scene','casino','game',game.code,'first_actor',null);
  elsif game.code='card_roulette' and game.status='skipped' and room.last_result is not null then
    payload:=jingle.last_payload(room);
    scene:=jingle.rum_table(room.id,payload->'before');
  else return jingle.timer_tv(p_tournament_id,p_tv_invite);
  end if;

  if room.tv_rules_until>statement_timestamp() then
    rules_until:=room.tv_rules_until;
    upcoming:=scene;
    scene:=jsonb_build_object('scene','rules','game',game.code);
  end if;
  return jingle.success(jsonb_build_object('at',at,'game',game.code,'current',scene,'next',upcoming,'rules_until',rules_until));
end;
$$;

revoke execute on function public.get_tv(uuid,text) from public,anon,authenticated;
grant execute on function public.get_tv(uuid,text) to anon,authenticated;
