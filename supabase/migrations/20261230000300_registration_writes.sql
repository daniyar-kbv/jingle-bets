create function jingle.player_topic(tournament uuid, user_id uuid)
returns text language sql immutable strict set search_path = '' as $$
  select 'jingle:player:' || tournament || ':' || user_id;
$$;

create function jingle.avatar_topic(tournament uuid)
returns text language sql immutable strict set search_path = '' as $$
  select 'jingle:avatars:' || tournament;
$$;

create function jingle.tv_topic(invite_hash text)
returns text language sql immutable strict set search_path = '' as $$
  select 'jingle:tv:' || jingle.digest_text('jingle-tv:' || invite_hash);
$$;

create function jingle.can_receive_refresh(topic text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from jingle.tournaments t
    where topic = jingle.tv_topic(t.tv_invite_hash)
      or topic = jingle.player_topic(t.id, auth.uid())
      or (
        auth.uid() is not null and topic = jingle.avatar_topic(t.id)
        and (
          t.phase = 'lobby' or (t.phase = 'running' and not exists (
            select 1 from jingle.players p where p.tournament_id = t.id and p.auth_user_id = auth.uid()
          ))
        )
      )
  );
$$;

grant execute on function jingle.can_receive_refresh(text) to anon, authenticated;

create policy jingle_receive_refresh on realtime.messages
  for select to anon, authenticated
  using (extension = 'broadcast' and jingle.can_receive_refresh((select realtime.topic())));

create function jingle.send_refresh(topic text)
returns void language sql volatile strict set search_path = '' as $$
  select realtime.send('{}'::jsonb, 'refresh', topic, true);
$$;

create function jingle.entry_credit(room_id uuid, person_id uuid, request_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  new_balance integer;
begin
  update jingle.players set balance = balance + 50
  where tournament_id = room_id and id = person_id returning balance into new_balance;
  insert into jingle.transactions (tournament_id, player_id, operation_id, reason, delta, balance_after)
  values (room_id, person_id, request_id, 'entry', 50, new_balance);
end;
$$;

create function jingle.refund_open_ticket(room_id uuid, person_id uuid, request_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  ticket jingle.bets;
  new_balance integer;
begin
  update jingle.bets bet
     set status = 'refunded', return_amount = bet.stake, version = bet.version + 1
    from jingle.duels duel
   where bet.tournament_id = room_id and bet.bettor_id = person_id and bet.status = 'open'
     and duel.id = bet.duel_id and duel.tournament_id = room_id and duel.status = 'betting_open'
     and duel.window_no = bet.window_no
  returning bet.* into ticket;

  if found then
    update jingle.players set balance = balance + ticket.stake
    where tournament_id = room_id and id = person_id returning balance into new_balance;
    insert into jingle.transactions (
      tournament_id, player_id, operation_id, game_id, duel_id, bet_id, reason, delta, balance_after
    ) values (
      room_id, person_id, request_id, (select game_id from jingle.duels where id = ticket.duel_id),
      ticket.duel_id, ticket.id, 'refund', ticket.stake, new_balance
    );
  end if;
end;
$$;

create function jingle.registration_command(rpc text, request jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room jingle.tournaments;
  caller jingle.players;
  subject jingle.players;
  tournament uuid;
  operation uuid;
  receipt jsonb;
  fingerprint text;
  joined_role text := 'player';
  action text;
  name text;
  avatar text;
  version integer;
  changed_avatars boolean := false;
  changed_tv boolean := false;
  organizer_uid uuid;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object'
     or jsonb_typeof(request->'tournament_id') is distinct from 'string'
     or jsonb_typeof(request->'operation_id') is distinct from 'string' then
    return jingle.failure('invalid_input');
  end if;
  tournament := (request->>'tournament_id')::uuid;
  operation := (request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id = tournament for update;
  if room.id is null then return jingle.failure('access_denied'); end if;

  fingerprint := jingle.digest_text(jsonb_build_array(rpc, request)::text);
  receipt := room.receipts->operation::text;
  if receipt is not null then
    if receipt->>'actor' = actor::text and receipt->>'fingerprint' = fingerprint then
      return jingle.success(jsonb_build_object('operation_id', operation, 'duplicate', true));
    end if;
    return jingle.failure('operation_conflict');
  end if;

  select * into caller from jingle.players where tournament_id = tournament and auth_user_id = actor;

  if rpc in ('join_tournament', 'edit_profile') then
    if jsonb_typeof(request->'nickname') is distinct from 'string'
       or jsonb_typeof(request->'avatar_key') is distinct from 'string' then
      return jingle.failure('invalid_input');
    end if;
    name := regexp_replace(request->>'nickname', '^[[:space:]]+|[[:space:]]+$', '', 'g');
    avatar := request->>'avatar_key';
    if name = '' then return jingle.failure('invalid_input'); end if;

    if rpc = 'join_tournament' then
      if (request - array['tournament_id', 'operation_id', 'nickname', 'avatar_key', 'host_invite']) <> '{}'::jsonb
         or (request ? 'host_invite' and jsonb_typeof(request->'host_invite') <> 'string') then
        return jingle.failure('invalid_input');
      end if;
      if caller.id is not null or room.phase not in ('lobby', 'running') then
        return jingle.failure('wrong_phase');
      end if;
      if request ? 'host_invite' then
        if room.phase <> 'lobby' or room.host_invite_hash is null
           or room.host_invite_hash <> jingle.digest_text(request->>'host_invite')
           or exists (select 1 from jingle.players where tournament_id = tournament and role = 'organizer') then
          return jingle.failure('access_denied');
        end if;
        joined_role := 'organizer';
      end if;
    else
      if (request - array['tournament_id', 'operation_id', 'nickname', 'avatar_key', 'profile_version']) <> '{}'::jsonb
         or jsonb_typeof(request->'profile_version') is distinct from 'number'
         or request->>'profile_version' !~ '^[0-9]+$' then
        return jingle.failure('invalid_input');
      end if;
      version := (request->>'profile_version')::integer;
      if caller.id is null then return jingle.failure('access_denied'); end if;
      if room.phase <> 'lobby' or caller.status <> 'active' then return jingle.failure('wrong_phase'); end if;
      if caller.profile_version <> version then return jingle.failure('stale_state'); end if;
    end if;

    if exists (
      select 1 from jingle.players p where p.tournament_id = tournament and p.id is distinct from caller.id
        and lower(btrim(p.nickname)) = lower(name)
    ) then return jingle.failure('name_taken'); end if;
    if exists (
      select 1 from jingle.players p where p.tournament_id = tournament and p.id is distinct from caller.id
        and p.avatar_key = avatar
    ) then return jingle.failure('avatar_taken'); end if;

    if rpc = 'join_tournament' then
      insert into jingle.players (tournament_id, auth_user_id, nickname, avatar_key, status, role)
      values (tournament, actor, name, avatar, case when room.phase = 'lobby' then 'active' else 'pending' end, joined_role)
      returning * into subject;
      if subject.status = 'active' then perform jingle.entry_credit(tournament, subject.id, operation); end if;
      changed_avatars := true;
    else
      update jingle.players set nickname = name, avatar_key = avatar, profile_version = profile_version + 1
      where tournament_id = tournament and id = caller.id returning * into subject;
      changed_avatars := caller.avatar_key <> avatar;
    end if;
    changed_tv := room.phase = 'lobby';
  else
    if caller.role is distinct from 'organizer' then return jingle.failure('access_denied'); end if;
    if (request - array['tournament_id', 'operation_id', 'player_id', 'control_version', 'action']) <> '{}'::jsonb
       or jsonb_typeof(request->'control_version') is distinct from 'number'
       or request->>'control_version' !~ '^[0-9]+$'
       or jsonb_typeof(request->'player_id') is distinct from 'string'
       or jsonb_typeof(request->'action') is distinct from 'string' then
      return jingle.failure('invalid_input');
    end if;
    action := request->>'action';
    version := (request->>'control_version')::integer;
    if action not in ('approve', 'decline', 'remove', 'withdraw', 'restore') then return jingle.failure('invalid_input'); end if;
    if room.control_version <> version then return jingle.failure('stale_state'); end if;
    select * into subject from jingle.players where tournament_id = tournament and id = (request->>'player_id')::uuid;
    if subject.id is null then return jingle.failure('access_denied'); end if;

    case action
      when 'approve' then
        if room.phase <> 'running' or subject.status <> 'pending' then return jingle.failure('wrong_phase'); end if;
        update jingle.players set status = 'active' where tournament_id = tournament and id = subject.id;
        perform jingle.entry_credit(tournament, subject.id, operation);
      when 'decline' then
        if room.phase <> 'running' or subject.status <> 'pending' then return jingle.failure('wrong_phase'); end if;
        delete from jingle.players where tournament_id = tournament and id = subject.id;
        changed_avatars := true;
      when 'remove' then
        if room.phase <> 'lobby' or subject.status <> 'active' then return jingle.failure('wrong_phase'); end if;
        if subject.role = 'organizer' then return jingle.failure('not_eligible'); end if;
        delete from jingle.transactions where tournament_id = tournament and player_id = subject.id and reason = 'entry';
        delete from jingle.players where tournament_id = tournament and id = subject.id;
        changed_avatars := true;
        changed_tv := true;
      when 'withdraw' then
        if room.phase <> 'running' or subject.status <> 'active' then return jingle.failure('wrong_phase'); end if;
        perform jingle.refund_open_ticket(tournament, subject.id, operation);
        update jingle.players set status = 'withdrawn' where tournament_id = tournament and id = subject.id;
      when 'restore' then
        if room.phase <> 'running' or subject.status <> 'withdrawn' then return jingle.failure('wrong_phase'); end if;
        update jingle.players set status = 'active' where tournament_id = tournament and id = subject.id;
    end case;
    changed_tv := changed_tv or (room.current_game_id is null and action in ('approve', 'withdraw', 'restore'));
  end if;

  update jingle.tournaments
  set control_version = control_version + 1,
      host_invite_hash = case when joined_role = 'organizer' then null else host_invite_hash end,
      receipts = receipts || jsonb_build_object(operation::text, jsonb_build_object('actor', actor, 'fingerprint', fingerprint))
  where id = tournament;

  select auth_user_id into organizer_uid from jingle.players where tournament_id = tournament and role = 'organizer';
  perform jingle.send_refresh(jingle.player_topic(tournament, subject.auth_user_id));
  if organizer_uid is distinct from subject.auth_user_id then
    perform jingle.send_refresh(jingle.player_topic(tournament, organizer_uid));
  end if;
  if changed_avatars then perform jingle.send_refresh(jingle.avatar_topic(tournament)); end if;
  if changed_tv then perform jingle.send_refresh(jingle.tv_topic(room.tv_invite_hash)); end if;
  return jingle.success(jsonb_build_object('operation_id', operation, 'duplicate', false));
exception
  when invalid_text_representation or numeric_value_out_of_range or check_violation then
    return jingle.failure('invalid_input');
end;
$$;

create function public.join_tournament(p_request jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select jingle.registration_command('join_tournament', p_request);
$$;

create function public.edit_profile(p_request jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select jingle.registration_command('edit_profile', p_request);
$$;

create function public.manage_player(p_request jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select jingle.registration_command('manage_player', p_request);
$$;

revoke execute on function public.join_tournament(jsonb), public.edit_profile(jsonb), public.manage_player(jsonb)
  from public, anon, authenticated;
grant execute on function public.join_tournament(jsonb), public.edit_profile(jsonb), public.manage_player(jsonb)
  to authenticated;
