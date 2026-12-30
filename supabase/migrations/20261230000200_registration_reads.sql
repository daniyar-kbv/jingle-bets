create function jingle.digest_text(value text)
returns text language sql immutable strict set search_path = '' as $$
  select encode(sha256(convert_to(value, 'UTF8')), 'hex');
$$;

create function jingle.failure(code text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', code);
$$;

create function jingle.success(data jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', true, 'data', data);
$$;

create function jingle.face(person jingle.players)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', person.id, 'nickname', person.nickname, 'avatar_key', person.avatar_key);
$$;

create function jingle.visible_postings(p_tournament uuid, p_player uuid, show_private boolean)
returns setof jingle.transactions language sql stable set search_path = '' as $$
  select entry.*
  from jingle.transactions entry
  where entry.tournament_id = p_tournament and entry.player_id = p_player
    and (show_private or not exists (
      select 1
      from jingle.bets bet
      join jingle.duels duel on duel.tournament_id = bet.tournament_id and duel.id = bet.duel_id
      where bet.tournament_id = entry.tournament_id and bet.id = entry.bet_id
        and duel.status = 'betting_open' and duel.window_no = bet.window_no
    ));
$$;

create function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room jingle.tournaments;
  person jingle.players;
  game_code text;
  game_status text;
  taken jsonb;
  personal jsonb;
  control jsonb;
begin
  select * into room from jingle.tournaments where id = p_tournament_id;
  if actor is null or room.id is null then return jingle.failure('access_denied'); end if;

  select * into person from jingle.players where tournament_id = room.id and auth_user_id = actor;
  select code, status into game_code, game_status from jingle.games where id = room.current_game_id;

  if (person.id is null and room.phase in ('lobby', 'running'))
     or (person.status = 'active' and room.phase = 'lobby') then
    select coalesce(jsonb_agg(p.avatar_key order by p.avatar_key), '[]'::jsonb) into taken
    from jingle.players p where p.tournament_id = room.id;
  end if;

  personal := case
    when room.phase = 'awards' then jsonb_build_object('screen', 'awards')
    when person.id is null then jsonb_build_object('screen', 'join', 'taken_avatars', coalesce(taken, '[]'::jsonb))
    when person.status in ('pending', 'withdrawn') then
      jsonb_build_object('screen', person.status, 'me', jingle.face(person))
    when room.phase = 'lobby' then jsonb_build_object(
      'screen', 'lobby', 'me', jingle.face(person), 'balance', person.balance,
      'taken_avatars', taken, 'profile_version', person.profile_version
    )
    when room.phase = 'running' then jsonb_build_object(
      'screen', 'playing', 'me', jingle.face(person), 'balance', person.balance,
      'task', jsonb_build_object('kind', 'wait')
    )
  end;
  if personal is null then return jingle.failure('wrong_phase'); end if;

  if person.role = 'organizer' then
    select jsonb_build_object(
      'control_version', room.control_version,
      'roster', coalesce(jsonb_agg(jingle.face(p) || jsonb_build_object(
        'status', p.status,
        'visible_balance', case when room.phase = 'awards' then null else (
          select coalesce(sum(entry.delta), 0)
          from jingle.visible_postings(room.id, p.id, p.id = person.id) entry
        ) end
      ) order by p.created_at, p.id), '[]'::jsonb),
      'scoring', null, 'duel_status', null, 'available', '[]'::jsonb, 'assigned', '[]'::jsonb,
      'response', null, 'count_sheet', null, 'allocation', null, 'shortage', false,
      'draft', null, 'undoable', null, 'finish', null, 'can_undo_step', false,
      'rules_until', null, 'review_ready', false, 'active_play', null, 'next_duel_id', null,
      'schedule', '[]'::jsonb, 'casino_stage', null, 'first_actor', null, 'can_skip', false,
      'can_finish', false, 'timer_results', null, 'next_game_id', null
    ) into control
    from jingle.players p where p.tournament_id = room.id;
  end if;

  return jingle.success(jsonb_build_object(
    'tournament_id', room.id, 'phase', room.phase, 'game_id', room.current_game_id,
    'game', game_code, 'status', game_status, 'duel_id', room.current_duel_id,
    'personal', personal, 'control', control
  ));
end;
$$;

create function public.get_history(p_tournament_id uuid, p_player_id uuid)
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
    from jingle.visible_postings(p_tournament_id, p_player_id, caller.id = p_player_id)
    window posting_order as (order by seq rows unbounded preceding)
  ) visible;
  return jingle.success(entries);
end;
$$;

create function public.get_tv(p_tournament_id uuid, p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  room jingle.tournaments;
  scene jsonb;
begin
  select * into room from jingle.tournaments where id = p_tournament_id
    and tv_invite_hash = jingle.digest_text(p_tv_invite);
  if room.id is null then return jingle.failure('access_denied'); end if;

  if room.phase = 'lobby' then
    select jsonb_build_object(
      'scene', 'lobby', 'registration_url', '/?tournament=' || room.id,
      'players', coalesce(jsonb_agg(jingle.face(p) order by p.created_at, p.id), '[]'::jsonb)
    ) into scene from jingle.players p where p.tournament_id = room.id and p.status = 'active';
  elsif room.phase = 'running' and room.current_game_id is null then
    select jsonb_build_object('scene', 'opening', 'count', count(*)) into scene
    from jingle.players where tournament_id = room.id and status = 'active';
  else
    return jingle.failure('wrong_phase');
  end if;

  return jingle.success(jsonb_build_object(
    'at', room.stage_at, 'game', null, 'current', scene, 'next', null, 'rules_until', null
  ));
end;
$$;

revoke execute on function public.get_state(uuid), public.get_history(uuid, uuid), public.get_tv(uuid, text)
  from public, anon, authenticated;
grant execute on function public.get_state(uuid), public.get_history(uuid, uuid) to authenticated;
grant execute on function public.get_tv(uuid, text) to anon, authenticated;
