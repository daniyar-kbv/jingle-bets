import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { fixture, ok, sql } from './duel-fixture'

function poker() {
  const f=fixture([200,180,110,0],'holdem')
  const issue=()=>f.progress('issue_chips',{game_id:f.game})
  const step=(action:string,fields:object={})=>f.host('casino_step',{game_id:f.game,action,...fields})
  const count=(who:number,total:number,count_version=0)=>f.send('submit_count',{game_id:f.game,total,count_version},who)
  const correct=(who:number,total:number,count_version:number)=>step('correct',{player_id:f.ids[who],total,count_version})
  const early=(total:number,count_version:number)=>step('collect_early',{player_id:f.ids[2],total,count_version})
  const settle=()=>f.host('confirm_result',{game_id:f.game,duel_id:null})
  const award=(action:string,fields:object={})=>f.host('award_step',{action,...fields})
  const ageAwards=(seconds:number)=>sql(`UPDATE jingle.tournaments SET finish_state=jsonb_set(finish_state,'{entered_at}',
    to_jsonb(statement_timestamp()-make_interval(secs=>${seconds}))) WHERE id='${f.room}';`)
  return {...f,issue,step,count,correct,early,settle,award,ageAwards}
}

async function collect(f:ReturnType<typeof poker>,second:number) {
  ok(await f.step('play'))
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.ids[2]}))
  expect(await f.early(53,0)).toEqual({ok:false,error:'invalid_input'})
  ok(await f.early(50,0))
  expect(await f.early(50,1)).toEqual({ok:false,error:'not_eligible'})
  ok(await f.step('collect'))
  expect(await f.count(2,50,1)).toEqual({ok:false,error:'not_eligible'})
  expect(await f.step('review')).toEqual({ok:false,error:'counts_incomplete'})
  expect(await f.count(1,193)).toEqual({ok:false,error:'invalid_input'})
  ok(await f.count(0,250))
  ok(await f.count(1,second))
  expect(await f.count(1,second-5)).toEqual({ok:false,error:'stale_state'})
  expect(await f.step('review')).toEqual({ok:false,error:'counts_incomplete'})
  ok(await f.count(3,0))
}

it('hides rolled-back Hold’em settlements from history before publication without leaving visible sequence gaps',async()=>{
  const f=poker()
  const old=randomUUID(), posting=randomUUID()
  sql(`UPDATE jingle.games SET status='review' WHERE id='${f.game}';
    INSERT INTO jingle.transactions(id,tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after)
      VALUES ('${posting}','${f.room}','${f.ids[1]}','${f.game}',gen_random_uuid(),'${old}','casino_close',70,250);
    INSERT INTO jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after,reverses_id)
      VALUES ('${f.room}','${f.ids[1]}','${f.game}',gen_random_uuid(),'${old}','reversal',-70,180,'${posting}');`)
  expect(await f.history(1)).toMatchObject([{seq:1,reason:'entry',delta:180,balance_after:180}])
  expect(await f.history(0,1)).toMatchObject([{seq:1,reason:'entry',delta:180,balance_after:180}])
})

it('keeps unpublished Hold’em totals out of the general organizer roster while preserving the private ceremony panel',async()=>{
  const f=poker()
  sql(`UPDATE jingle.games SET status='completed',result='{}'::jsonb WHERE id='${f.game}';`)
  const host=await f.state()
  expect(host.personal).toEqual({screen:'awards'})
  expect(host.control!.finish?.ordered[0]).toMatchObject({balance:200})
  expect(host.control!.roster.map(row=>row.visible_balance)).toEqual([null,null,null,null])
})

it('issues 500 chips once, keeps counts private, and settles 450 plus 50 early without awarding the count twice',async()=>{
  const f=poker()
  expect((await f.screen()).current).toEqual({scene:'intro',game:'holdem'})
  const issue={game_id:f.game,action:'issue_chips',control_version:(await f.state()).control!.control_version}
  const issueID=randomUUID()
  expect(await f.send('tournament_step',issue,1)).toEqual({ok:false,error:'access_denied'})
  const issues=await Promise.all([f.send('tournament_step',issue,0,issueID),f.send('tournament_step',issue,0,issueID)])
  expect(issues.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect(f.balancesNow()).toEqual([200,180,110,10])
  const issued=(await f.state()).control!
  expect(f.ids.map(id=>issued.count_sheet?.find(row=>row.player_id===id)?.opening)).toEqual([200,180,110,10])
  expect(f.ids).toContain(issued.first_actor)
  expect(await f.screen()).toMatchObject({current:{scene:'casino',game:'holdem',first_actor:{id:issued.first_actor}},next:null})
  expect(await f.issue()).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.progress('skip',{game_id:f.game})).toEqual({ok:false,error:'wrong_phase'})
  await collect(f,200)
  expect((await f.state()).control!.first_actor).toBe(issued.first_actor)
  expect((await f.state(1)).personal).toMatchObject({balance:180,task:{kind:'count',value:200,editable:true}})
  expect((await f.state(3)).personal).toMatchObject({balance:10,task:{kind:'count',value:0,editable:true}})
  expect((await f.state(1)).control).toBeNull()
  expect(await f.historyReply(1,0)).toEqual({ok:false,error:'access_denied'})
  expect(await f.history(1)).toMatchObject([{reason:'entry',delta:180}])
  expect(await f.screen()).toMatchObject({current:{scene:'casino',game:'holdem'},next:null})
  expect(JSON.stringify(await f.screen())).not.toMatch(/"balance"|"closing"|"count_sheet"/)
  expect(f.balancesNow()).toEqual([200,180,110,10])
  const sheet=(await f.state()).control!.count_sheet!
  expect(sheet.filter(row=>row.early)).toMatchObject([{player_id:f.ids[2],value:50}])
  expect(sheet.filter(row=>!row.early).reduce((sum,row)=>sum+row.value!,0)).toBe(450)
  expect(sheet.reduce((sum,row)=>sum+row.value!,0)).toBe(500)
  ok(await f.step('review'))
  expect((await f.state(1)).personal).toMatchObject({task:{editable:false}})
  expect(await f.count(1,195,1)).toEqual({ok:false,error:'wrong_phase'})
  const confirm={game_id:f.game,duel_id:null,control_version:(await f.state()).control!.control_version}
  const confirmID=randomUUID()
  const confirms=await Promise.all([f.send('confirm_result',confirm,0,confirmID),f.send('confirm_result',confirm,0,confirmID)])
  expect(confirms.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect(f.balancesNow()).toEqual([250,200,50,0])
  expect(ok(await f.send('tournament_step',issue,0,issueID)).duplicate).toBe(true)
  expect(sql(`SELECT count(*) FROM jingle.transactions WHERE game_id='${f.game}' AND reason='casino_credit';`)).toBe('1')
  expect(sql(`SELECT state->>'first_actor' FROM jingle.games WHERE id='${f.game}';`)).toBe(issued.first_actor)
})

it('keeps real Hold’em results private through the pedestal and a reopen, then publishes the corrected table and histories',async()=>{
  const f=poker()
  const checkEmbargo=async(step:string,places:number[]=[])=>{
    const screen=await f.screen()
    expect(screen.current).toMatchObject({scene:'awards',step,revealed:places.map(place=>expect.objectContaining({place}))})
    expect(screen.next).toBeNull()
    expect(JSON.stringify(screen)).not.toMatch(/"balance"|"delta"|"rank"|"closing"/)
    for(const who of [0,1,2,3]){
      expect((await f.state(who)).personal).toEqual({screen:'awards'})
      expect(await f.historyReply(who)).toEqual({ok:false,error:'wrong_phase'})
    }
    expect((await f.state()).control!.roster.every(row=>row.visible_balance===null)).toBe(true)
    expect((await f.state(1)).control).toBeNull()
  }
  ok(await f.issue())
  await collect(f,190)
  ok(await f.step('review'))
  expect((await f.state()).control!.count_sheet!.reduce((sum,row)=>sum+row.value!,0)).toBe(490)
  ok(await f.settle())
  expect(f.balancesNow()).toEqual([250,190,50,0])
  const old=(await f.state()).control!.undoable!.result_id
  await checkEmbargo('ready')
  ok(await f.progress('finish'))
  expect(await f.progress('undo_result',{result_id:old})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.progress('reopen'))
  await checkEmbargo('ready')
  ok(await f.progress('undo_result',{result_id:old}))
  expect(f.balancesNow()).toEqual([200,180,110,10])
  expect(await f.state(1)).toMatchObject({phase:'running',status:'review',personal:{screen:'playing',balance:180}})
  expect(await f.history(1)).toMatchObject([{seq:1,reason:'entry',delta:180,balance_after:180}])
  expect((await f.history(0)).map(row=>row.reason)).toEqual(['entry'])
  expect((await f.history(2)).map(row=>row.reason)).toEqual(['entry'])
  ok(await f.step('resume_collection'))
  ok(await f.correct(1,200,1))
  ok(await f.step('review'))
  ok(await f.settle())
  await checkEmbargo('ready')
  ok(await f.progress('finish'))
  ok(await f.award('reveal',{place:3}))
  await checkEmbargo('third',[3])
  expect(await f.progress('reopen')).toEqual({ok:false,error:'wrong_phase'})
  f.ageAwards(11)
  ok(await f.award('reveal',{place:2}))
  await checkEmbargo('second',[3,2])
  f.ageAwards(11)
  ok(await f.award('reveal',{place:1}))
  await checkEmbargo('first',[3,2,1])
  f.ageAwards(12)
  await checkEmbargo('podium',[3,2,1])
  expect(await f.award('publish')).toEqual({ok:false,error:'wrong_phase'})
  f.ageAwards(26)
  const publish={action:'publish',control_version:(await f.state()).control!.control_version}
  const id=randomUUID()
  ok(await f.send('award_step',publish,0,id))
  expect(ok(await f.send('award_step',publish,0,id)).duplicate).toBe(true)
  expect(await f.screen()).toMatchObject({game:'holdem',current:{scene:'standings',rows:[
    expect.objectContaining({id:f.ids[0],rank:1,balance:250}),
    expect.objectContaining({id:f.ids[1],rank:2,balance:200}),
    expect.objectContaining({id:f.ids[3],rank:3,balance:0}),
  ]},next:null})
  expect((await f.state(1)).personal).toMatchObject({screen:'finished',rank:2,balance:200})
  expect((await f.state(2)).personal).toMatchObject({screen:'withdrawn'})
  expect((await f.history(1))[0]).toMatchObject({reason:'casino_close',delta:20,balance_after:200})
  expect((await f.history(2))[0]).toMatchObject({reason:'casino_close',balance_after:50})
  expect(sql(`SELECT count(*) FROM jingle.transactions WHERE game_id='${f.game}' AND reason='casino_credit';`)).toBe('1')
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}' AND p.balance<>
    (SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
},15000)

it('corrects a real Memory result before the Hold’em issue and then closes the correction window',async()=>{
  const f=fixture([50,50,50,50])
  const [duel]=f.fixed([1,2])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,3,1,20))
  ok(await f.step(duel,'close_bets'))
  ok(await f.step(duel,'start'))
  ok(await f.step(duel,'memory_result',{places:f.places([1,1],[2,2])}))
  ok(await f.confirm(duel))
  const previous=(await f.state()).control!.undoable!.result_id
  f.age(duel)
  ok(await f.progress('introduce',{game_id:f.next}))
  ok(await f.progress('undo_result',{result_id:previous}))
  expect((await f.state()).game).toBe('memory')
  ok(await f.step(duel,'memory_result',{places:f.places([2,1],[1,2])}))
  ok(await f.confirm(duel))
  const corrected=(await f.state()).control!.undoable!.result_id
  expect(await f.screen()).toMatchObject({game:'memory',current:{scene:'result',winner:{id:f.ids[2]}}})
  expect(await f.progress('issue_chips',{game_id:f.next})).toEqual({ok:false,error:'wrong_phase'})
  f.age(duel)
  expect((await f.screen()).current).toEqual({scene:'intro',game:'holdem'})
  ok(await f.progress('issue_chips',{game_id:f.next}))
  const sheet=(await f.state()).control!.count_sheet!
  expect(f.ids.map(id=>sheet.find(row=>row.player_id===id)?.opening)).toEqual([50,50,130,30])
  expect(await f.progress('undo_result',{result_id:corrected})).toEqual({ok:false,error:'undo_closed'})
})
