import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import type { Cups, Seat } from '../../src/contracts'
import { fixture, ok, sql } from './duel-fixture'

const initial={1:5,2:5,3:5,5:5}

function bounce(balances?:number[]) {
  const f=fixture(balances,'bounce_pong')
  const start=()=>f.progress('start_team',{game_id:f.game})
  const score=(action:string,fields:object={})=>f.host('score_team',{game_id:f.game,action,...fields})
  const hit=(points:number)=>score('throw',{points})
  const seed=(a:number,b:number,remaining:Cups,starts:Seat='A')=>{
    const teams={A:f.ids.slice(0,f.ids.length/2),B:f.ids.slice(f.ids.length/2)}
    const state={teams,starts,active:'A',scores:{A:a,B:b},turns:{A:11,B:starts==='A'?11:12},remaining,round:'regular'}
    sql(`UPDATE jingle.games SET status='playing',started_at=statement_timestamp(),
      state='${JSON.stringify(state)}'::jsonb WHERE id='${f.game}';`)
    return state
  }
  const settle=()=>f.host('confirm_result',{game_id:f.game,duel_id:null})
  const age=(game=f.game,seconds=12)=>sql(`WITH stamp AS (SELECT now()-make_interval(secs=>${seconds}) AS at), aged AS (
    UPDATE jingle.games SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${game}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${f.room}';`)
  const total=()=>Number(sql(`SELECT sum(balance) FROM jingle.players WHERE tournament_id='${f.room}';`))
  return {...f,start,score,hit,seed,settle,age,total}
}

it('starts Bounce Pong separately and finds the exact balanced 6/7 split with zero balances and an absent member',async()=>{
  const amounts=[260,210,175,150,135,110,70,65,45,35,30,15,0,50]
  const eligible=amounts.slice(0,-1)
  const f=bounce(amounts)
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.ids.at(-1)}))
  expect(await f.screen()).toMatchObject({game:'bounce_pong',current:{scene:'intro',game:'bounce_pong'}})
  expect((await f.state()).control).toMatchObject({scoring:null,can_skip:true})
  const previous=f.total()
  ok(await f.start())
  const view=await f.state()
  const play=view.control!.scoring!
  expect(play).toMatchObject({active:play.starts,scores:{A:0,B:0},turns:{A:0,B:0},remaining:initial,round:'regular'})
  expect([play.teams.A.length,play.teams.B.length].sort()).toEqual([6,7])
  expect([...play.teams.A,...play.teams.B].sort()).toEqual(f.ids.slice(0,-1).sort())
  const observed=Math.abs(play.teams.A.reduce((total,id)=>total+amounts[f.ids.findIndex(p=>p===id)],0)
    -play.teams.B.reduce((total,id)=>total+amounts[f.ids.findIndex(p=>p===id)],0))
  const chips=eligible.reduce((total,amount)=>total+amount,0)
  let ideal=chips
  for(let mask=0;mask<2**eligible.length;mask++){
    const selected=eligible.filter((_,i)=>mask&(1<<i))
    if(selected.length===6) ideal=Math.min(ideal,Math.abs(chips-2*selected.reduce((total,amount)=>total+amount,0)))
  }
  expect(observed).toBe(ideal)
  expect((await f.state(1))).toMatchObject({game:'bounce_pong',control:null,personal:{task:{kind:'wait'},balance:amounts[1]}})
  expect(await f.screen()).toMatchObject({current:{scene:'teams',award:80,starts:play.starts,scores:play}})
  expect(await f.start()).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.progress('skip',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  expect(f.total()).toBe(previous)
})

it('skips Bounce Pong from the introduction without creating a contest or award',async()=>{
  const f=bounce()
  ok(await f.progress('skip',{game_id:f.game}))
  expect(await f.start()).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'memory'})
  expect(f.total()).toBe(300)
})

it('keeps scoring after 24:24 → 25:24 → 25:26 and rejects only exhausted or invalid values',async()=>{
  const f=bounce()
  const saved=f.seed(24,24,{1:2,2:1,3:1,5:0})
  expect(await f.hit(5)).toEqual({ok:false,error:'not_eligible'})
  expect(await f.hit(4)).toEqual({ok:false,error:'invalid_input'})
  expect((await f.state()).control!.scoring).toEqual(saved)
  ok(await f.hit(1))
  expect((await f.state()).control!.scoring).toMatchObject({active:'B',scores:{A:25,B:24},remaining:{1:1,2:1,3:1,5:0}})
  ok(await f.hit(2))
  expect(await f.state()).toMatchObject({status:'playing',control:{draft:null,review_ready:false,scoring:{
    active:'A',scores:{A:25,B:26},turns:{A:12,B:12},remaining:{1:1,2:0,3:1,5:0}}}})
  expect(await f.settle()).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.hit(0))
  expect((await f.state()).control!.scoring).toMatchObject({active:'B',scores:{A:25,B:26},turns:{A:13,B:12},
    remaining:{1:1,2:0,3:1,5:0}})
  ok(await f.score('undo_step'))
  expect((await f.state()).control!.scoring).toMatchObject({active:'A',turns:{A:12,B:12}})
  expect(f.total()).toBe(300)
})

it.each([
  [25,20,3,{1:2,2:1,3:2,5:0},28],
  [27,27,1,{1:1,2:0,3:0,5:0},28],
  [26,20,5,{1:1,2:0,3:1,5:1},31],
] as const)('uses the full hit at %i:%i and enters review on %i points at once',async(a,b,points,remaining,final)=>{
  const f=bounce()
  const original=f.seed(a,b,remaining,points===5?'B':'A')
  ok(await f.hit(points))
  const field=await f.state()
  const counts={...remaining,[points]:remaining[points]-1}
  expect(field).toMatchObject({status:'review',control:{review_ready:true,can_undo_step:true,
    draft:{type:'team',winner:'A',excluded:[]},scoring:{scores:{A:final,B:b},turns:{...original.turns,A:12},remaining:counts}}})
  expect(final+b+Object.entries(counts).reduce((sum,[weight,n])=>sum+Number(weight)*n,0)).toBe(55)
  expect((await f.screen()).current).toMatchObject({scene:'teams',scores:field.control!.scoring})
  for(const extra of [0,1,2,3,5]) expect(await f.hit(extra)).toEqual({ok:false,error:'wrong_phase'})
  expect(f.total()).toBe(300)
  ok(await f.score('undo_step'))
  expect(await f.state()).toMatchObject({status:'playing',control:{draft:null,review_ready:false,scoring:original}})
  expect(await f.settle()).toEqual({ok:false,error:'wrong_phase'})
})

it('guards scoring scope and race, pays 80 once including a participant who withdrew, and supports review exclusions',async()=>{
  const f=bounce()
  f.seed(25,20,{1:2,2:1,3:2,5:0})
  const request={game_id:f.game,action:'throw',points:3,control_version:(await f.state()).control!.control_version}
  expect(await f.send('score_team',request,1)).toEqual({ok:false,error:'access_denied'})
  expect(await f.send('score_team',{...request,game_id:f.next})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.send('score_team',{...request,points:'3'})).toEqual({ok:false,error:'invalid_input'})
  const operations=[randomUUID(),randomUUID()]
  const results=await Promise.all(operations.map(id=>f.send('score_team',request,0,id)))
  expect(results.filter(result=>result.ok)).toHaveLength(1)
  expect(results).toContainEqual({ok:false,error:'stale_state'})
  const accepted=results.findIndex(result=>result.ok)
  expect(ok(await f.send('score_team',request,0,operations[accepted])).duplicate).toBe(true)
  expect(await f.send('score_team',{...request,points:5},0,operations[accepted])).toEqual({ok:false,error:'operation_conflict'})
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.ids[1]}))
  expect(await f.score('set_exclusions',{excluded:[randomUUID()]})).toEqual({ok:false,error:'not_eligible'})
  ok(await f.score('set_exclusions',{excluded:[f.ids[2]]}))
  expect(f.balancesNow()).toEqual([50,50,50,50,50,50])
  const confirm={game_id:f.game,duel_id:null,control_version:(await f.state()).control!.control_version}
  const id=randomUUID()
  const confirmations=await Promise.all([f.send('confirm_result',confirm,0,id),f.send('confirm_result',confirm,0,id)])
  expect(confirmations.map(result=>ok(result).duplicate).sort()).toEqual([false,true])
  expect(f.balancesNow()).toEqual([130,130,50,50,50,50])
  expect(await f.history(1)).toMatchObject([{reason:'team_award',delta:80,balance_after:130},{reason:'entry'}])
  expect(await f.screen()).toMatchObject({game:'bounce_pong',current:{scene:'result',winning_team:'A',
    awards:expect.arrayContaining([{player:expect.objectContaining({id:f.ids[1]}),delta:80}])}})
  f.age()
  expect((await f.screen()).current).toMatchObject({scene:'standings'})
  expect((await f.state()).control!.can_finish).toBe(true)
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'memory'})
  expect(ok(await f.send('confirm_result',confirm,0,id)).duplicate).toBe(true)
})

it.each([false,true])('corrects the winner from the first Memory window (locked=%s) and safely resumes betting',async locked=>{
  const f=bounce()
  const previous=randomUUID(),previousResult=randomUUID()
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status,started_at,completed_at,result) VALUES (
    '${previous}','${f.room}',6,'blackjack','completed',now()-interval '20 seconds',now()-interval '15 seconds',
    jsonb_build_object('id','${previousResult}','outcome','{"type":"casino","closing":{}}'::jsonb,
      'confirmed_at',now()-interval '15 seconds','before','[]'::jsonb,'after',jingle.rum_standings('${f.room}'),'awards','{}'::jsonb));
    UPDATE jingle.tournaments SET last_result=jsonb_build_object('game_id','${previous}','duel_id',null,'result_id','${previousResult}'),
      undo_open=true WHERE id='${f.room}';`)
  const lineup=f.seed(27,27,{1:1,2:0,3:0,5:0})
  ok(await f.hit(1))
  ok(await f.settle())
  const result=(await f.state()).control!.undoable!.result_id
  expect(f.total()).toBe(540)
  f.age()
  ok(await f.progress('introduce',{game_id:f.next}))
  ok(await f.progress('show_schedule',{game_id:f.next}))
  const schedule=(await f.state()).control!
  const duel=schedule.next_duel_id!
  const [bettor]=[1,2,3,4,5].filter(i=>!schedule.assigned.includes(f.ids[i]))
  const pick=f.ids.findIndex(id=>id===schedule.assigned[0])
  const duelStep=(action:string)=>f.host('duel_step',{game_id:f.next,duel_id:duel,action})
  ok(await duelStep('advance'))
  ok(await f.ticket(duel,bettor,pick,10))
  ok(await f.ticket(duel,bettor,pick,20,1,1))
  if(locked) ok(await duelStep('close_bets'))
  ok(await f.progress('undo_result',{result_id:result}))
  expect(sql(`SELECT last_result->>'result_id' FROM jingle.tournaments WHERE id='${f.room}';`)).toBe(previousResult)
  expect(await f.state()).toMatchObject({game:'bounce_pong',status:'review',control:{
    scoring:{teams:lineup.teams,scores:{A:28,B:27}},draft:{type:'team',winner:'A'}}})
  expect(f.balancesNow()).toEqual([50,50,50,50,50,50])
  const visible=(await f.history(0,bettor)).filter(row=>['stake','stake_edit','refund'].includes(row.reason))
  expect(visible.map(row=>[row.reason,row.delta])).toEqual(locked?[['refund',20],['stake',-20]]:[])
  ok(await f.score('undo_step'))
  ok(await f.hit(0))
  ok(await f.hit(1))
  ok(await f.settle())
  expect(f.balancesNow()).toEqual([50,50,50,130,130,130])
  expect(await f.screen()).toMatchObject({game:'bounce_pong',current:{scene:'result',winning_team:'B'},next:{scene:'standings',
    rows:expect.arrayContaining([expect.objectContaining({id:f.ids[3],delta:80,rank_gain:0})])}})
  expect((await f.state()).control!.schedule).toEqual(schedule.schedule)
  expect((await f.state(bettor)).personal).toMatchObject({task:{duel_id:duel,window_no:2,ticket:null}})
  expect(await f.ticket(duel,bettor,pick,10)).toEqual({ok:false,error:'bets_closed'})
  f.age(f.game,6)
  expect(await f.screen()).toMatchObject({current:{scene:'standings'},next:{scene:'betting',confirmed:0}})
  f.age()
  expect(await f.screen()).toMatchObject({game:'memory',current:{scene:'betting',confirmed:0}})
  ok(await duelStep('close_bets'))
  ok(await duelStep('start'))
  const latest=(await f.state()).control?.undoable
  expect(latest).toBeNull()
  const corrected=sql(`SELECT last_result->>'result_id' FROM jingle.tournaments WHERE id='${f.room}';`)
  expect(await f.progress('undo_result',{result_id:corrected})).toEqual({ok:false,error:'undo_closed'})
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}' AND p.balance<>
    (SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
})

it('corrects Blackjack through the untouched Bounce Pong introduction and draws using the corrected balances',async()=>{
  const f=bounce([0,35,40,45,60,70])
  const blackjack=randomUUID()
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status,roster)
    SELECT '${blackjack}','${f.room}',6,'blackjack','intro',roster FROM jingle.games WHERE id='${f.game}';
    UPDATE jingle.games SET status='pending' WHERE id='${f.game}';
    UPDATE jingle.tournaments SET current_game_id='${blackjack}' WHERE id='${f.room}';`)
  const casino=(action:string,fields:object={})=>f.host('casino_step',{game_id:blackjack,action,...fields})
  ok(await f.progress('issue_chips',{game_id:blackjack}))
  ok(await casino('play'))
  ok(await casino('collect'))
  for(const [i,player_id] of f.ids.entries()) ok(await casino('correct',{player_id,count_version:0,total:i===0?25:f.balancesNow()[i]}))
  ok(await f.host('casino_step',{game_id:blackjack,action:'review'}))
  ok(await f.host('confirm_result',{game_id:blackjack,duel_id:null}))
  const result=(await f.state()).control!.undoable!.result_id
  f.age(blackjack)
  ok(await f.progress('introduce',{game_id:f.game}))
  ok(await f.progress('undo_result',{result_id:result}))
  expect(f.balancesNow()[0]).toBe(10)
  ok(await casino('resume_collection'))
  ok(await casino('correct',{player_id:f.ids[0],count_version:1,total:55}))
  ok(await casino('review'))
  ok(await f.host('confirm_result',{game_id:blackjack,duel_id:null}))
  expect(await f.screen()).toMatchObject({game:'blackjack',current:{scene:'result'}})
  expect(await f.start()).toEqual({ok:false,error:'wrong_phase'})
  f.age(blackjack)
  expect(await f.screen()).toMatchObject({game:'bounce_pong',current:{scene:'intro'}})
  ok(await f.start())
  const final=(await f.state()).control!.scoring!
  const weights=[55,35,40,45,60,70]
  const teamA=final.teams.A.reduce((sum,id)=>sum+weights[f.ids.findIndex(p=>p===id)],0)
  expect(Math.abs(2*teamA-weights.reduce((sum,n)=>sum+n,0))).toBe(5)
  expect((await f.history(0)).filter(row=>row.reason==='casino_credit').map(row=>row.delta)).toEqual([10])
})

it('waits for corrected Air Hockey playback at the Bounce Pong introduction when Blackjack was skipped',async()=>{
  const f=bounce()
  const hockey=randomUUID(),duel=randomUUID(),oldResult=randomUUID()
  const ids=f.ids.slice(0,2)
  const startingSeats=`ARRAY['${ids.join("'::uuid,'")}'::uuid]`
  const draft={type:'played',places:[{player_id:ids[0],place:1},{player_id:ids[1],place:2}]}
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status,started_at,completed_at,state)
      VALUES ('${hockey}','${f.room}',5,'air_hockey','completed',now()-interval '30 seconds',now()-interval '20 seconds',
        '{"schedule_shown":true,"revealed_bet_ids":[]}');
    INSERT INTO jingle.duels(id,tournament_id,game_id,code,queue_position,assigned_ids,available_ids,status,state,draft,result)
      VALUES ('${duel}','${f.room}','${hockey}','air_hockey',1,${startingSeats},${startingSeats},'settled',
        '${JSON.stringify({matches:[{seats:ids,winner:ids[0]}]})}','${JSON.stringify(draft)}',
        jsonb_build_object('id','${oldResult}','outcome','${JSON.stringify(draft)}'::jsonb,'confirmed_at',now()-interval '20 seconds',
          'before','[]'::jsonb,'after',jingle.rum_standings('${f.room}'),'awards','{}'::jsonb));
    UPDATE jingle.tournaments SET last_result=jsonb_build_object('game_id','${hockey}','duel_id','${duel}','result_id','${oldResult}'),
      undo_open=true WHERE id='${f.room}';`)
  ok(await f.progress('undo_result',{result_id:oldResult}))
  ok(await f.host('confirm_result',{game_id:hockey,duel_id:duel}))
  expect(await f.screen()).toMatchObject({game:'air_hockey',current:{scene:'result'},next:{scene:'standings'}})
  expect(await f.state()).toMatchObject({game:'bounce_pong',status:'intro',control:{can_skip:false}})
  expect(await f.start()).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.progress('skip',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  sql(`WITH stamp AS (SELECT now()-interval '12 seconds' AS at), aged AS (
    UPDATE jingle.duels SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${duel}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${f.room}';`)
  expect((await f.screen()).current).toEqual({scene:'intro',game:'bounce_pong'})
  ok(await f.start())
})

it('undoes each exclusion before the winning throw and retains that stack across settlement reversal',async()=>{
  const f=bounce()
  const original=f.seed(25,20,{1:2,2:1,3:2,5:0})
  ok(await f.hit(3))
  const winning=(await f.state()).control!.scoring
  for(const excluded of [[f.ids[0]],[f.ids[0],f.ids[1]]]) ok(await f.score('set_exclusions',{excluded}))
  expect(JSON.parse(sql(`SELECT undo_stack FROM jingle.games WHERE id='${f.game}';`))).toEqual([
    {state:original,draft:null},
    {state:winning,draft:{type:'team',winner:'A',excluded:[]}},
    {state:winning,draft:{type:'team',winner:'A',excluded:[f.ids[0]]}},
  ])
  ok(await f.settle())
  expect(f.balancesNow()).toEqual([50,50,130,50,50,50])
  ok(await f.progress('undo_result',{result_id:(await f.state()).control!.undoable!.result_id}))
  expect(f.balancesNow()).toEqual([50,50,50,50,50,50])
  for(const excluded of [[f.ids[0]],[]]){
    ok(await f.score('undo_step'))
    expect(await f.state()).toMatchObject({status:'review',control:{
      scoring:winning,review_ready:true,draft:{type:'team',winner:'A',excluded}}})
  }
  ok(await f.score('undo_step'))
  expect(await f.state()).toMatchObject({status:'playing',control:{
    scoring:original,review_ready:false,draft:null,can_undo_step:false}})
  expect(await f.score('undo_step')).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.settle()).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.hit(3))
  ok(await f.settle())
  expect(f.balancesNow()).toEqual([130,130,130,50,50,50])
})

it('plays a physical sequence from the opening throw and notifies the TV on every scoring change',async()=>{
  const f=bounce()
  ok(await f.start())
  const opening=(await f.state()).control!.scoring!
  const first=opening.starts, reply=first==='A'?'B':'A'
  const openingScores=[5,5,5,3,3,2,2]
  const replyScores=[5,5,3,3,2,1,1]
  const hints:unknown[]=[]
  const channel=f.watchTv(payload=>hints.push(payload))
  try {
    await new Promise<void>((resolve,reject)=>channel.subscribe(status=>{
      if(status==='SUBSCRIBED') resolve()
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') reject(new Error(status))
    }))
    for(const [i,points] of openingScores.entries()){
      ok(await f.hit(points))
      ok(await f.hit(replyScores[i]))
    }
    await vi.waitFor(()=>expect(hints).toHaveLength(14),{timeout:3000})
    const score=(await f.state()).control!.scoring!
    expect(score).toMatchObject({active:first,scores:{[first]:25,[reply]:20},turns:{A:7,B:7},remaining:{1:3,2:2,3:1,5:0}})
    expect((await f.screen()).current).toMatchObject({scene:'teams',scores:score})
    expect(await f.hit(5)).toEqual({ok:false,error:'not_eligible'})
    ok(await f.hit(3))
    expect(await f.state()).toMatchObject({status:'review',control:{scoring:{scores:{[first]:28,[reply]:20}},draft:{winner:first}}})
    ok(await f.score('undo_step'))
    await vi.waitFor(()=>expect(hints).toHaveLength(16),{timeout:3000})
    expect((await f.screen()).current).toMatchObject({scene:'teams',scores:score})
    expect(f.total()).toBe(300)
    expect(hints).toEqual(Array.from({length:16},()=>({
      id:expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i),
    })))
  } finally { await channel.unsubscribe() }
},15000)
