create function jingle.roulette_command(rpc text, request jsonb)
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
    failure:=jingle.reverse_roulette(room,game,(request->>'result_id')::uuid,operation);
  else
    if game.code is distinct from 'card_roulette' or game.id is distinct from (request->>'game_id')::uuid
      then return jingle.failure('wrong_phase'); end if;
    case rpc
      when 'tournament_step' then failure:=jingle.issue_roulette(room,game,operation);
      when 'confirm_result' then failure:=jingle.settle_roulette(room,game,operation);
      when 'submit_count' then
        failure:=jingle.roulette_count(game,caller,request,true);
        private_change:=true;
        changed_actor:=actor;
      when 'casino_step' then
        if action in ('correct','collect_early','mark') then
          failure:=jingle.roulette_count(game,caller,request,false);
          private_change:=true;
          select auth_user_id into changed_actor from jingle.players where tournament_id=room.id and id=(request->>'player_id')::uuid;
        else failure:=jingle.roulette_stage(room,game,action);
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

create function public.casino_step(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.roulette_command('casino_step',p_request);
$$;

create function public.submit_count(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.roulette_command('submit_count',p_request);
$$;

revoke execute on function public.casino_step(jsonb),public.submit_count(jsonb) from public,anon,authenticated;
grant execute on function public.casino_step(jsonb),public.submit_count(jsonb) to authenticated;

alter function public.tournament_step(jsonb) set schema jingle;
alter function jingle.tournament_step(jsonb) rename to timer_tournament_step;
revoke execute on function jingle.timer_tournament_step(jsonb) from authenticated;

create function public.tournament_step(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  room jingle.tournaments;
  action text:=p_request->>'action';
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  select * into room from jingle.tournaments where id=(p_request->>'tournament_id')::uuid for update;
  if action='issue_chips' or (action='undo_result' and exists(select 1 from jingle.games g
    where g.id=(room.last_result->>'game_id')::uuid and g.code='card_roulette')) then
    return jingle.roulette_command('tournament_step',p_request);
  end if;
  return jingle.timer_tournament_step(p_request);
exception when invalid_text_representation then return jingle.failure('invalid_input');
end;
$$;

alter function public.confirm_result(jsonb) set schema jingle;
alter function jingle.confirm_result(jsonb) rename to timer_confirm_result;
revoke execute on function jingle.timer_confirm_result(jsonb) from authenticated;

create function public.confirm_result(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  if exists(select 1 from jingle.games g where g.id=(p_request->>'game_id')::uuid
    and g.tournament_id=(p_request->>'tournament_id')::uuid and g.code='card_roulette') then
    return jingle.roulette_command('confirm_result',p_request);
  end if;
  return jingle.timer_confirm_result(p_request);
exception when invalid_text_representation then return jingle.failure('invalid_input');
end;
$$;

revoke execute on function public.tournament_step(jsonb),public.confirm_result(jsonb) from public,anon,authenticated;
grant execute on function public.tournament_step(jsonb),public.confirm_result(jsonb) to authenticated;
