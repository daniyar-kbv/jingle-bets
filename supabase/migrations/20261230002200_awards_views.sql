alter function public.get_state(uuid) set schema jingle;
alter function jingle.get_state(uuid) rename to roulette_state;
revoke execute on function jingle.roulette_state(uuid) from authenticated;

create function public.get_state(p_tournament_id uuid)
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
    control:=control||jsonb_build_object('can_finish',jingle.can_finish_tournament(room),'finish',finish);
    view:=jsonb_set(view,'{data,control}',control);
  end if;
  return view;
end;
$$;

alter function public.get_history(uuid,uuid) set schema jingle;
alter function jingle.get_history(uuid,uuid) rename to settled_history;
revoke execute on function jingle.settled_history(uuid,uuid) from authenticated;

create function public.get_history(p_tournament_id uuid,p_player_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare room jingle.tournaments;
begin
  select * into room from jingle.tournaments where id=p_tournament_id;
  if jingle.final_result_embargo(room) and exists(select 1 from jingle.players caller
    join jingle.players subject on subject.tournament_id=caller.tournament_id and subject.id=p_player_id
    where caller.tournament_id=p_tournament_id and caller.auth_user_id=auth.uid()
      and (caller.role='organizer' or caller.id=p_player_id)) then
    return jingle.failure('wrong_phase');
  end if;
  return jingle.settled_history(p_tournament_id,p_player_id);
end;
$$;

alter function public.get_tv(uuid,text) set schema jingle;
alter function jingle.get_tv(uuid,text) rename to roulette_tv;
revoke execute on function jingle.roulette_tv(uuid,text) from anon,authenticated;

create function jingle.finished_table(room jingle.tournaments)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('scene','standings','rows',coalesce(jsonb_agg(
    jingle.face(p)||standing||jsonb_build_object(
      'delta',(standing->>'balance')::integer-coalesce((prior->>'balance')::integer,50),
      'rank_gain',(prior->>'rank')::integer-(standing->>'rank')::integer) order by ordinal),'[]'::jsonb))
  from jsonb_array_elements(room.finish_state->'ordered') with ordinality r(standing,ordinal)
  join jingle.players p on p.id=(standing->>'player_id')::uuid and p.tournament_id=room.id
  left join lateral (select item as prior from jsonb_array_elements(jingle.last_payload(room)->'before') item
    where item->>'player_id'=p.id::text) baseline on true;
$$;

create function public.get_tv(p_tournament_id uuid,p_tv_invite text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  room jingle.tournaments;
  game_code text;
  step text;
  at timestamptz;
  revealed jsonb:='[]'::jsonb;
  scene jsonb;
begin
  select * into room from jingle.tournaments where id=p_tournament_id and tv_invite_hash=jingle.digest_text(p_tv_invite);
  if room.id is null then return jingle.failure('access_denied'); end if;
  if room.phase not in ('awards','finished') and not jingle.final_result_embargo(room)
    then return jingle.roulette_tv(p_tournament_id,p_tv_invite); end if;
  select code into game_code from jingle.games where tournament_id=room.id and id=room.current_game_id;
  step:=coalesce(room.finish_state->>'step','ready');
  at:=coalesce((room.finish_state->>'entered_at')::timestamptz,room.stage_at);
  if room.phase='finished' then scene:=jingle.finished_table(room);
  else
    if step='first' and statement_timestamp()>=at+jingle.award_reveal_duration() then
      at:=at+jingle.award_reveal_duration();
      step:='podium';
    end if;
    if jingle.reveal_place(step) is not null then
      select coalesce(jsonb_agg(jsonb_build_object('player',jingle.face(p),'place',fixed.key::integer)
          order by fixed.key::integer desc),'[]'::jsonb) into revealed
      from jsonb_each_text(room.finish_state->'fixed_places') fixed
      join jingle.players p on p.id=fixed.value::uuid and p.tournament_id=room.id
      where fixed.key::integer>=jingle.reveal_place(step);
    end if;
    scene:=jsonb_build_object('scene','awards','step',step,'revealed',revealed);
  end if;
  return jingle.success(jsonb_build_object('game',game_code,'at',at,'current',scene,'next',null,'rules_until',null));
end;
$$;

revoke execute on function public.get_tv(uuid,text),public.get_state(uuid),public.get_history(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_state(uuid),public.get_history(uuid,uuid) to authenticated;
grant execute on function public.get_tv(uuid,text) to anon,authenticated;
