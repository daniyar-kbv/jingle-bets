create or replace function jingle.playback_done(room jingle.tournaments, game jingle.games)
returns boolean language sql stable set search_path='' as $$
  select case
    when game.code='rum_pong' and game.status='intro' and room.last_result is null
      then statement_timestamp()>=room.stage_at+interval '6 seconds'
    when game.status='completed' and (room.last_result->>'game_id')::uuid=game.id
      then statement_timestamp()>=room.stage_at+interval '5 seconds'
    when game.id is distinct from (room.last_result->>'game_id')::uuid
      and (jingle.last_payload(room)->>'confirmed_at')::timestamptz=room.stage_at
      then statement_timestamp()>=room.stage_at+interval '10 seconds'
    else true
  end;
$$;
