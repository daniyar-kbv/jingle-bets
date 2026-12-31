begin;

alter table jingle.tournaments
  add column reset_generation integer not null default 0 check (reset_generation >= 0);

create function jingle.reset_tournament(request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  room jingle.tournaments;
  operation uuid;
  fingerprint text;
  receipt jsonb;
  reset_receipts jsonb;
  audience uuid[];
  recipient uuid;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object'
     or not (request ?& array['tournament_id','operation_id','control_version','action'])
     or request-array['tournament_id','operation_id','control_version','action'] <> '{}'::jsonb
     or jsonb_typeof(request->'tournament_id') is distinct from 'string'
     or jsonb_typeof(request->'operation_id') is distinct from 'string'
     or jsonb_typeof(request->'control_version') is distinct from 'number'
     or request->>'control_version' !~ '^[0-9]+$' then
    return jingle.failure('invalid_input');
  end if;

  operation := (request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id=(request->>'tournament_id')::uuid for update;
  if room.id is null then return jingle.failure('access_denied'); end if;
  fingerprint := jingle.digest_text(jsonb_build_array('tournament_step',request)::text);
  receipt := room.receipts->operation::text;

  -- The first execution removes the organizer, so an original caller can only retrieve its exact receipt.
  if receipt->>'reset'='true' and receipt->>'actor'=actor::text then
    if receipt->>'fingerprint'=fingerprint then
      return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',true));
    end if;
    return jingle.failure('operation_conflict');
  end if;

  if not exists(select 1 from jingle.players
    where tournament_id=room.id and auth_user_id=actor and role='organizer') then
    return jingle.failure('access_denied');
  end if;
  if receipt is not null then return jingle.failure('operation_conflict'); end if;
  if room.control_version<>(request->>'control_version')::integer then return jingle.failure('stale_state'); end if;

  audience := array(
    select auth_user_id from jingle.players where tournament_id=room.id
    union
    select (pending.value->>'auth_user_id')::uuid from jsonb_each(room.recovery_requests) pending
  );
  select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into reset_receipts
    from jsonb_each(room.receipts) where value->>'reset'='true';

  update jingle.tournaments set
    phase='lobby', current_game_id=null, current_duel_id=null, last_result=null, undo_open=false,
    resume_after_correction=null, finish_state=null, tv_rules_until=null, stage_at=statement_timestamp(),
    control_version=room.control_version+1, reset_generation=room.reset_generation+1, recovery_requests='{}',
    receipts=reset_receipts||jsonb_build_object(operation::text,
      jsonb_build_object('actor',actor,'fingerprint',fingerprint,'reset',true))
  where id=room.id;

  delete from jingle.transactions where tournament_id=room.id;
  delete from jingle.submissions where tournament_id=room.id;
  delete from jingle.bets where tournament_id=room.id;
  delete from jingle.duels where tournament_id=room.id;
  delete from jingle.games where tournament_id=room.id;
  delete from jingle.players where tournament_id=room.id;

  insert into jingle.games(tournament_id,ordinal,code)
  select room.id, ordinal, code from unnest(array[
    'rum_pong','internal_timer','card_roulette','minesweeper','air_hockey',
    'blackjack','bounce_pong','memory','holdem'
  ]) with ordinality program(code,ordinal);

  foreach recipient in array audience loop
    perform jingle.send_refresh(jingle.player_topic(room.id,recipient));
  end loop;
  perform jingle.send_refresh(jingle.avatar_topic(room.id));
  perform jingle.send_refresh(jingle.tv_topic(room.tv_invite_hash));
  return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',false));
exception when invalid_text_representation or numeric_value_out_of_range then
  return jingle.failure('invalid_input');
end;
$$;

alter function public.tournament_step(jsonb) set schema jingle;
alter function jingle.tournament_step(jsonb) rename to pre_reset_tournament_step;
alter function public.get_state(uuid) set schema jingle;
alter function jingle.get_state(uuid) rename to pre_reset_state;
alter function public.join_tournament(jsonb) set schema jingle;
alter function jingle.join_tournament(jsonb) rename to pre_reset_join;
alter function public.edit_profile(jsonb) set schema jingle;
alter function jingle.edit_profile(jsonb) rename to pre_reset_edit;
alter function public.recover_access(jsonb) set schema jingle;
alter function jingle.recover_access(jsonb) rename to pre_reset_recovery;

create function jingle.registration_in_generation(command text, request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  expected integer := 0;
  generation integer;
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object'
     or jsonb_typeof(request->'tournament_id') is distinct from 'string' then
    return jingle.failure('invalid_input');
  end if;
  if request ? 'reset_generation' then
    if jsonb_typeof(request->'reset_generation') is distinct from 'number'
       or request->>'reset_generation' !~ '^[0-9]+$' then return jingle.failure('invalid_input'); end if;
    expected := (request->>'reset_generation')::integer;
  end if;

  select reset_generation into generation
    from jingle.tournaments where id=(request->>'tournament_id')::uuid for update;
  if not found then return jingle.failure('access_denied'); end if;
  if generation<>expected then return jingle.failure('stale_state'); end if;

  -- The original commands validate their own keys and store receipts under the same transaction lock.
  request := request-'reset_generation';
  return case command
    when 'join' then jingle.pre_reset_join(request)
    when 'edit' then jingle.pre_reset_edit(request)
    when 'recover' then jingle.pre_reset_recovery(request)
  end;
exception when invalid_text_representation or numeric_value_out_of_range then
  return jingle.failure('invalid_input');
end;
$$;

create function public.tournament_step(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select case when p_request->>'action'='reset' then jingle.reset_tournament(p_request)
    else jingle.pre_reset_tournament_step(p_request) end;
$$;

create function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb := jingle.pre_reset_state(p_tournament_id);
  room jingle.tournaments;
begin
  if view->>'ok' is distinct from 'true' then return view; end if;
  select * into room from jingle.tournaments where id=p_tournament_id;
  view := jsonb_set(view,'{data,reset_generation}',to_jsonb(room.reset_generation));
  if jsonb_typeof(view#>'{data,control}')='object' then
    view := jsonb_set(view,'{data,control,reset_kind}',to_jsonb(room.kind));
  end if;
  return view;
end;
$$;

create function public.join_tournament(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.registration_in_generation('join',p_request);
$$;

create function public.edit_profile(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.registration_in_generation('edit',p_request);
$$;

create function public.recover_access(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.registration_in_generation('recover',p_request);
$$;

revoke execute on function jingle.reset_tournament(jsonb),jingle.registration_in_generation(text,jsonb),
  jingle.pre_reset_tournament_step(jsonb),jingle.pre_reset_state(uuid),jingle.pre_reset_join(jsonb),
  jingle.pre_reset_edit(jsonb),jingle.pre_reset_recovery(jsonb) from public,anon,authenticated;
revoke execute on function public.tournament_step(jsonb),public.get_state(uuid),public.join_tournament(jsonb),
  public.edit_profile(jsonb),public.recover_access(jsonb) from public,anon,authenticated;
grant execute on function public.tournament_step(jsonb),public.get_state(uuid),public.join_tournament(jsonb),
  public.edit_profile(jsonb),public.recover_access(jsonb) to authenticated;

commit;
