begin;

create or replace function jingle.begin_timer(duel jingle.duels,new_contenders uuid[],fixed jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  previous integer := (duel.state->>'target_s')::integer;
  target integer;
  serial integer := duel.attempt_no+1;
begin
  if previous between 10 and 30 then
    -- Draw uniformly from the other 20 targets on a tiebreak.
    target := 10+floor(random()*20);
    if target >= previous then target := target+1; end if;
  else
    -- A first draw or a replay of a legacy target above 30 can use all 21.
    target := 10+floor(random()*21);
  end if;
  update jingle.duels set status='playing',started_at=coalesce(started_at,statement_timestamp()),
    attempt_no=serial,draft=null,state=jsonb_build_object('target_s',target,'contenders',new_contenders,'fixed',fixed,
      'attempts',(select jsonb_object_agg(id::text,serial) from unnest(new_contenders) id))
  where id=duel.id;
  update jingle.tournaments set undo_open=false,stage_at=statement_timestamp() where id=duel.tournament_id;
end;
$$;

commit;
