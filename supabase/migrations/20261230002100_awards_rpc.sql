create function jingle.awards_command(rpc text, request jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  actor uuid:=auth.uid();
  room jingle.tournaments;
  operation uuid;
  fingerprint text;
  receipt jsonb;
  action text:=request->>'action';
  keys text[];
  finish jsonb;
  tie jsonb;
  next_phase text;
  step text;
  now_at timestamptz:=statement_timestamp();
  entered_at timestamptz;
  place integer;
  previous_place integer;
  target numeric;
  player uuid;
begin
  if actor is null then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request) is distinct from 'object' or jsonb_typeof(request->'tournament_id') is distinct from 'string'
    or jsonb_typeof(request->'operation_id') is distinct from 'string' then return jingle.failure('invalid_input'); end if;
  operation:=(request->>'operation_id')::uuid;
  select * into room from jingle.tournaments where id=(request->>'tournament_id')::uuid for update;
  if room.id is null then return jingle.failure('access_denied'); end if;
  fingerprint:=jingle.digest_text(jsonb_build_array(rpc,request)::text);
  receipt:=room.receipts->operation::text;
  if receipt is not null then
    if receipt->>'actor'=actor::text and receipt->>'fingerprint'=fingerprint then
      return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',true));
    end if;
    return jingle.failure('operation_conflict');
  end if;
  if not exists(select 1 from jingle.players p where p.tournament_id=room.id and p.auth_user_id=actor and p.role='organizer')
    then return jingle.failure('access_denied'); end if;
  if jsonb_typeof(request->'control_version') is distinct from 'number' or request->>'control_version' !~ '^[0-9]+$'
    then return jingle.failure('invalid_input'); end if;
  if room.control_version<>(request->>'control_version')::integer then return jingle.failure('stale_state'); end if;
  keys:=case rpc
    when 'tournament_step' then case when action in ('finish','reopen') then '{}'::text[] end
    when 'award_step' then case action
      when 'target' then array['target_cm'] when 'measure' then array['player_id','length_cm']
      when 'reveal' then array['place'] when 'publish' then '{}'::text[] end
  end;
  if keys is null or not request ?& keys
    or request-(keys||array['tournament_id','operation_id','control_version','action'])<>'{}'::jsonb
    then return jingle.failure('invalid_input'); end if;

  finish:=room.finish_state;
  next_phase:=room.phase;
  step:=finish->>'step';
  entered_at:=(finish->>'entered_at')::timestamptz;
  if rpc='award_step' and (room.phase<>'awards' or finish is null) then return jingle.failure('wrong_phase'); end if;

  case action
    when 'finish' then
      if not jingle.can_finish_tournament(room) then return jingle.failure('wrong_phase'); end if;
      finish:=jingle.start_podium(room.id,now_at);
      next_phase:='awards';
    when 'reopen' then
      if room.phase<>'awards' or step not in ('ties','ready') then return jingle.failure('wrong_phase'); end if;
      finish:=null;
      next_phase:='running';
    when 'target' then
      if not jingle.valid_award_length(request->'target_cm') then return jingle.failure('invalid_input'); end if;
      target:=(request->>'target_cm')::numeric;
      if target<=0 then return jingle.failure('invalid_input'); end if;
      if step<>'ties' then return jingle.failure('wrong_phase'); end if;
      tie:=finish->'tie';
      if tie<>'null'::jsonb then
        if exists(select 1 from jsonb_array_elements_text(tie->'contenders') c where not (tie->'measurements_cm' ? c))
          then return jingle.failure('wrong_phase'); end if;
        if target=(tie->>'target_cm')::numeric then return jingle.failure('invalid_input'); end if;
      end if;
      finish:=jingle.award_target(finish,target);
    when 'measure' then
      if jsonb_typeof(request->'player_id') is distinct from 'string' or not jingle.valid_award_length(request->'length_cm')
        then return jingle.failure('invalid_input'); end if;
      tie:=finish->'tie';
      if step<>'ties' or jsonb_typeof(tie) is distinct from 'object' then return jingle.failure('wrong_phase'); end if;
      player:=(request->>'player_id')::uuid;
      if not (tie->'contenders' ? player::text) or (tie->'measurements_cm' ? player::text)
        then return jingle.failure('not_eligible'); end if;
      finish:=jingle.award_measurement(finish,player,(request->>'length_cm')::numeric,now_at);
    when 'reveal' then
      if jsonb_typeof(request->'place') is distinct from 'number' or request->>'place' not in ('1','2','3')
        then return jingle.failure('invalid_input'); end if;
      place:=(request->>'place')::integer;
      previous_place:=jingle.reveal_place(step);
      if not (finish->'fixed_places' ? place::text) or not coalesce(
        (step='ready' and place=least(3,jsonb_array_length(finish->'ordered'))) or
        (step in ('third','second') and place=previous_place-1 and now_at>=entered_at+jingle.award_reveal_duration()),false)
        then return jingle.failure('wrong_phase'); end if;
      finish:=finish||jsonb_build_object('step',(array['first','second','third'])[place],'entered_at',now_at);
    when 'publish' then
      if step is distinct from 'first' or now_at<entered_at+jingle.award_reveal_duration()+jingle.award_podium_duration()
        then return jingle.failure('wrong_phase'); end if;
      next_phase:='finished';
      finish:=finish||jsonb_build_object('step','table','entered_at',now_at);
  end case;
  update jingle.tournaments set phase=next_phase,finish_state=finish,control_version=control_version+1,
    receipts=receipts||jsonb_build_object(operation::text,jsonb_build_object('actor',actor,'fingerprint',fingerprint)) where id=room.id;
  perform jingle.refresh_duel_audiences(room);
  return jingle.success(jsonb_build_object('operation_id',operation,'duplicate',false));
exception when invalid_text_representation or numeric_value_out_of_range then return jingle.failure('invalid_input');
end;
$$;

alter function public.tournament_step(jsonb) set schema jingle;
alter function jingle.tournament_step(jsonb) rename to roulette_tournament_step;
revoke execute on function jingle.roulette_tournament_step(jsonb) from authenticated;

create function public.tournament_step(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select case when p_request->>'action' in ('finish','reopen') then jingle.awards_command('tournament_step',p_request)
    else jingle.roulette_tournament_step(p_request) end;
$$;

create function public.award_step(p_request jsonb)
returns jsonb language sql security definer set search_path='' as $$
  select jingle.awards_command('award_step',p_request);
$$;

revoke execute on function public.tournament_step(jsonb),public.award_step(jsonb) from public,anon,authenticated;
grant execute on function public.tournament_step(jsonb),public.award_step(jsonb) to authenticated;
