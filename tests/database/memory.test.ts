import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, expect, it } from 'vitest'
import type { Ack, HistoryItem, MyView, Reply, TVView } from '../../src/contracts'

const endpoint='http://127.0.0.1:54821'
const env={...process.env,DOCKER_HOST:`unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`,DOCKER_CONTEXT:''}
const avatars=['penguin','fox','lion','cat','deer','owl','raccoon','hare','bear','panda','wolf','squirrel','walrus']
let users:SupabaseClient[],actors:string[],tv:SupabaseClient

function sql(input:string) {
  return execFileSync('docker',['exec','-i','supabase_db_jingle-bets-stage1','psql','-XAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
    {env,input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
}

async function rpc<T>(user:SupabaseClient,name:string,args:object):Promise<Reply<T>> {
  const {data,error}=await user.rpc(name,args)
  if(error) throw new Error(error.message)
  return data
}

function ok<T>(reply:Reply<T>) {
  if(!reply.ok) throw new Error(reply.error)
  return reply.data
}

beforeAll(async()=>{
  const local=JSON.parse(execFileSync('./node_modules/.bin/supabase',['status','-o','json'],{env,encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  if(local.API_URL!==endpoint) throw new Error('Expected the isolated Jingle Bets stack')
  const session=()=>createClient(endpoint,local.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  tv=session()
  users=Array.from({length:6},session)
  actors=await Promise.all(users.map(async user=>{
    const {data,error}=await user.auth.signInAnonymously()
    if(error) throw error
    return data.user!.id
  }))
})

function fixture(balances:number[]=Array(6).fill(50),gameCode:'memory'|'air_hockey'|'holdem'='memory') {
  const room=randomUUID(), token=randomUUID(), game=randomUUID(), prior=randomUUID(), next=randomUUID()
  const ids=balances.map(()=>randomUUID())
  const identities=balances.map((_,i)=>actors[i]??randomUUID())
  const introOrdinal={memory:8,air_hockey:5,holdem:9}[gameCode]
  sql(`INSERT INTO jingle.tournaments(id,kind,phase,tv_invite_hash) VALUES
    ('${room}','test','running','${createHash('sha256').update(token).digest('hex')}');
    INSERT INTO jingle.games(id,tournament_id,ordinal,code,status) VALUES
      ('${prior}','${room}',1,'rum_pong','completed'),('${game}','${room}',${introOrdinal},'${gameCode}','intro')
      ${gameCode==='holdem'?'':`,('${next}','${room}',9,'holdem','pending')`};
    ${identities.length>6?`INSERT INTO auth.users(id,is_anonymous) VALUES ${identities.slice(6).map(id=>`('${id}',true)`).join(',')};`:''}
    INSERT INTO jingle.players(id,tournament_id,auth_user_id,nickname,avatar_key,role,status,balance) VALUES
      ${ids.map((id,i)=>`('${id}','${room}','${identities[i]}','Игрок ${i+1}','${avatars[i]}','${i?'player':'organizer'}','active',${balances[i]})`).join(',')};
    INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
      SELECT '${room}',id,gen_random_uuid(),'entry',balance,balance FROM jingle.players WHERE tournament_id='${room}' AND balance>0;
    UPDATE jingle.games SET roster=ARRAY[${ids.map(id=>`'${id}'::uuid`).join(',')}] WHERE id='${game}';
    UPDATE jingle.tournaments SET current_game_id='${game}' WHERE id='${room}';`)
  const state=async(who=0)=>ok(await rpc<MyView>(users[who],'get_state',{p_tournament_id:room}))
  const screen=async()=>ok(await rpc<TVView>(tv,'get_tv',{p_tournament_id:room,p_tv_invite:token}))
  const history=async(who:number,player=who)=>ok(await rpc<HistoryItem[]>(users[who],'get_history',
    {p_tournament_id:room,p_player_id:ids[player]}))
  const send=(name:string,fields:object,who=0,operation_id:string=randomUUID())=>
    rpc<Ack>(users[who],name,{p_request:{tournament_id:room,operation_id,...fields}})
  const host=async(name:string,fields:object)=>send(name,{control_version:(await state()).control!.control_version,...fields})
  const progress=(action:string,fields:object={})=>host('tournament_step',{action,...fields})
  const step=(duel_id:string,action:string,fields:object={})=>host('duel_step',{game_id:game,duel_id,action,...fields})
  const ticket=(duel_id:string,who:number,player:number,stake:number,window_no=1,bet_version=0)=>
    send('write_bet',{duel_id,window_no,bet_version,action:'set',pick_id:ids[player],stake},who)
  const confirm=(duel_id:string)=>host('confirm_result',{game_id:game,duel_id})
  const fixed=(...groups:number[][])=>{
    const duels=groups.map(()=>randomUUID())
    sql(`INSERT INTO jingle.duels(id,tournament_id,game_id,code,queue_position,assigned_ids,available_ids) VALUES
      ${groups.map((group,i)=>{const list=`ARRAY[${group.map(index=>`'${ids[index]}'::uuid`).join(',')}]`
        return `('${duels[i]}','${room}','${game}','memory',${i+1},${list},${list})`}).join(',')};
      UPDATE jingle.games SET state='{"schedule_shown":true,"revealed_bet_ids":[]}' WHERE id='${game}';`)
    return duels
  }
  const age=(duel:string,seconds=12)=>sql(`WITH stamp AS (SELECT now()-make_interval(secs=>${seconds}) AS at), aged AS (
    UPDATE jingle.duels SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${duel}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${room}';`)
  const balancesNow=()=>ids.map(id=>Number(sql(`SELECT balance FROM jingle.players WHERE id='${id}'`)))
  const places=(...entries:[number,number][])=>entries.map(([player,place])=>({player_id:ids[player],place}))
  return {room,game,next,ids,state,screen,history,send,host,progress,step,ticket,confirm,fixed,age,balancesNow,places}
}

it('publishes one fixed schedule of adjacent positions, keeps it skippable, and never activates Hockey or Poker',async()=>{
  const f=fixture(Array.from({length:13},(_,i)=>110-i*5))
  ok(await f.progress('show_schedule',{game_id:f.game}))
  const control=(await f.state()).control!
  expect(control.schedule.map(group=>group.length).sort()).toEqual([2,2,2,2,2,3])
  expect(control.schedule.slice().reverse().flat()).toEqual(f.ids)
  expect((await f.screen()).current.scene).toBe('schedule')
  expect(await f.progress('show_schedule',{game_id:f.game})).toMatchObject({ok:false})
  expect(control.can_skip).toBe(true)
  ok(await f.progress('skip',{game_id:f.game}))
  expect((await f.state()).control!.next_duel_id).toBeNull()
  expect(await f.step(control.next_duel_id!,'advance')).toMatchObject({ok:false})
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'holdem'})
  expect(await f.progress('issue_chips',{game_id:f.next})).toMatchObject({ok:false})
  const hockey=fixture(undefined,'air_hockey')
  expect(await hockey.progress('show_schedule',{game_id:hockey.game})).toMatchObject({ok:false})
})

it.each([
  ['4–3–3 trio',[1,2,3],[1,2,2],[80,20,20],60],
  ['Mini after 4–4–2 or 5–5–0',[1,2,3],[1,2,3],[80,40,0],60],
  ['Mini after 5–5 pair',[1,2],[1,2],[80,0],40],
] as const)('settles final places for %s and pays the unchanged effective window multiplier',async (_label,group,ranks,awards,gross)=>{
  const f=fixture()
  const [duel]=f.fixed([...group])
  ok(await f.step(duel,'advance'))
  expect((await f.state()).personal).toMatchObject({task:{kind:'bet',stakes:[10,20,30,40]}})
  expect(await f.ticket(duel,1,2,20)).toEqual({ok:false,error:'not_eligible'})
  ok(await f.ticket(duel,0,1,20))
  ok(await f.ticket(duel,4,2,10))
  expect((await f.state(5)).personal).toMatchObject({task:{ticket:null}})
  expect(await f.history(0,4)).toMatchObject([{reason:'entry'}])
  expect(JSON.stringify(await f.screen())).not.toContain('"stake"')
  expect((await f.screen()).current).toMatchObject({scene:'betting',award:80,multiplier:group.length})
  ok(await f.step(duel,'close_bets'))
  expect((await f.screen()).current).toMatchObject({scene:'locked',bets:expect.arrayContaining([{bettor:expect.anything(),stake:20,pick_id:f.ids[1]}])})
  expect((await f.history(0,4))[0]).toMatchObject({reason:'stake',delta:-10})
  ok(await f.step(duel,'start'))
  const first=(await f.state()).control!.active_play as {starts:string}
  expect(group.map(i=>f.ids[i])).toContain(first.starts)
  expect((await f.screen()).current).toMatchObject({scene:'duel',starts:first.starts,bets:expect.arrayContaining([expect.objectContaining({stake:20})])})
  expect(await f.send('submit_timer',{duel_id:duel,attempt_no:0,elapsed_cs:1500},1)).toEqual({ok:false,error:'attempt_expired'})
  expect(await f.step(duel,'restart_timer',{player_id:f.ids[1]})).toMatchObject({ok:false})
  expect(await f.step(duel,'start')).toEqual({ok:false,error:'wrong_phase'})
  const final=group.map((id,i)=>[id,ranks[i]] as [number,number])
  ok(await f.step(duel,'memory_result',{places:f.places(...final)}))
  expect((await f.state()).control).toMatchObject({active_play:first,review_ready:true})
  expect(f.balancesNow()).toEqual([30,50,50,50,40,50])
  const operation=randomUUID()
  const payload={duel_id:duel,game_id:f.game,control_version:(await f.state()).control!.control_version}
  const results=await Promise.all([f.send('confirm_result',payload,0,operation),f.send('confirm_result',payload,0,operation)])
  expect(results.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect((await f.screen()).current).toMatchObject({scene:'result',outcome:'played',winner:{id:f.ids[1]},bets:expect.arrayContaining([expect.objectContaining({net:gross-20})])})
  const total=f.balancesNow()
  expect(total[0]).toBe(30+gross)
  expect(group.map(i=>total[i]-50)).toEqual(awards)
  expect((await f.history(0)).filter(item=>item.reason==='return').map(item=>item.delta)).toEqual([gross])
})

it('rejects invalid, partial and foreign places and supports successive draft undo before confirmation',async()=>{
  const f=fixture()
  const [duel]=f.fixed([1,2,3])
  ok(await f.step(duel,'advance'))
  ok(await f.step(duel,'close_bets'))
  ok(await f.step(duel,'start'))
  for(const entries of [[[1,1],[2,1],[3,3]],[[1,1],[2,3],[3,3]],[[1,1],[2,2]],[[1,1],[2,2],[4,3]],
    [[1,1],[1,2],[3,3]],[[1,1],[2,2.5],[3,3]],[[1,1],[2,2],[3,4]]] as [number,number][][]) {
    expect(await f.step(duel,'memory_result',{places:f.places(...entries)})).toMatchObject({ok:false})
  }
  expect((await f.state()).control).toMatchObject({duel_status:'playing',draft:null,can_undo_step:false})
  const first=f.places([1,1],[2,2],[3,2]), second=f.places([2,1],[1,2],[3,3])
  ok(await f.step(duel,'memory_result',{places:first}))
  ok(await f.step(duel,'memory_result',{places:second}))
  ok(await f.step(duel,'undo_step'))
  expect((await f.state()).control!.draft).toEqual({type:'played',places:first})
  ok(await f.step(duel,'undo_step'))
  expect((await f.state()).control).toMatchObject({duel_status:'playing',draft:null,can_undo_step:false})
  expect(await f.confirm(duel)).toMatchObject({ok:false})
  expect(f.balancesNow()).toEqual(Array(6).fill(50))
})

it('refunds postponed and absent picks, preserves privacy, and starts a reduced trio with only the remaining pair',async()=>{
  const f=fixture()
  const [duel,next]=f.fixed([1,2,3],[4,5])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,4,1,40))
  expect(await f.history(0,4)).toMatchObject([{reason:'entry'}])
  ok(await f.step(duel,'postpone'))
  expect(f.balancesNow()[4]).toBe(50)
  expect(await f.history(0,4)).toMatchObject([{reason:'entry'}])
  expect((await f.state()).control!.next_duel_id).toBe(next)
  ok(await f.step(next,'availability',{available_ids:[],confirm_no_play:true}))
  f.age(next)
  ok(await f.step(duel,'advance'))
  expect(await f.ticket(duel,0,1,10,1)).toEqual({ok:false,error:'bets_closed'})
  ok(await f.ticket(duel,0,1,20,2))
  ok(await f.ticket(duel,4,2,20,2))
  ok(await f.ticket(duel,5,3,20,2))
  ok(await f.step(duel,'availability',{available_ids:[f.ids[1],f.ids[2]],confirm_no_play:false}))
  expect((await f.state()).personal).toMatchObject({task:{ticket:{multiplier:2}}})
  ok(await f.step(duel,'close_bets'))
  expect(await f.history(0,4)).toMatchObject([{seq:2,reason:'stake',delta:-20},{seq:1,reason:'entry'}])
  ok(await f.step(duel,'start'))
  const active=(await f.state()).control!.active_play as {starts:string}
  expect([f.ids[1],f.ids[2]]).toContain(active.starts)
  expect(await f.step(duel,'memory_result',{places:f.places([1,1],[2,2],[3,3])})).toMatchObject({ok:false})
  ok(await f.step(duel,'memory_result',{places:f.places([1,1],[2,2])}))
  ok(await f.confirm(duel))
  expect(f.balancesNow()).toEqual([70,130,50,50,30,50])
  expect(await f.history(0,5)).toMatchObject([{reason:'entry'}])
  expect((await f.screen()).current).toMatchObject({scene:'result',bets:expect.arrayContaining([{bettor:expect.anything(),pick_id:f.ids[1],stake:20,net:20}])})
})

it('keeps the starter, trio and tickets frozen if a contestant withdraws after Memory starts',async()=>{
  const f=fixture()
  const [duel]=f.fixed([1,2,3])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,0,1,20))
  ok(await f.step(duel,'close_bets'))
  ok(await f.step(duel,'start'))
  const starter=(await f.state()).control!.active_play
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.ids[1]}))
  expect(await f.step(duel,'availability',{available_ids:[f.ids[2],f.ids[3]],confirm_no_play:false})).toEqual({ok:false,error:'wrong_phase'})
  expect((await f.state()).control).toMatchObject({active_play:starter,available:[f.ids[1],f.ids[2],f.ids[3]]})
  expect((await f.screen()).current).toMatchObject({scene:'duel',bets:[expect.objectContaining({stake:20,pick_id:f.ids[1]})]})
  ok(await f.step(duel,'memory_result',{places:f.places([1,1],[2,2],[3,3])}))
  ok(await f.confirm(duel))
  expect(f.balancesNow()).toEqual([90,130,90,50,50,50])
  expect((await f.state(1)).personal.screen).toBe('withdrawn')
})

it.each([false,true])('pays the Memory forfeit and preserves the effective multiplier (previous reduction=%s)',async reduced=>{
  const f=fixture()
  const [duel]=f.fixed([1,2,3])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,0,1,20))
  ok(await f.ticket(duel,4,3,30))
  if(reduced) ok(await f.step(duel,'availability',{available_ids:[f.ids[1],f.ids[2]],confirm_no_play:false}))
  ok(await f.step(duel,'availability',{available_ids:[f.ids[1]],confirm_no_play:true}))
  expect(f.balancesNow()).toEqual([reduced?70:90,130,50,50,reduced?50:20,50])
  const result=(await f.state()).control!.undoable!.result_id
  ok(await f.progress('undo_result',{result_id:result}))
  ok(await f.step(duel,'availability',{available_ids:[f.ids[1]],confirm_no_play:true}))
  expect(f.balancesNow()).toEqual([reduced?70:90,130,50,50,reduced?50:20,50])
})

it('refunds a fully absent Memory group without exposing undelivered stakes during or after correction',async()=>{
  const f=fixture()
  const [duel]=f.fixed([1,2,3])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,4,2,30))
  ok(await f.step(duel,'availability',{available_ids:[],confirm_no_play:true}))
  expect(f.balancesNow()).toEqual(Array(6).fill(50))
  expect((await f.screen()).current).toMatchObject({scene:'result',outcome:'absent',bets:[]})
  const result=(await f.state()).control!.undoable!.result_id
  ok(await f.progress('undo_result',{result_id:result}))
  expect(f.balancesNow()[4]).toBe(20)
  expect((await f.screen()).current).toMatchObject({scene:'locked',bets:[]})
  expect(await f.history(0,4)).toMatchObject([{seq:1,reason:'entry'}])
  ok(await f.step(duel,'availability',{available_ids:[],confirm_no_play:true}))
  expect(f.balancesNow()).toEqual(Array(6).fill(50))
  expect(await f.history(0,4)).toMatchObject([{seq:1,reason:'entry'}])
})

it.each([false,true])('corrects Memory from the next window (locked=%s) and from the Holdem intro',async locked=>{
  const f=fixture()
  const [duel,next]=f.fixed([1,2,3],[4,5])
  ok(await f.step(duel,'advance'))
  ok(await f.ticket(duel,0,1,20))
  ok(await f.step(duel,'close_bets'))
  ok(await f.step(duel,'start'))
  const starter=(await f.state()).control!.active_play
  ok(await f.step(duel,'memory_result',{places:f.places([1,1],[2,2],[3,2])}))
  ok(await f.confirm(duel))
  const original=(await f.state()).control!.undoable!.result_id
  expect(await f.progress('finish')).toMatchObject({ok:false})
  f.age(duel)
  ok(await f.step(next,'advance'))
  ok(await f.ticket(next,0,4,40))
  if(locked) ok(await f.step(next,'close_bets'))
  ok(await f.progress('undo_result',{result_id:original}))
  expect((await f.state()).control).toMatchObject({active_play:starter,duel_status:'review'})
  expect(f.balancesNow()[0]).toBe(30)
  ok(await f.step(duel,'memory_result',{places:f.places([2,1],[1,2],[3,3])}))
  ok(await f.confirm(duel))
  expect((await f.state()).personal).toMatchObject({balance:30,task:{duel_id:next,window_no:2,ticket:null}})
  expect(await f.ticket(next,0,4,20,1)).toEqual({ok:false,error:'bets_closed'})
  f.age(duel)
  ok(await f.step(next,'close_bets'))
  ok(await f.step(next,'start'))
  ok(await f.step(next,'memory_result',{places:f.places([4,1],[5,2])}))
  ok(await f.confirm(next))
  const latest=(await f.state()).control!.undoable!.result_id
  f.age(next)
  expect((await f.state()).control!.can_finish).toBe(true)
  ok(await f.progress('introduce',{game_id:f.next}))
  ok(await f.progress('undo_result',{result_id:latest}))
  ok(await f.step(next,'memory_result',{places:f.places([5,1],[4,2])}))
  ok(await f.confirm(next))
  expect((await f.state()).game).toBe('holdem')
  expect(await f.screen()).toMatchObject({game:'memory',current:{scene:'result',outcome:'played',winner:{id:f.ids[5]}}})
  f.age(next)
  expect((await f.screen()).current).toEqual({scene:'intro',game:'holdem'})
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}'
    AND p.balance<>(SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
})

it.each([
  ['blackjack','open'],['blackjack','locked'],['blackjack','schedule'],['internal_timer','open'],['internal_timer','locked'],
] as const)('restores the first Memory stage after correcting %s (%s)',async (code,originalStage)=>{
  const f=fixture([90,50,50,50,50,50])
  const prior=randomUUID(),previousDuel=randomUUID(),result=randomUUID()
  const [duel]=f.fixed([1,2],[0,3],[4,5])
  const timer=code==='internal_timer'
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status,started_at,completed_at)
    VALUES ('${prior}','${f.room}',${timer?2:6},'${code}','completed',now()-interval '20 seconds',now()-interval '12 seconds');
    ${timer?`INSERT INTO jingle.duels (id,tournament_id,game_id,code,queue_position,assigned_ids,available_ids,status,draft)
      VALUES ('${previousDuel}','${f.room}','${prior}','internal_timer',1,ARRAY['${f.ids[0]}'::uuid,'${f.ids[3]}'::uuid],
        ARRAY['${f.ids[0]}'::uuid,'${f.ids[3]}'::uuid],'settled',
        jsonb_build_object('type','played','places',jsonb_build_array(jsonb_build_object('player_id','${f.ids[0]}','place',1),
        jsonb_build_object('player_id','${f.ids[3]}','place',2))));`:''}
    UPDATE jingle.transactions SET delta=50,balance_after=50 WHERE tournament_id='${f.room}' AND player_id='${f.ids[0]}';
    INSERT INTO jingle.transactions (tournament_id,player_id,game_id,duel_id,operation_id,result_id,reason,delta,balance_after)
      VALUES ('${f.room}','${f.ids[0]}','${prior}',${timer?`'${previousDuel}'`:'null'},'${randomUUID()}','${result}',
        '${timer?'duel_award':'casino_close'}',40,90);
    ${timer?`UPDATE jingle.duels SET result=jsonb_build_object('id','${result}','outcome',draft,
        'confirmed_at',now()-interval '12 seconds','before','[]'::jsonb,'after',jingle.rum_standings('${f.room}'),
        'awards',jsonb_build_object('${f.ids[0]}',40)) WHERE id='${previousDuel}';`
      :`UPDATE jingle.games SET state=jsonb_build_object('stage','review','opening',jsonb_build_object('${f.ids[0]}',50),
        'stacks',null,'shortage',true),draft=jsonb_build_object('type','casino','closing',jsonb_build_object('${f.ids[0]}',90))
        WHERE id='${prior}';
        UPDATE jingle.games SET result=jsonb_build_object('id','${result}','outcome',draft,
          'confirmed_at',now()-interval '12 seconds','before','[]'::jsonb,'after',jingle.rum_standings('${f.room}'),'awards','{}'::jsonb)
          WHERE id='${prior}';`}
    UPDATE jingle.tournaments SET last_result=jsonb_build_object('game_id','${prior}','duel_id',${timer?`'${previousDuel}'`:'null'},
      'result_id','${result}'),undo_open=true WHERE id='${f.room}';
    ${originalStage==='schedule'?'':`SELECT jingle.open_window(d,d.available_ids) FROM jingle.duels d WHERE id='${duel}';`}`)
  if(originalStage!=='schedule') ok(await f.ticket(duel,0,1,40))
  if(originalStage==='locked') {
    sql(`SELECT jingle.reveal_window(d) FROM jingle.duels d WHERE id='${duel}';
      UPDATE jingle.duels SET status='locked' WHERE id='${duel}';`)
  }
  ok(await f.progress('undo_result',{result_id:result}))
  expect(f.balancesNow()[0]).toBe(50)
  expect((await f.state()).game).toBe(code)
  ok(await f.host('confirm_result',{game_id:prior,duel_id:timer?previousDuel:null}))
  if(originalStage==='schedule') expect((await f.state()).personal).toMatchObject({balance:90,task:{kind:'wait'}})
  else expect((await f.state()).personal).toMatchObject({balance:90,task:{kind:'bet',duel_id:duel,window_no:2,ticket:null}})
  expect((await f.state()).game).toBe('memory')
  expect(await f.screen()).toMatchObject({game:code,current:{scene:'result'}})
  if(timer) f.age(previousDuel)
  else sql(`WITH stamp AS (SELECT now()-interval '12 seconds' AS at), aged AS (
    UPDATE jingle.games SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${prior}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${f.room}';`)
  if(originalStage==='schedule') expect((await f.screen()).current).toMatchObject({scene:'schedule'})
  else expect((await f.screen()).current).toMatchObject({scene:'betting',confirmed:0})
  expect(await f.ticket(duel,0,1,20,1)).toEqual({ok:false,error:'bets_closed'})
  const otherHistory=await f.history(0,0)
  expect(otherHistory.filter(row=>row.reason==='refund').map(row=>row.delta)).toEqual(originalStage==='schedule'?[]:[40])
})
