alter table jingle.tournaments add column recovery_requests jsonb not null default '{}'::jsonb;

create function jingle.clear_unavailable_recovery()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' then
    update jingle.tournaments set recovery_requests=recovery_requests-old.id::text where id=old.tournament_id;
  else
    update jingle.tournaments t set recovery_requests=t.recovery_requests-array(
      select key from jsonb_each(t.recovery_requests) request where request.value->>'auth_user_id'=new.auth_user_id::text
    ) where t.id=new.tournament_id;
  end if;
  return null;
end;
$$;

create trigger clear_unavailable_recovery after insert or delete on jingle.players
for each row execute function jingle.clear_unavailable_recovery();

create or replace function public.join_tournament(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare room jingle.tournaments;
declare answer jsonb;
begin
  if auth.uid() is null then return jingle.failure('access_denied'); end if;
  select * into room from jingle.tournaments where id=(p_request->>'tournament_id')::uuid for update;
  answer:=jingle.registration_command('join_tournament',p_request);
  if answer#>>'{data,duplicate}'='false' and p_request ? 'host_invite' then
    update jingle.tournaments set host_invite_hash=room.host_invite_hash where id=room.id;
  end if;
  return answer;
exception when invalid_text_representation then return jingle.failure('invalid_input');
end;
$$;

create function public.recover_access(p_request jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  room jingle.tournaments;
  member jingle.players;
  organizer jingle.players;
  subject jingle.players;
  proposed jsonb;
  queued uuid;
  replacement uuid;
  operation uuid;
  fingerprint text;
  receipt jsonb;
  action text := p_request->>'action';
  keys text[];
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(p_request) is distinct from 'object'
     or jsonb_typeof(p_request->'tournament_id') is distinct from 'string'
     or jsonb_typeof(p_request->'operation_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
  operation := (p_request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id=(p_request->>'tournament_id')::uuid for update;
  if room.id is null then return jingle.failure('access_denied'); end if;
  fingerprint := jingle.digest_text(jsonb_build_array('recover_access',p_request)::text);
  receipt := room.receipts->operation::text;
  if receipt is not null then
    if receipt->>'actor'=actor::text and receipt->>'fingerprint'=fingerprint then
      return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',true));
    end if;
    return jingle.failure('operation_conflict');
  end if;
  keys := case action
    when 'request' then array['player_id'] when 'host' then array['host_invite']
    when 'approve' then array['request_id','control_version'] when 'decline' then array['request_id','control_version'] end;
  if keys is null or not p_request ?& keys or p_request-(keys||array['operation_id','tournament_id','action'])<>'{}'::jsonb
    then return jingle.failure('invalid_input'); end if;
  select * into member from jingle.players where tournament_id=room.id and auth_user_id=actor;
  select * into organizer from jingle.players where tournament_id=room.id and role='organizer';

  if action='request' then
    if member.id is not null then return jingle.failure('not_eligible'); end if;
    if jsonb_typeof(p_request->'player_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
    select * into subject from jingle.players where tournament_id=room.id and id=(p_request->>'player_id')::uuid
      and role='player' and status in ('active','withdrawn');
    if subject.id is null then return jingle.failure('not_eligible'); end if;
    if room.recovery_requests ? subject.id::text or exists(select 1 from jsonb_each(room.recovery_requests) r
      where r.value->>'auth_user_id'=actor::text) then return jingle.failure('not_eligible'); end if;
    proposed := room.recovery_requests||jsonb_build_object(subject.id::text,
      jsonb_build_object('request_id',operation,'auth_user_id',actor));
  elsif action='host' then
    if jsonb_typeof(p_request->'host_invite') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
    if organizer.id is null or room.host_invite_hash is null or room.host_invite_hash<>jingle.digest_text(p_request->>'host_invite')
      then return jingle.failure('access_denied'); end if;
    if member.id is not null then return jingle.failure('not_eligible'); end if;
    subject := organizer;
    replacement := actor;
    proposed := room.recovery_requests-array(select key from jsonb_each(room.recovery_requests) r
      where r.value->>'auth_user_id'=actor::text);
  else
    if member.id is distinct from organizer.id or member.id is null then return jingle.failure('access_denied'); end if;
    if jsonb_typeof(p_request->'control_version') is distinct from 'number' or p_request->>'control_version' !~ '^[0-9]+$'
       or jsonb_typeof(p_request->'request_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
    if (p_request->>'control_version')::integer<>room.control_version then return jingle.failure('stale_state'); end if;
    select key::uuid,(value->>'auth_user_id')::uuid into queued,replacement from jsonb_each(room.recovery_requests)
      where (value->>'request_id')::uuid=(p_request->>'request_id')::uuid;
    if queued is null then return jingle.failure('not_eligible'); end if;
    select * into subject from jingle.players where tournament_id=room.id and id=queued and role='player'
      and status in ('active','withdrawn');
    if subject.id is null or exists(select 1 from jingle.players where tournament_id=room.id and auth_user_id=replacement) then
      return jingle.failure('not_eligible');
    end if;
    proposed := room.recovery_requests-queued::text;
  end if;
  if action in ('approve','host') then
    update jingle.players set auth_user_id=replacement where id=subject.id and tournament_id=room.id;
    perform jingle.send_refresh(jingle.player_topic(room.id,subject.auth_user_id));
  end if;
  update jingle.tournaments set recovery_requests=proposed,control_version=control_version+1,
    receipts=receipts||jsonb_build_object(operation::text,jsonb_build_object('actor',actor,'fingerprint',fingerprint))
  where id=room.id;
  perform jingle.send_refresh(jingle.player_topic(room.id,actor));
  if organizer.auth_user_id is distinct from actor and action<>'host' then
    perform jingle.send_refresh(jingle.player_topic(room.id,organizer.auth_user_id));
  end if;
  if replacement is distinct from actor then perform jingle.send_refresh(jingle.player_topic(room.id,replacement)); end if;
  return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',false));
exception when invalid_text_representation or numeric_value_out_of_range then return jingle.failure('invalid_input');
end;
$$;

revoke execute on function public.recover_access(jsonb) from public,anon,authenticated;
grant execute on function public.recover_access(jsonb) to authenticated;

alter function public.get_state(uuid) set schema jingle;
alter function jingle.get_state(uuid) rename to timer_state;
revoke execute on function jingle.timer_state(uuid) from authenticated;

create function public.get_state(p_tournament_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  view jsonb := jingle.timer_state(p_tournament_id);
  actor uuid := auth.uid();
  room jingle.tournaments;
  person jingle.players;
  game jingle.games;
  position jsonb;
  details jsonb;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  select * into room from jingle.tournaments where id=p_tournament_id;
  if room.id is null then return jingle.failure('access_denied'); end if;
  select * into person from jingle.players where tournament_id=room.id and auth_user_id=actor;

  if room.phase='finished' and person.status='active' and view->>'ok'<>'true' then
    select item into position from jsonb_array_elements(room.finish_state->'ordered') item
      where item->>'player_id'=person.id::text;
    if position is null then return view; end if;
    select * into game from jingle.games where id=room.current_game_id;
    view := jingle.success(jsonb_build_object('tournament_id',room.id,'phase',room.phase,'game_id',game.id,
      'game',game.code,'status',game.status,'duel_id',room.current_duel_id,
      'personal',jsonb_build_object('screen','finished','me',jingle.face(person),'rank',position->'rank','balance',person.balance),
      'control',null));
    if person.role='organizer' then
      select jsonb_build_object('control_version',room.control_version,'roster',coalesce(jsonb_agg(
        jingle.face(p)||jsonb_build_object('status',p.status,'visible_balance',p.balance)
          order by p.created_at,p.id),'[]'::jsonb),
        'scoring',null,'duel_status',null,'available','[]'::jsonb,'assigned','[]'::jsonb,
        'response',null,'count_sheet',null,'allocation',null,'shortage',false,'draft',null,'undoable',null,
        'finish',null,'can_undo_step',false,'rules_until',null,'review_ready',false,'active_play',null,
        'next_duel_id',null,'schedule','[]'::jsonb,'casino_stage',null,'first_actor',null,
        'can_skip',false,'can_finish',false,'timer_results',null,'next_game_id',null)
      into details from jingle.players p where p.tournament_id=room.id;
      view := jsonb_set(view,'{data,control}',details,true);
    end if;
  end if;
  if view->>'ok'<>'true' then return view; end if;
  if person.id is null then
    select jsonb_build_object('players',coalesce(jsonb_agg(jingle.face(p) order by p.nickname,p.id)
      filter(where p.role='player' and p.status in ('active','withdrawn')),'[]'::jsonb),
      'pending_player_id',(select key from jsonb_each(room.recovery_requests) r where r.value->>'auth_user_id'=actor::text),
      'organizer_registered',coalesce(bool_or(p.role='organizer'),false))
    into details from jingle.players p where p.tournament_id=room.id;
    view := jsonb_set(view,'{data,recovery}',details,true);
  elsif person.role='organizer' then
    select coalesce(jsonb_agg(jsonb_build_object('request_id',r.value->'request_id','player_id',r.key)),'[]'::jsonb)
      into details from jsonb_each(room.recovery_requests) r;
    view := jsonb_set(view,'{data,control,recovery_requests}',details,true);
  end if;
  return view;
end;
$$;

revoke execute on function public.get_state(uuid) from public,anon,authenticated;
grant execute on function public.get_state(uuid) to authenticated;
