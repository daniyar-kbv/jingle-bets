alter function public.get_state(uuid) set schema jingle;
alter function jingle.get_state(uuid) rename to registration_state;
revoke execute on function jingle.registration_state(uuid) from authenticated;
alter function public.get_tv(uuid,text) set schema jingle;
alter function jingle.get_tv(uuid,text) rename to registration_tv;
revoke execute on function jingle.registration_tv(uuid,text) from anon, authenticated;

create function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  base jsonb := jingle.registration_state(p_tournament_id);
  room jingle.tournaments;
  game jingle.games;
  control jsonb := base#>'{data,control}';
  ready boolean;
begin
  if jsonb_typeof(control) is distinct from 'object' then return base; end if;
  select * into room from jingle.tournaments where id = p_tournament_id;
  select * into game from jingle.games where tournament_id = room.id and id = room.current_game_id;
  if room.phase <> 'running' or game.id is null then return base; end if;
  ready := jingle.playback_done(room,game);
  control := control || jsonb_build_object(
    'scoring', case when game.code = 'rum_pong' then game.state end,
    'draft', case when game.status = 'review' then game.draft end,
    'undoable', case when room.undo_open then room.last_result end,
    'can_undo_step', game.status in ('playing','review') and jsonb_array_length(game.undo_stack) > 0,
    'review_ready', game.status = 'review' and game.draft is not null,
    'rules_until', case when room.tv_rules_until > statement_timestamp() then room.tv_rules_until end,
    'can_skip', game.status = 'intro' and game.started_at is null and ready,
    'next_game_id', case when game.status in ('completed','skipped') and ready
      then jingle.following_game(room.id,game.ordinal) end
  );
  return jsonb_set(base,'{data,control}',control);
end;
$$;

create function jingle.rum_faces(room_id uuid, ids jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jingle.face(p) order by member.ordinal),'[]'::jsonb)
  from jsonb_array_elements_text(ids) with ordinality member(id,ordinal)
  join jingle.players p on p.tournament_id = room_id and p.id = member.id::uuid;
$$;

create function jingle.rum_table(room_id uuid, baseline jsonb)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('scene','standings','rows',
    coalesce(jsonb_agg(jingle.face(p) || position || jsonb_build_object(
      'delta',(position->>'balance')::integer-coalesce((prior->>'balance')::integer,50),
      'rank_gain',(prior->>'rank')::integer-(position->>'rank')::integer
    ) order by (position->>'rank')::integer,p.created_at,p.id),'[]'::jsonb))
  from jsonb_array_elements(jingle.rum_standings(room_id)) position
  join jingle.players p on p.tournament_id = room_id and p.id = (position->>'player_id')::uuid
  left join lateral (
    select item as prior from jsonb_array_elements(baseline) item where item->>'player_id' = p.id::text
  ) match on true;
$$;

create function public.get_tv(p_tournament_id uuid, p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  room jingle.tournaments;
  game jingle.games;
  settled jingle.games;
  scene jsonb;
  upcoming jsonb;
  intro jsonb;
  table_scene jsonb;
  at timestamptz;
  rules_until timestamptz;
begin
  select * into room from jingle.tournaments where id = p_tournament_id
    and tv_invite_hash = jingle.digest_text(p_tv_invite);
  if room.id is null then return jingle.failure('access_denied'); end if;
  if room.phase <> 'running' or room.current_game_id is null then
    return jingle.registration_tv(p_tournament_id,p_tv_invite);
  end if;
  select * into game from jingle.games where tournament_id = room.id and id = room.current_game_id;
  select * into settled from jingle.games where tournament_id = room.id and id = (room.last_result->>'game_id')::uuid;
  at := room.stage_at;
  intro := jsonb_build_object('scene','intro','game',game.code);

  if settled.result is not null and (settled.result->>'confirmed_at')::timestamptz = room.stage_at then
    table_scene := jingle.rum_table(room.id,settled.result->'before');
    if statement_timestamp() < at + interval '5 seconds' then
      select jsonb_build_object('scene','result','outcome','team','winning_team',
        nullif(settled.result#>>'{outcome,winner}','draw'),'bets','[]'::jsonb,'winner',null,
        'awards',coalesce(jsonb_agg(jsonb_build_object('player',jingle.face(p),'delta',award.value::integer)
          order by p.created_at,p.id),'[]'::jsonb))
      into scene from jsonb_each_text(settled.result->'awards') award
      join jingle.players p on p.tournament_id = room.id and p.id = award.key::uuid;
      upcoming := table_scene;
    elsif game.status = 'intro' and statement_timestamp() >= at + interval '10 seconds' then
      scene := intro;
      at := at + interval '10 seconds';
    else
      scene := table_scene;
      at := at + interval '5 seconds';
      if game.status = 'intro' then upcoming := intro; end if;
    end if;
  elsif game.status = 'intro' then
    if game.ordinal = 1 and room.last_result is null and statement_timestamp() < at + interval '6 seconds' then
      scene := jsonb_build_object('scene','opening','count',cardinality(game.roster));
      upcoming := intro;
    else
      scene := intro;
      if game.ordinal = 1 then at := at + interval '6 seconds'; end if;
    end if;
  elsif game.status in ('playing','review') and game.code = 'rum_pong' then
    scene := jsonb_build_object('scene','teams','starts',game.state->'starts','scores',null,'award',40,
      'teams',jsonb_build_object('A',jingle.rum_faces(room.id,game.state#>'{teams,A}'),
        'B',jingle.rum_faces(room.id,game.state#>'{teams,B}')));
  elsif game.status = 'skipped' then
    scene := case when settled.result is not null then jingle.rum_table(room.id,settled.result->'before') else intro end;
  else
    return jingle.failure('wrong_phase');
  end if;

  if room.tv_rules_until > statement_timestamp() and game.status in ('intro','playing','review') then
    rules_until := room.tv_rules_until;
    upcoming := scene;
    scene := jsonb_build_object('scene','rules','game',game.code);
  end if;
  return jingle.success(jsonb_build_object('at',at,'game',game.code,'current',scene,'next',upcoming,'rules_until',rules_until));
end;
$$;

revoke execute on function public.get_state(uuid), public.get_tv(uuid,text) from public, anon, authenticated;
grant execute on function public.get_state(uuid) to authenticated;
grant execute on function public.get_tv(uuid,text) to anon, authenticated;
