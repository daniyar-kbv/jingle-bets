import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import type { GameStates, Seat, Writes } from '../../src/contracts'
import { fixture, ok, sql } from './duel-fixture'

type MineOutcome=Extract<Writes['score_team'],{action:'mine'}>['outcome']
type Mines=GameStates['minesweeper']
const other=(seat:Seat)=>seat==='A'?'B':'A'

function mines(balances?:number[]) {
  const f=fixture(balances,'minesweeper')
  const score=(action:string,fields:object={})=>f.host('score_team',{game_id:f.game,action,...fields})
  const start=async()=>{
    ok(await f.progress('start_team',{game_id:f.game}))
    const {control}=await f.state()
    return control!.scoring as Mines
  }
  const seedActive=()=>{
    const state:Mines={teams:{A:f.ids.slice(0,3),B:f.ids.slice(3)},starts:'A',active:'A',mode:'regular',
      scores:{A:0,B:0},turns:{A:0,B:0},cups_left:{A:16,B:16},mines_left:{A:4,B:4},
      scouts_left:{A:3,B:3},scouted:false}
    sql(`UPDATE jingle.games SET status='playing',started_at=statement_timestamp(),
      state='${JSON.stringify(state)}'::jsonb WHERE id='${f.game}';`)
    return state
  }
  const play=(outcome:MineOutcome)=>score('mine',{outcome})
  const reveal=async(...outcomes:MineOutcome[])=>{
    for(const outcome of outcomes) ok(await play(outcome))
  }
  const pairs=async(count:number,first:MineOutcome='safe',second:MineOutcome=first)=>{
    for(let i=0;i<count;i++) await reveal(first,second)
  }
  const current=async()=>(await f.state()).control!.scoring as Mines
  const settle=()=>f.host('confirm_result',{game_id:f.game,duel_id:null})
  const age=(game=f.game,seconds=12)=>sql(`WITH stamp AS (SELECT now()-make_interval(secs=>${seconds}) AS at), aged AS (
    UPDATE jingle.games SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${game}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${f.room}';`)
  const total=()=>Number(sql(`SELECT sum(balance) FROM jingle.players WHERE tournament_id='${f.room}';`))
  return {...f,score,start,seedActive,play,reveal,pairs,current,settle,age,total}
}

it('starts Minesweeper separately, chooses an optimal balanced draw, and never changes the assigned teams',async()=>{
  const balances=[260,210,175,150,135,110,70,65,45,35,30,15,0,50]
  const f=mines(balances)
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.ids[13]}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'minesweeper'})
  expect((await f.state()).control).toMatchObject({can_skip:true,scoring:null})
  const playing=await f.start()
  expect(playing).toMatchObject({mode:'regular',active:playing.starts,scores:{A:0,B:0},turns:{A:0,B:0},
    cups_left:{A:16,B:16},mines_left:{A:4,B:4},scouts_left:{A:3,B:3},scouted:false})
  expect(['A','B']).toContain(playing.starts)
  expect([playing.teams.A.length,playing.teams.B.length].sort()).toEqual([6,7])
  expect([...playing.teams.A,...playing.teams.B].sort()).toEqual(f.ids.slice(0,13).sort())
  const teamSum=(list:string[])=>list.reduce((sum,id)=>sum+balances[f.ids.findIndex(player=>player===id)],0)
  const eligible=balances.slice(0,13), total=eligible.reduce((sum,n)=>sum+n,0)
  let minimum=total
  for(let mask=0;mask<2**eligible.length;mask++){
    const selected=eligible.filter((_,i)=>mask&(1<<i))
    if(selected.length===6) minimum=Math.min(minimum,Math.abs(total-2*selected.reduce((sum,n)=>sum+n,0)))
  }
  expect(Math.abs(teamSum(playing.teams.A)-teamSum(playing.teams.B))).toBe(minimum)
  expect(await f.progress('start_team',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.progress('skip',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.state(1)).toMatchObject({game:'minesweeper',control:null,personal:{task:{kind:'wait'},balance:210}})
  ok(await f.play('explosion'))
  const next=await f.current()
  expect(next).toMatchObject({teams:playing.teams,starts:playing.starts,active:other(playing.starts)})
  expect(await f.screen()).toMatchObject({game:'minesweeper',current:{scene:'teams',scores:next,award:40}})
  expect(f.total()).toBe(total+50)
})

it('skips Minesweeper before its separate start and introduces Air Hockey without posting chips',async()=>{
  const f=mines()
  ok(await f.progress('skip',{game_id:f.game}))
  expect(await f.progress('start_team',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'air_hockey'})
  expect(f.total()).toBe(300)
})

it('scouts once before a reveal and undoes each operation while preserving the turn and physical-board counts',async()=>{
  const f=mines()
  const initial=f.seedActive()
  const a=initial.starts,b=other(a)
  ok(await f.score('scout'))
  const scouted={...initial,scouts_left:{...initial.scouts_left,[a]:2},scouted:true}
  expect(await f.current()).toEqual(scouted)
  expect(await f.score('scout')).toMatchObject({ok:false})
  ok(await f.play('defused'))
  expect(await f.current()).toMatchObject({scores:{[a]:2,[b]:0},turns:{[a]:1,[b]:0},active:b,
    cups_left:{[a]:16,[b]:15},mines_left:{[a]:4,[b]:3},scouted:false,scouts_left:{[a]:2,[b]:3}})
  ok(await f.score('undo_step'))
  expect(await f.current()).toEqual(scouted)
  ok(await f.score('undo_step'))
  expect(await f.current()).toEqual(initial)
  expect(await f.score('undo_step')).toEqual({ok:false,error:'wrong_phase'})
  expect((await f.state()).control!.can_undo_step).toBe(false)
})

it('applies all four signed scores and limits each team to three scouting requests',async()=>{
  const f=mines()
  const {starts:a}=await f.start(),b=other(a)
  for(const outcomes of [['explosion','defused'],['false_alarm','safe'],['safe','explosion']] as const){
    ok(await f.score('scout'))
    await f.reveal(...outcomes)
  }
  const saved=await f.current()
  expect(saved).toMatchObject({active:a,scouts_left:{[a]:0,[b]:3},
    scores:{[a]:-2,[b]:1},turns:{A:3,B:3},cups_left:{A:13,B:13}})
  expect(await f.score('scout')).toMatchObject({ok:false})
  expect(await f.score('mine',{outcome:'different'})).toEqual({ok:false,error:'invalid_input'})
  expect(await f.score('throw',{points:2})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.current()).toEqual(saved)
  expect(f.total()).toBe(300)
})

it('plays all 12 regular pairs, keeps a half-pair lead open, and still scouts in extra play',async()=>{
  const f=mines()
  const {starts:a}=await f.start(),b=other(a)
  await f.pairs(11)
  ok(await f.play('safe'))
  expect(await f.state()).toMatchObject({status:'playing',control:{draft:null,scoring:{
    mode:'regular',active:b,scores:{[a]:12,[b]:11},turns:{[a]:12,[b]:11}}}})
  ok(await f.play('safe'))
  const tied=await f.current()
  expect(tied).toMatchObject({mode:'extra',active:a,cups_left:{A:4,B:4},mines_left:{A:4,B:4},turns:{A:12,B:12}})
  expect(await f.play('safe')).toEqual({ok:false,error:'not_eligible'})
  expect(await f.play('false_alarm')).toEqual({ok:false,error:'not_eligible'})
  ok(await f.score('scout'))
  ok(await f.play('defused'))
  expect(await f.state()).toMatchObject({status:'playing',control:{review_ready:false,scoring:{mode:'extra',
    active:b,scores:{[a]:14,[b]:12},scouts_left:{[a]:2,[b]:3}}}})
  expect(await f.settle()).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.play('explosion'))
  expect(await f.state()).toMatchObject({status:'review',control:{review_ready:true,draft:{type:'team',winner:a,excluded:[]},
    scoring:{scores:{[a]:14,[b]:10},turns:{A:13,B:13},cups_left:{A:3,B:3}}}})
  expect(await f.play('safe')).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.score('scout')).toEqual({ok:false,error:'wrong_phase'})
  expect(f.total()).toBe(300)
  for(let i=0;i<3;i++) ok(await f.score('undo_step'))
  expect(await f.current()).toEqual(tied)
},15000)

it('enters Mini only after the tied sixteenth pair and preserves hidden cups before a tied reveal resets them',async()=>{
  const f=mines()
  const {starts:a}=await f.start(),b=other(a)
  await f.pairs(12)
  await f.pairs(3,'defused')
  ok(await f.play('defused'))
  expect(await f.state()).toMatchObject({status:'playing',control:{scoring:{mode:'extra',
    active:b,cups_left:{[a]:1,[b]:0},turns:{[a]:16,[b]:15}}}})
  ok(await f.play('defused'))
  const mini=await f.current()
  expect(mini).toMatchObject({mode:'mini',active:a,cups_left:{A:4,B:4},mines_left:{A:1,B:1},
    scouts_left:{A:3,B:3},scouted:false,scores:{A:0,B:0},turns:{A:0,B:0}})
  expect(await f.score('scout')).toMatchObject({ok:false})
  await f.pairs(1)
  expect(await f.current()).toMatchObject({cups_left:{A:3,B:3},mines_left:{A:1,B:1},
    scores:{A:1,B:1},turns:{A:1,B:1}})
  ok(await f.play('defused'))
  expect(await f.state()).toMatchObject({status:'playing',control:{draft:null,scoring:{active:b,
    cups_left:{[a]:3,[b]:2},mines_left:{[a]:1,[b]:0}}}})
  const half=await f.current()
  ok(await f.play('defused'))
  expect(await f.current()).toMatchObject({active:a,cups_left:{A:4,B:4},mines_left:{A:1,B:1},
    scores:{A:0,B:0},turns:{A:0,B:0}})
  ok(await f.score('undo_step'))
  expect(await f.current()).toEqual(half)
  ok(await f.play('explosion'))
  expect(await f.state()).toMatchObject({status:'review',control:{draft:{type:'team',winner:a},
    scoring:{cups_left:{A:2,B:2},mines_left:{A:0,B:0},scores:{[a]:3,[b]:-1},turns:{A:2,B:2}}}})
  expect(f.total()).toBe(300)
},15000)

it('rejects extra mines on the exhausted opposing board and picks the higher score when both totals are negative',async()=>{
  const f=mines()
  await f.start()
  const {starts:a}=await f.current(),b=other(a)
  await f.pairs(1,'explosion','defused')
  await f.pairs(3,'explosion')
  const saved=await f.state()
  expect(saved.control!.scoring).toMatchObject({scores:{[a]:-8,[b]:-4},mines_left:{A:0,B:0},cups_left:{A:12,B:12}})
  expect(await f.play('explosion')).toEqual({ok:false,error:'not_eligible'})
  expect(await f.play('defused')).toEqual({ok:false,error:'not_eligible'})
  expect((await f.state()).control).toEqual(saved.control)
  await f.pairs(8,'false_alarm')
  expect(await f.state()).toMatchObject({status:'review',control:{draft:{type:'team',winner:b},
    scoring:{scores:{[a]:-16,[b]:-12},cups_left:{A:4,B:4},turns:{A:12,B:12}}}})
},15000)

it('crosses zero with signed scores and permits only mine outcomes when Mini has no safe cups left',async()=>{
  const f=mines()
  const {starts:a}=f.seedActive(),b=other(a)
  await f.reveal('explosion','explosion','defused','defused')
  expect(await f.current()).toMatchObject({scores:{A:0,B:0},mines_left:{A:2,B:2}})
  await f.pairs(12)
  await f.pairs(2,'explosion')
  expect(await f.current()).toMatchObject({mode:'mini',scores:{A:0,B:0},turns:{A:0,B:0}})
  await f.pairs(3)
  expect(await f.current()).toMatchObject({cups_left:{A:1,B:1},mines_left:{A:1,B:1},scores:{A:3,B:3}})
  expect(await f.play('safe')).toEqual({ok:false,error:'not_eligible'})
  expect(await f.play('false_alarm')).toEqual({ok:false,error:'not_eligible'})
  await f.reveal('explosion','defused')
  expect(await f.state()).toMatchObject({status:'review',control:{draft:{type:'team',winner:b},
    scoring:{scores:{[a]:1,[b]:5},cups_left:{A:0,B:0},mines_left:{A:0,B:0},turns:{A:4,B:4}}}})
},15000)

it('guards Minesweeper commands, preserves withdrawn participant eligibility, and pays +40 only once',async()=>{
  const f=mines()
  const {starts:a,teams}=await f.start()
  const getVersion=async()=>(await f.state()).control!.control_version
  const payload={game_id:f.game,action:'mine',outcome:'safe',control_version:await getVersion()}
  expect(await f.send('score_team',payload,1)).toEqual({ok:false,error:'access_denied'})
  expect(await f.send('score_team',{...payload,game_id:f.next})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.send('score_team',{...payload,outcome:{type:'safe'}})).toEqual({ok:false,error:'invalid_input'})
  const ids=[randomUUID(),randomUUID()]
  const writes=await Promise.all(ids.map(id=>f.send('score_team',payload,0,id)))
  expect(writes.filter(reply=>reply.ok)).toHaveLength(1)
  expect(writes).toContainEqual({ok:false,error:'stale_state'})
  const accepted=ids[writes.findIndex(reply=>reply.ok)]
  expect(ok(await f.send('score_team',payload,0,accepted)).duplicate).toBe(true)
  expect(await f.send('score_team',{...payload,outcome:'explosion'},0,accepted)).toEqual({ok:false,error:'operation_conflict'})
  await f.reveal('safe')
  await f.pairs(10)
  await f.reveal('safe','explosion')
  const [departed,excluded,stayed]=teams[a]
  ok(await f.host('manage_player',{action:'withdraw',player_id:departed}))
  expect(await f.score('set_exclusions',{excluded:[randomUUID()]})).toEqual({ok:false,error:'not_eligible'})
  ok(await f.score('set_exclusions',{excluded:[excluded]}))
  expect(f.balancesNow()).toEqual(Array(6).fill(50))
  const confirm={game_id:f.game,duel_id:null,control_version:await getVersion()}
  const id=randomUUID()
  const replies=await Promise.all([f.send('confirm_result',confirm,0,id),f.send('confirm_result',confirm,0,id)])
  expect(replies.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect(f.balancesNow()).toEqual(f.ids.map(id=>id===departed||id===stayed?90:50))
  expect(await f.history(0,f.ids.findIndex(id=>id===departed))).toMatchObject([
    {reason:'team_award',delta:40,balance_after:90},{reason:'entry'},
  ])
  expect(await f.screen()).toMatchObject({game:'minesweeper',current:{scene:'result',winning_team:a,
    awards:expect.arrayContaining([expect.objectContaining({player:expect.objectContaining({id:departed}),delta:40})])}})
  f.age()
  expect((await f.screen()).current).toMatchObject({scene:'standings'})
  expect((await f.state()).control!.can_finish).toBe(true)
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'air_hockey'})
  expect(ok(await f.send('confirm_result',confirm,0,id)).duplicate).toBe(true)
},15000)

it.each([false,true])('corrects Minesweeper from an Air Hockey betting window (locked=%s) without exposing hidden wagers',async locked=>{
  const f=mines()
  const {starts:a,teams}=await f.start(),b=other(a)
  await f.pairs(11)
  await f.reveal('safe','explosion')
  ok(await f.settle())
  const result=(await f.state()).control!.undoable!.result_id
  f.age()
  ok(await f.progress('introduce',{game_id:f.next}))
  ok(await f.progress('show_schedule',{game_id:f.next}))
  const scheduled=(await f.state()).control!
  const duel=scheduled.next_duel_id!
  const bettor=[1,2,3,4,5].find(i=>!scheduled.assigned.includes(f.ids[i]))!
  const pick=f.ids.findIndex(id=>id===scheduled.assigned[0])
  const step=(action:string)=>f.host('duel_step',{game_id:f.next,duel_id:duel,action})
  ok(await step('advance'))
  ok(await f.ticket(duel,bettor,pick,10))
  ok(await f.ticket(duel,bettor,pick,20,1,1))
  if(locked) ok(await step('close_bets'))
  ok(await f.progress('undo_result',{result_id:result}))
  expect(await f.state()).toMatchObject({game:'minesweeper',status:'review',control:{draft:{winner:a},scoring:{teams}}})
  expect(f.balancesNow()).toEqual(Array(6).fill(50))
  const history=await f.history(0,bettor)
  expect(history.filter(row=>['stake','stake_edit','refund'].includes(row.reason)).map(row=>[row.reason,row.delta]))
    .toEqual(locked?[['refund',20],['stake',-20]]:[])
  ok(await f.score('undo_step'))
  await f.reveal('safe','explosion','defused')
  expect(await f.state()).toMatchObject({status:'review',control:{draft:{winner:b}}})
  ok(await f.settle())
  expect(f.balancesNow()).toEqual(f.ids.map(id=>teams[b].includes(id)?90:50))
  expect(await f.screen()).toMatchObject({game:'minesweeper',current:{scene:'result',winning_team:b},next:{scene:'standings'}})
  expect((await f.state()).control!.schedule).toEqual(scheduled.schedule)
  expect((await f.state(bettor)).personal).toMatchObject({task:{duel_id:duel,window_no:2,ticket:null}})
  expect(await f.ticket(duel,bettor,pick,10,1)).toEqual({ok:false,error:'bets_closed'})
  f.age()
  expect(await f.screen()).toMatchObject({game:'air_hockey',current:{scene:'betting',confirmed:0}})
  ok(await step('close_bets'))
  ok(await step('start'))
  const latest=sql(`SELECT last_result->>'result_id' FROM jingle.tournaments WHERE id='${f.room}';`)
  expect(await f.progress('undo_result',{result_id:latest})).toEqual({ok:false,error:'undo_closed'})
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}' AND p.balance<>
    (SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
},15000)

it('corrects Roulette from the Minesweeper introduction and uses corrected balances in the team draw',async()=>{
  const f=mines([0,35,40,45,60,70])
  const roulette=randomUUID()
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status,roster)
    SELECT '${roulette}','${f.room}',3,'card_roulette','intro',roster FROM jingle.games WHERE id='${f.game}';
    UPDATE jingle.games SET status='pending' WHERE id='${f.game}';
    UPDATE jingle.tournaments SET current_game_id='${roulette}' WHERE id='${f.room}';`)
  const casino=(action:string,fields:object={})=>f.host('casino_step',{game_id:roulette,action,...fields})
  ok(await f.progress('issue_chips',{game_id:roulette}))
  ok(await casino('play'))
  ok(await casino('collect'))
  const closing=f.balancesNow()
  for(const [i,player_id] of f.ids.entries()) ok(await casino('correct',{player_id,count_version:0,total:i===0?25:closing[i]}))
  ok(await casino('review'))
  ok(await f.host('confirm_result',{game_id:roulette,duel_id:null}))
  const result=(await f.state()).control!.undoable!.result_id
  f.age(roulette)
  ok(await f.progress('introduce',{game_id:f.game}))
  ok(await f.progress('undo_result',{result_id:result}))
  expect(f.balancesNow()[0]).toBe(10)
  ok(await casino('resume_collection'))
  ok(await casino('correct',{player_id:f.ids[0],count_version:1,total:55}))
  ok(await casino('review'))
  ok(await f.host('confirm_result',{game_id:roulette,duel_id:null}))
  expect(await f.screen()).toMatchObject({game:'card_roulette',current:{scene:'result'}})
  expect(await f.progress('start_team',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  f.age(roulette)
  const state=await f.start()
  const balances=f.balancesNow(), sum=balances.reduce((total,n)=>total+n,0)
  const a=state.teams.A.reduce((total,id)=>total+balances[f.ids.findIndex(player=>player===id)],0)
  expect(Math.abs(2*a-sum)).toBe(5)
  expect((await f.history(0)).filter(row=>row.reason==='casino_credit').map(row=>row.delta)).toEqual([10])
},15000)

it('undoes Minesweeper exclusions one at a time after reversing payment, then restores the final reveal',async()=>{
  const f=mines()
  const {starts:a,teams}=await f.start()
  const [first,second]=teams[a]
  await f.pairs(11)
  ok(await f.play('safe'))
  const half=await f.current()
  ok(await f.play('explosion'))
  const winning=await f.current()
  ok(await f.score('set_exclusions',{excluded:[first]}))
  ok(await f.score('set_exclusions',{excluded:[first,second]}))
  const stack=JSON.parse(sql(`SELECT undo_stack FROM jingle.games WHERE id='${f.game}';`))
  expect(stack.slice(-3)).toEqual([
    {state:expect.objectContaining(half),draft:null},
    {state:expect.objectContaining(winning),draft:{type:'team',winner:a,excluded:[]}},
    {state:expect.objectContaining(winning),draft:{type:'team',winner:a,excluded:[first]}},
  ])
  ok(await f.settle())
  expect(f.total()).toBe(340)
  const result=(await f.state()).control!.undoable!.result_id
  ok(await f.progress('undo_result',{result_id:result}))
  for(const excluded of [[first],[]]){
    ok(await f.score('undo_step'))
    expect(await f.state()).toMatchObject({status:'review',control:{review_ready:true,scoring:winning,
      draft:{type:'team',winner:a,excluded}}})
  }
  ok(await f.score('undo_step'))
  expect(await f.state()).toMatchObject({status:'playing',control:{scoring:half,review_ready:false,draft:null}})
  expect(await f.settle()).toEqual({ok:false,error:'wrong_phase'})
  expect(f.total()).toBe(300)
},15000)

it('delivers live Minesweeper scout, reveal and undo notifications to the read-only TV',async()=>{
  const f=mines()
  const initial=await f.start()
  const a=initial.starts,b=other(a)
  const hints:unknown[]=[]
  const channel=f.watchTv(payload=>hints.push(payload))
  try {
    await new Promise<void>((resolve,reject)=>channel.subscribe(status=>{
      if(status==='SUBSCRIBED') resolve()
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') reject(new Error(status))
    }))
    ok(await f.score('scout'))
    await vi.waitFor(()=>expect(hints).toHaveLength(1),{timeout:3000})
    expect(await f.screen()).toMatchObject({current:{scene:'teams',scores:{active:a,scouted:true,scouts_left:{[a]:2,[b]:3}}}})
    expect(await f.score('scout')).toEqual({ok:false,error:'not_eligible'})
    ok(await f.play('explosion'))
    await vi.waitFor(()=>expect(hints).toHaveLength(2),{timeout:3000})
    expect(await f.screen()).toMatchObject({current:{scene:'teams',scores:{active:b,scouted:false,scores:{[a]:-2,[b]:0}}}})
    ok(await f.score('undo_step'))
    ok(await f.score('undo_step'))
    await vi.waitFor(()=>expect(hints).toHaveLength(4),{timeout:3000})
    expect(await f.screen()).toMatchObject({current:{scene:'teams',scores:initial}})
    expect(hints).toEqual(Array.from({length:4},()=>({
      id:expect.stringMatching(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i),
    })))
  }finally{await channel.unsubscribe()}
},15000)
