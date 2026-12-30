create function jingle.expire_rules_on_progress()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.current_game_id is distinct from old.current_game_id or new.stage_at <> old.stage_at then
    new.tv_rules_until := null;
  end if;
  return new;
end;
$$;

create trigger expire_rules_on_progress
before update of current_game_id, stage_at on jingle.tournaments
for each row execute function jingle.expire_rules_on_progress();

alter function public.manage_player(jsonb) set schema jingle;
alter function jingle.manage_player(jsonb) rename to registration_manage;
revoke execute on function jingle.registration_manage(jsonb) from authenticated;

create function public.manage_player(p_request jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  response jsonb := jingle.registration_manage(p_request);
  room jingle.tournaments;
  game_status text;
begin
  if response->>'ok' = 'true' and response#>>'{data,duplicate}' = 'false'
     and p_request->>'action' in ('approve','withdraw','restore') then
    select * into room from jingle.tournaments where id = (p_request->>'tournament_id')::uuid;
    select status into game_status from jingle.games where tournament_id = room.id and id = room.current_game_id;
    if room.phase = 'running' and room.last_result is not null and (
       game_status in ('completed','skipped') or (game_status = 'intro' and exists (
         select 1 from jingle.games g where g.tournament_id = room.id
           and g.id = (room.last_result->>'game_id')::uuid
           and g.code = 'rum_pong' and (g.result->>'confirmed_at')::timestamptz = room.stage_at
           and statement_timestamp() < room.stage_at + interval '10 seconds'
       ))
    ) then
      perform jingle.send_refresh(jingle.tv_topic(room.tv_invite_hash));
    end if;
  end if;
  return response;
end;
$$;

revoke execute on function public.manage_player(jsonb) from public, anon, authenticated;
grant execute on function public.manage_player(jsonb) to authenticated;
