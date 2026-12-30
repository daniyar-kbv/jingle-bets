create function jingle.final_result_embargo(room jingle.tournaments)
returns boolean language sql stable set search_path='' as $$
  select room.phase='running' and exists(select 1 from jingle.games g
    where g.tournament_id=room.id and g.id=room.current_game_id and g.code='holdem'
      and g.status='completed' and g.result is not null);
$$;

create function jingle.can_finish_tournament(room jingle.tournaments)
returns boolean language sql stable set search_path='' as $$
  select room.phase='running'
    and exists(select 1 from jingle.players p where p.tournament_id=room.id and p.status='active')
    and exists(select 1 from jingle.games cursor_game
      join jingle.games complete_game on complete_game.tournament_id=cursor_game.tournament_id
        and complete_game.ordinal<=cursor_game.ordinal and complete_game.status='completed'
      where cursor_game.tournament_id=room.id and cursor_game.id=room.current_game_id
        and (cursor_game.status='completed' or (cursor_game.status in ('intro','skipped') and cursor_game.started_at is null))
        and not exists(select 1 from jingle.duels d where d.game_id=complete_game.id and d.status<>'settled')
        and not exists(select 1 from jingle.duels d where d.game_id=cursor_game.id
          and (d.status not in ('queued','settled') or (cursor_game.status='completed' and d.status<>'settled'))));
$$;

create function jingle.podium_candidates(finish jsonb, place integer)
returns jsonb language sql immutable set search_path='' as $$
  select coalesce(jsonb_agg(standing->'player_id' order by ordinal),'[]'::jsonb)
  from jsonb_array_elements(finish->'ordered') with ordinality r(standing,ordinal)
  where standing->'balance'=finish->'ordered'->(place-1)->'balance'
    and not exists(select 1 from jsonb_each(finish->'fixed_places') fixed where fixed.value=standing->'player_id');
$$;

create function jingle.next_unresolved_place(finish jsonb)
returns integer language sql immutable set search_path='' as $$
  select min(place) from generate_series(1,least(3,jsonb_array_length(finish->'ordered'))) place
  where not (finish->'fixed_places' ? place::text);
$$;

create function jingle.final_order(finish jsonb)
returns jsonb language sql immutable set search_path='' as $$
  with rows as (
    select standing,ordinal,fixed.key::integer as place
    from jsonb_array_elements(finish->'ordered') with ordinality r(standing,ordinal)
    left join jsonb_each(finish->'fixed_places') fixed on fixed.value=standing->'player_id'
  ), ranked as (
    select standing,ordinal,place as rank from rows where place is not null
    union all
    select standing,ordinal,least(3,jsonb_array_length(finish->'ordered'))
      +dense_rank() over(order by (standing->>'balance')::integer desc) as rank from rows where place is null
  ) select coalesce(jsonb_agg(standing||jsonb_build_object('rank',rank) order by rank,ordinal),'[]'::jsonb) from ranked;
$$;

create function jingle.advance_podium(finish jsonb, at timestamptz)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  place integer;
  candidates jsonb;
begin
  loop
    place:=jingle.next_unresolved_place(finish);
    if place is null then
      return finish||jsonb_build_object('step','ready','entered_at',at,'tie',null,'ordered',jingle.final_order(finish));
    end if;
    candidates:=jingle.podium_candidates(finish,place);
    if jsonb_array_length(candidates)<>1 then return jsonb_set(finish,'{tie}','null'::jsonb); end if;
    finish:=jsonb_set(finish,array['fixed_places',place::text],candidates->0);
  end loop;
end;
$$;

create function jingle.start_podium(room_id uuid, at timestamptz)
returns jsonb language sql stable set search_path='' as $$
  select jingle.advance_podium(jsonb_build_object('step','ties','entered_at',at,
    'ordered',jingle.rum_standings(room_id),'tie',null,'fixed_places','{}'::jsonb),at);
$$;

create function jingle.best_podium_measurements(tie jsonb)
returns jsonb language sql immutable set search_path='' as $$
  with errors as (
    select person,ordinal,abs((tie->'measurements_cm'->>person)::numeric-(tie->>'target_cm')::numeric) as error
    from jsonb_array_elements_text(tie->'contenders') with ordinality c(person,ordinal)
  ) select jsonb_agg(person order by ordinal) from errors where error=(select min(error) from errors);
$$;

create function jingle.award_target(finish jsonb, target numeric)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  tie jsonb:=finish->'tie';
  place integer:=jingle.next_unresolved_place(finish);
  candidates jsonb;
begin
  if tie='null'::jsonb then
    candidates:=jingle.podium_candidates(finish,place);
  else
    candidates:=jingle.best_podium_measurements(tie);
  end if;
  return jsonb_set(finish,'{tie}',jsonb_build_object('place',place,'contenders',candidates,
    'target_cm',target,'measurements_cm','{}'::jsonb));
end;
$$;

create function jingle.award_measurement(finish jsonb, player uuid, measured numeric, at timestamptz)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
  tie jsonb;
  best jsonb;
begin
  finish:=jsonb_set(finish,array['tie','measurements_cm',player::text],to_jsonb(measured));
  tie:=finish->'tie';
  if exists(select 1 from jsonb_array_elements_text(tie->'contenders') c where not (tie->'measurements_cm' ? c))
    then return finish; end if;
  best:=jingle.best_podium_measurements(tie);
  if jsonb_array_length(best)<>1 then return finish; end if;
  finish:=jsonb_set(finish,array['fixed_places',tie->>'place'],best->0);
  return jingle.advance_podium(finish,at);
end;
$$;

create function jingle.valid_award_length(input jsonb)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(jsonb_typeof(input)='number' and input#>>'{}' ~ '^[0-9]+(\.[0-9])?$',false);
$$;

create function jingle.reveal_place(step text)
returns integer language sql immutable set search_path='' as $$
  select case step when 'third' then 3 when 'second' then 2 when 'first' then 1 when 'podium' then 1 end;
$$;

create function jingle.award_reveal_duration()
returns interval language sql immutable set search_path='' as $$ select interval '10 seconds'; $$;

create function jingle.award_podium_duration()
returns interval language sql immutable set search_path='' as $$ select interval '15 seconds'; $$;
