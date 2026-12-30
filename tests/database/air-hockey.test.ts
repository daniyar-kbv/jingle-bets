import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { fixture, ok, sql } from './duel-fixture'

const hockey= (balances?:number[]) => fixture(balances,'air_hockey')

it('publishes a fixed 13-player Hockey queue, permits a skip before betting, and introduces Blackjack',async()=>{
  const f=hockey(Array.from({length:13},(_,i)=>110-i*5))
  ok(await f.progress('show_schedule',{game_id:f.game}))
  const state=(await f.state()).control!
  expect(state.schedule.slice().reverse().flat()).toEqual(f.ids)
  expect(state.schedule.map(group=>group.length).sort()).toEqual([2,2,2,2,2,3])
  expect((await f.screen()).current).toMatchObject({scene:'schedule'})
  expect(await f.progress('show_schedule',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.progress('skip',{game_id:f.game}))
  expect(await f.step(state.next_duel_id!,'advance')).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'blackjack'})
})

it('plays two full drawn rounds before settling one trio, freezes withdrawal, and checks every match and guard',async()=>{
  const f=hockey()
  const sorted=[1,2,3].sort((a,b)=>f.ids[b].localeCompare(f.ids[a]))
  const [a,b,c]=sorted
  const [duel]=f.fixed(sorted)
  const hostPayload=(action:string,winner?:number)=>({game_id:f.game,duel_id:duel,action,
    ...(winner===undefined?{}:{winner:f.ids[winner]})})
  const win=(player:number)=>f.step(duel,'hockey_win',{winner:f.ids[player]})
  const control=async()=>(await f.state()).control!
  ok(await f.step(duel,'advance'))
  expect((await f.state()).personal).toMatchObject({task:{kind:'bet',stakes:[10,20]}})
  expect(await f.ticket(duel,4,b,30)).toEqual({ok:false,error:'invalid_input'})
  expect(await f.ticket(duel,a,b,20)).toEqual({ok:false,error:'not_eligible'})
  ok(await f.ticket(duel,0,b,20))
  ok(await f.ticket(duel,4,c,10))
  expect(await f.history(0,4)).toMatchObject([{reason:'entry'}])
  expect((await f.screen()).current).toMatchObject({scene:'betting',award:40,multiplier:3,confirmed:2})
  expect(JSON.stringify(await f.screen())).not.toContain('"stake"')
  ok(await f.step(duel,'availability',{available_ids:[c,b,a].map(i=>f.ids[i]),confirm_no_play:false}))
  ok(await f.step(duel,'close_bets'))
  ok(await f.step(duel,'start'))
  expect((await control()).available).toEqual(sorted.map(i=>f.ids[i]))
  expect((await f.state(a)).control).toBeNull()
  expect(await f.send('duel_step',{...hostPayload('hockey_win',a),control_version:(await control()).control_version},a))
    .toEqual({ok:false,error:'access_denied'})
  expect(await win(c)).toEqual({ok:false,error:'not_eligible'})
  expect(await f.step(duel,'memory_result',{places:f.places([a,1],[b,2],[c,3])})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.step(duel,'restart_timer',{player_id:f.ids[a]})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.send('submit_timer',{duel_id:duel,attempt_no:1,elapsed_cs:1500},a)).toEqual({ok:false,error:'attempt_expired'})
  const staleVersion=(await control()).control_version
  const operation=randomUUID()
  const first={...hostPayload('hockey_win',a),control_version:staleVersion}
  const writes=await Promise.all([f.send('duel_step',first,0,operation),f.send('duel_step',first,0,operation)])
  expect(writes.map(result=>ok(result).duplicate).sort()).toEqual([false,true])
  expect(await f.send('duel_step',{...hostPayload('hockey_win',b),control_version:staleVersion})).toEqual({ok:false,error:'stale_state'})
  expect(await win(a)).toEqual({ok:false,error:'not_eligible'})
  ok(await win(b))
  ok(await f.step(duel,'undo_step'))
  expect((await control()).active_play).toEqual({matches:[{seats:[f.ids[a],f.ids[b]],winner:f.ids[a]}]})
  ok(await f.step(duel,'undo_step'))
  expect(await control()).toMatchObject({active_play:{matches:[]},can_undo_step:false,review_ready:false})
  await expect(f.step(duel,'undo_step')).resolves.toEqual({ok:false,error:'wrong_phase'})
  for(let round=0;round<2;round++){
    ok(await win(a))
    ok(await win(b))
    ok(await win(c))
    const matches=[
      {seats:[f.ids[a],f.ids[b]],winner:f.ids[a]},
      {seats:[f.ids[b],f.ids[c]],winner:f.ids[b]},
      {seats:[f.ids[c],f.ids[a]],winner:f.ids[c]},
    ]
    expect(await control()).toMatchObject({duel_status:'review',draft:null,review_ready:false,can_undo_step:true,active_play:{matches}})
    expect((await f.screen()).current).toMatchObject({scene:'duel',starts:null,matches,bets:expect.arrayContaining([
      expect.objectContaining({pick_id:f.ids[b],stake:20})])})
    expect(await f.confirm(duel)).toEqual({ok:false,error:'wrong_phase'})
    expect(f.balancesNow()).toEqual([30,50,50,50,40,50])
    ok(await f.step(duel,'undo_step'))
    expect(await control()).toMatchObject({duel_status:'playing',active_play:{matches:matches.slice(0,2)}})
    ok(await win(c))
    ok(await f.step(duel,'start'))
    expect(await control()).toMatchObject({duel_status:'playing',active_play:{matches:[]},can_undo_step:false})
    expect(await f.step(duel,'undo_step')).toEqual({ok:false,error:'wrong_phase'})
    expect(await f.ticket(duel,0,a,10,1,1)).toEqual({ok:false,error:'bets_closed'})
  }
  ok(await win(b))
  ok(await win(b))
  expect(await f.confirm(duel)).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.ids[c]}))
  expect(await f.step(duel,'availability',{available_ids:[f.ids[a],f.ids[b]],confirm_no_play:false})).toEqual({ok:false,error:'wrong_phase'})
  expect(await control()).toMatchObject({available:sorted.map(i=>f.ids[i]),duel_status:'playing',review_ready:false})
  ok(await win(a))
  expect(await control()).toMatchObject({duel_status:'review',review_ready:true,draft:{type:'played',places:f.places([b,1],[a,2],[c,3])}})
  expect(f.balancesNow()).toEqual([30,50,50,50,40,50])
  const confirmId=randomUUID()
  const payload={game_id:f.game,duel_id:duel,control_version:(await control()).control_version}
  const replies=await Promise.all([f.send('confirm_result',payload,0,confirmId),f.send('confirm_result',payload,0,confirmId)])
  expect(replies.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  const balances=f.balancesNow()
  expect([balances[0],balances[b],balances[a],balances[c],balances[4]]).toEqual([90,90,70,50,40])
  expect((await f.history(0)).filter(row=>row.reason==='return').map(row=>row.delta)).toEqual([60])
  expect(await f.screen()).toMatchObject({game:'air_hockey',current:{scene:'result',winner:{id:f.ids[b]}}})
})

it('keeps the relative assigned order and 2× wager when reducing a trio after betting starts',async()=>{
  const f=hockey()
  const [a,b,c]=[1,2,3].sort((a,b)=>f.ids[b].localeCompare(f.ids[a]))
  const [duel]=f.fixed([a,b,c])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,0,a,20))
  ok(await f.ticket(duel,4,b,20))
  ok(await f.step(duel,'availability',{available_ids:[f.ids[c],f.ids[a]],confirm_no_play:false}))
  expect((await f.state()).personal).toMatchObject({task:{ticket:{multiplier:2}}})
  ok(await f.step(duel,'close_bets'))
  ok(await f.step(duel,'start'))
  expect(await f.step(duel,'hockey_win',{winner:f.ids[b]})).toEqual({ok:false,error:'not_eligible'})
  ok(await f.step(duel,'hockey_win',{winner:f.ids[a]}))
  expect((await f.screen()).current).toMatchObject({scene:'duel',matches:[{seats:[f.ids[a],f.ids[c]],winner:f.ids[a]}]})
  expect((await f.state()).control!.draft).toEqual({type:'played',places:f.places([a,1],[c,2])})
  ok(await f.confirm(duel))
  const balances=f.balancesNow()
  expect([balances[0],balances[a],balances[b],balances[c],balances[4]]).toEqual([70,90,50,50,50])
  expect(await f.history(0,4)).toMatchObject([{seq:1,reason:'entry'}])
})

it('preserves disclosure across postponement and corrects Hockey from an open Memory window after skips',async()=>{
  const f=hockey()
  const [duel,other]=f.fixed([1,2],[3,5])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,4,1,20))
  ok(await f.ticket(duel,4,1,10,1,1))
  ok(await f.step(duel,'postpone'))
  expect(f.balancesNow()[4]).toBe(50)
  expect(await f.history(0,4)).toMatchObject([{seq:1,reason:'entry'}])
  ok(await f.step(other,'availability',{available_ids:[],confirm_no_play:true}))
  f.age(other)
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,4,1,10,2))
  ok(await f.ticket(duel,4,1,20,2,1))
  ok(await f.step(duel,'close_bets'))
  expect(await f.history(0,4)).toMatchObject([{seq:2,reason:'stake',delta:-20},{seq:1,reason:'entry'}])
  ok(await f.step(duel,'start'))
  ok(await f.step(duel,'hockey_win',{winner:f.ids[1]}))
  ok(await f.confirm(duel))
  const latest=(await f.state()).control!.undoable!.result_id
  expect(f.balancesNow()[4]).toBe(70)
  const memory=randomUUID()
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status) VALUES ('${memory}','${f.room}',8,'memory','pending');`)
  f.age(duel)
  ok(await f.progress('introduce',{game_id:f.next}))
  ok(await f.progress('skip',{game_id:f.next}))
  ok(await f.progress('introduce',{game_id:memory}))
  ok(await f.progress('show_schedule',{game_id:memory}))
  const scheduled=(await f.state()).control!
  const next=scheduled.next_duel_id!
  const spectator=[1,2,3,4,5].find(i=>!scheduled.assigned.includes(f.ids[i]))!
  ok(await f.host('duel_step',{game_id:memory,duel_id:next,action:'advance'}))
  const pick=f.ids.findIndex(id=>id===scheduled.assigned[0])
  ok(await f.ticket(next,spectator,pick,10))
  const previousHistory=await f.history(0,spectator)
  ok(await f.progress('undo_result',{result_id:latest}))
  expect((await f.state()).game).toBe('air_hockey')
  expect((await f.state()).control).toMatchObject({can_undo_step:true,review_ready:true,
    active_play:{matches:[{seats:[f.ids[1],f.ids[2]],winner:f.ids[1]}]}})
  ok(await f.step(duel,'undo_step'))
  ok(await f.step(duel,'hockey_win',{winner:f.ids[2]}))
  ok(await f.confirm(duel))
  expect(await f.screen()).toMatchObject({game:'air_hockey',current:{scene:'result',winner:{id:f.ids[2]}}})
  expect((await f.state()).game).toBe('memory')
  const resumed=(await f.state(spectator)).personal
  expect(resumed).toMatchObject({task:{kind:'bet',duel_id:next,window_no:2,ticket:null}})
  const finalHistory=await f.history(0,spectator)
  expect(finalHistory.filter(row=>row.delta===-10||row.delta===10)).toEqual(previousHistory.filter(row=>row.delta===-10||row.delta===10))
  expect((await f.history(0,4)).filter(row=>row.reason==='stake').map(row=>row.delta)).toEqual([-20])
  f.age(duel)
  expect((await f.screen()).current).toMatchObject({scene:'betting',confirmed:0})
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}'
    AND p.balance<>(SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
})

it('plays all six Hockey groups after correcting Roulette through a Minesweeper skip, then resumes the Blackjack intro after correction',async()=>{
  const f=hockey(Array(13).fill(50))
  const roulette=randomUUID(),minesweeper=randomUUID()
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status,roster)
    VALUES ('${roulette}','${f.room}',3,'card_roulette','intro',ARRAY[${f.ids.map(id=>`'${id}'::uuid`).join(',')}]),
      ('${minesweeper}','${f.room}',4,'minesweeper','pending','{}');
    UPDATE jingle.games SET status='pending' WHERE id='${f.game}';
    UPDATE jingle.tournaments SET current_game_id='${roulette}' WHERE id='${f.room}';`)
  const casino=(action:string,fields:object={})=>f.host('casino_step',{game_id:roulette,action,...fields})
  const ageRoulette=(seconds=12)=>sql(`WITH stamp AS (SELECT now()-make_interval(secs=>${seconds}) AS at), aged AS (
    UPDATE jingle.games SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${roulette}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${f.room}';`)
  ok(await f.progress('issue_chips',{game_id:roulette}))
  ok(await casino('play'))
  ok(await casino('collect'))
  for(const [i,player_id] of f.ids.entries()) ok(await casino('correct',{player_id,count_version:0,total:i===0?65:50}))
  ok(await casino('review'))
  ok(await f.host('confirm_result',{game_id:roulette,duel_id:null}))
  const original=(await f.state()).control!.undoable!.result_id
  ageRoulette()
  ok(await f.progress('introduce',{game_id:minesweeper}))
  ok(await f.progress('skip',{game_id:minesweeper}))
  ok(await f.progress('introduce',{game_id:f.game}))
  ok(await f.progress('show_schedule',{game_id:f.game}))
  const schedule=(await f.state()).control!
  const first=schedule.next_duel_id!
  const bettor=[1,2,3,4,5].find(i=>!schedule.assigned.includes(f.ids[i]))!
  const pick=f.ids.findIndex(id=>id===schedule.assigned[0])
  ok(await f.step(first,'advance'))
  ok(await f.ticket(first,bettor,pick,20))
  expect(await f.progress('skip',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.progress('undo_result',{result_id:original}))
  expect(f.balancesNow()).toEqual(Array(13).fill(50))
  expect(await f.history(0,bettor)).toMatchObject([{seq:1,reason:'entry',delta:50}])
  ok(await casino('resume_collection'))
  ok(await casino('correct',{player_id:f.ids[0],count_version:1,total:60}))
  ok(await casino('review'))
  ok(await f.host('confirm_result',{game_id:roulette,duel_id:null}))
  expect(await f.screen()).toMatchObject({game:'card_roulette',current:{scene:'result'},next:{scene:'standings'}})
  expect((await f.state()).control!.schedule).toEqual(schedule.schedule)
  ageRoulette()
  expect(await f.screen()).toMatchObject({game:'air_hockey',current:{scene:'betting',confirmed:0}})
  expect(await f.ticket(first,bettor,pick,20)).toEqual({ok:false,error:'bets_closed'})
  expect(await f.history(0,bettor)).toMatchObject([{seq:1,reason:'entry',delta:50}])
  let duel=first
  let lastLineup:number[]=[]
  for(let i=0;i<schedule.schedule.length;i++){
    if(i>0) ok(await f.step(duel,'advance'))
    const lineup=(await f.state()).control!.available.map(id=>f.ids.findIndex(player=>player===id))
    const [a,b,c]=lineup
    ok(await f.step(duel,'close_bets'))
    ok(await f.step(duel,'start'))
    expect(await f.progress('undo_result',{result_id:original})).toEqual({ok:false,error:'undo_closed'})
    ok(await f.step(duel,'hockey_win',{winner:f.ids[a]}))
    if(c!==undefined) {
      ok(await f.step(duel,'hockey_win',{winner:f.ids[b]}))
      ok(await f.step(duel,'hockey_win',{winner:f.ids[a]}))
    }
    ok(await f.confirm(duel))
    f.age(duel)
    const state=(await f.state()).control!
    expect(state.can_finish).toBe(i===schedule.schedule.length-1)
    if(state.next_duel_id) duel=state.next_duel_id
    lastLineup=lineup
  }
  expect((await f.screen()).current).toMatchObject({scene:'standings'})
  expect(f.balancesNow().reduce((sum,value)=>sum+value,0)).toBe(920)
  const lastResult=(await f.state()).control!.undoable!.result_id
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'blackjack'})
  ok(await f.progress('undo_result',{result_id:lastResult}))
  const [a,b]=lastLineup
  ok(await f.step(duel,'undo_step'))
  if(lastLineup.length===3) {
    ok(await f.step(duel,'undo_step'))
    ok(await f.step(duel,'undo_step'))
    ok(await f.step(duel,'hockey_win',{winner:f.ids[b]}))
    ok(await f.step(duel,'hockey_win',{winner:f.ids[b]}))
  }
  ok(await f.step(duel,'hockey_win',{winner:f.ids[lastLineup.length===3?a:b]}))
  ok(await f.confirm(duel))
  expect(await f.screen()).toMatchObject({game:'air_hockey',current:{scene:'result',winner:{id:f.ids[b]}}})
  f.age(duel)
  expect((await f.screen()).current).toEqual({scene:'intro',game:'blackjack'})
  expect(f.balancesNow().reduce((sum,value)=>sum+value,0)).toBe(920)
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}'
    AND p.balance<>(SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
},20000)
