begin;

create or replace function jingle.timer_tv_scene(game jingle.games, duel jingle.duels)
returns jsonb language plpgsql stable set search_path='' as $$
begin
  if duel.status in ('betting_open','locked') then
    if duel.status='locked' then return jsonb_build_object('scene','locked','bets',jingle.shown_tickets(duel,false),
      'choices',jingle.duel_choices(duel,duel.available_ids,false),'multiplier',cardinality(duel.available_ids)); end if;
    return jsonb_build_object('scene','betting','choices',jingle.duel_choices(duel,duel.available_ids,true),
      'confirmed',jingle.betting_response(duel)->'confirmed','award',jingle.duel_win_award(duel.code),'multiplier',greatest(2,cardinality(duel.available_ids)));
  elsif duel.code='memory' and duel.status in ('playing','review') and duel.state->>'starts' is not null then
    return jsonb_build_object('scene','duel','contestants',jingle.duel_choices(duel,duel.available_ids,false),
      'bets',jingle.shown_tickets(duel,false),'starts',duel.state->'starts','matches','[]'::jsonb);
  elsif duel.code='air_hockey' and duel.status in ('playing','review') and duel.state->'matches' is not null then
    return jsonb_build_object('scene','duel','contestants',jingle.duel_choices(duel,
        jingle.hockey_lineup(duel.assigned_ids,duel.available_ids),false),
      'bets',jingle.shown_tickets(duel,false),'starts',null,'matches',duel.state->'matches');
  elsif duel.status='playing' then
    return jsonb_build_object('scene','timer','contestants',jingle.rum_faces(duel.tournament_id,duel.state->'contenders'),
      'target_s',duel.state->'target_s');
  elsif duel.status='review' then
    if duel.state is null then return jsonb_build_object('scene','locked','bets',jingle.shown_tickets(duel,false),
      'choices',jingle.duel_choices(duel,duel.assigned_ids,false),'multiplier',null::integer); end if;
    return (select jsonb_build_object('scene','timer_results','readings',coalesce(jsonb_agg(
      jsonb_build_object('player',jingle.face(p),'elapsed_cs',r.elapsed_cs,'error_cs',r.error_cs)
      order by r.error_cs,p.created_at,p.id),'[]'::jsonb))
      from jingle.timer_readings(duel) r join jingle.players p on p.id=r.player_id);
  elsif game.state->>'schedule_shown'='true' and game.status<>'skipped' then
    return (select jsonb_build_object('scene','schedule','groups',coalesce(jsonb_agg(
      jingle.duel_choices(d,d.assigned_ids,false) order by d.queue_position),'[]'::jsonb))
      from jingle.duels d where d.game_id=game.id);
  end if;
  return jsonb_build_object('scene','intro','game',game.code);
end;
$$;

commit;
