import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, expect, it } from 'vitest'
import type { Ack, Game, HistoryItem, MyView, Reply, TVView } from '../../src/contracts'

const endpoint='http://127.0.0.1:54821'
const env={...process.env,DOCKER_HOST:`unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`,DOCKER_CONTEXT:''}
const avatars=['penguin','fox','lion','cat','deer','owl','raccoon']
let users:SupabaseClient[], actors:string[], tv:SupabaseClient

function sql(input:string) {
  return execFileSync('docker',['exec','-i','supabase_db_jingle-bets-stage1','psql','-XAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
    {env,input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
}

async function rpc<T>(client:SupabaseClient,name:string,args:object):Promise<Reply<T>> {
  const {data,error}=await client.rpc(name,args)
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
  users=Array.from({length:8},session)
  actors=await Promise.all(users.map(async client=>{
    const {data,error}=await client.auth.signInAnonymously()
    if(error) throw error
    return data.user!.id
  }))
})

function fixture(balances:number[],code:Game='card_roulette',status='completed') {
  const room=randomUUID(), game=randomUUID(), oldGame=randomUUID(), result=randomUUID(), older=randomUUID()
  const tvToken=randomUUID(), hostToken=randomUUID()
  const ids=balances.map(()=>randomUUID())
  const ordinal={card_roulette:3,internal_timer:2,holdem:9}[code as 'card_roulette'|'internal_timer'|'holdem']
  const hash=(value:string)=>createHash('sha256').update(value).digest('hex')
  sql(`INSERT INTO jingle.tournaments(id,kind,phase,tv_invite_hash,host_invite_hash) VALUES
      ('${room}','test','running','${hash(tvToken)}','${hash(hostToken)}');
    INSERT INTO jingle.games(id,tournament_id,ordinal,code,status) VALUES
      ('${oldGame}','${room}',1,'rum_pong','skipped'),('${game}','${room}',${ordinal},'${code}','${status}');
    INSERT INTO jingle.players(id,tournament_id,auth_user_id,nickname,avatar_key,role,status,balance) VALUES
      ${ids.map((id,i)=>`('${id}','${room}','${actors[i]}','Участник ${i+1}','${avatars[i]}',
        '${i?'player':'organizer'}','active',${balances[i]})`).join(',')};
    INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
      SELECT '${room}',id,gen_random_uuid(),'entry',50,50 FROM jingle.players WHERE tournament_id='${room}';
    INSERT INTO jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after)
      SELECT '${room}',id,'${game}',gen_random_uuid(),'${result}','casino_close',balance-50,balance
      FROM jingle.players WHERE tournament_id='${room}' AND balance<>50;
    UPDATE jingle.games SET roster=ARRAY[${ids.map(id=>`'${id}'::uuid`).join(',')}],started_at=now()-interval '30 seconds',
      completed_at=case when status='completed' then now()-interval '15 seconds' end WHERE id='${game}';
    UPDATE jingle.games SET result=jsonb_build_object('id','${result}','outcome',jsonb_build_object('type','casino','closing','{}'::jsonb),
      'confirmed_at',completed_at,'before',coalesce((SELECT jsonb_agg(jsonb_build_object('player_id',id,'balance',50,'rank',1))
        FROM jingle.players WHERE tournament_id='${room}'),'[]'::jsonb),'after',jingle.rum_standings('${room}'),'awards','{}'::jsonb)
      WHERE id='${game}' AND status='completed' AND code<>'internal_timer';
    UPDATE jingle.games SET result=jsonb_build_object('id','${older}','outcome',jsonb_build_object('type','team','winner','draw','excluded','[]'::jsonb),
      'confirmed_at',now()-interval '60 seconds','before','[]'::jsonb,'after','[]'::jsonb,'awards','{}'::jsonb)
      WHERE id='${oldGame}' AND '${status}'<>'completed';
    UPDATE jingle.tournaments SET current_game_id='${game}',stage_at=now()-interval '15 seconds',undo_open=true,
      last_result=jsonb_build_object('game_id',case when '${status}'='completed' then '${game}' else '${oldGame}' end,'duel_id',null,
        'result_id',case when '${status}'='completed' then '${result}' else '${older}' end) WHERE id='${room}';`)
  const state=async(who=0)=>ok(await rpc<MyView>(users[who],'get_state',{p_tournament_id:room}))
  const screen=async()=>ok(await rpc<TVView>(tv,'get_tv',{p_tournament_id:room,p_tv_invite:tvToken}))
  const send=(name:string,fields:object,who=0,operation_id:string=randomUUID())=>
    rpc<Ack>(users[who],name,{p_request:{tournament_id:room,operation_id,...fields}})
  const host=async(name:string,fields:object,who=0)=>send(name,{control_version:(await state(who)).control!.control_version,...fields},who)
  const step=(action:string)=>host('tournament_step',{action})
  const award=(action:string,fields={})=>host('award_step',{action,...fields})
  const history=(who:number,index=who)=>rpc<HistoryItem[]>(users[who],'get_history',{p_tournament_id:room,p_player_id:ids[index]})
  const ledger=()=>sql(`select string_agg(id||':'||delta||':'||balance_after,',' order by seq) from jingle.transactions where tournament_id='${room}'`)
  const age=(seconds=60)=>sql(`update jingle.tournaments set finish_state=jsonb_set(finish_state,'{entered_at}',
    to_jsonb(statement_timestamp()-make_interval(secs=>${seconds}))) where id='${room}'`)
  const finish=async()=> (await state()).control!.finish!
  const topic='jingle:tv:'+hash(`jingle-tv:${hash(tvToken)}`)
  const seedTie=()=>sql(`update jingle.tournaments set phase='awards',finish_state=jsonb_build_object('step','ties',
    'entered_at',statement_timestamp(),'ordered',jingle.rum_standings('${room}'),'tie',null,'fixed_places','{}'::jsonb)
    where id='${room}';`)
  return {room,game,oldGame,ids,state,screen,send,host,step,award,history,ledger,age,finish,hostToken,topic,seedTie}
}

function expectAwards(view:TVView,step:string,places:number[]) {
  expect(view.current).toMatchObject({scene:'awards',step,revealed:places.map(place=>expect.objectContaining({place}))})
  expect(view.next).toBeNull()
  expect(JSON.stringify(view)).not.toMatch(/balance|delta|rank_gain|ordered|measurements|fixed_places/)
}

it('starts and reopens an early finish from a completed game without touching the cursor, history, or skipped games',async()=>{
  const f=fixture([100,80,60])
  const ledger=f.ledger()
  expect((await f.state()).control!.can_finish).toBe(true)
  expect(await f.send('tournament_step',{action:'finish',control_version:0},1)).toEqual({ok:false,error:'access_denied'})
  ok(await f.step('finish'))
  expect((await f.state(1)).personal).toEqual({screen:'awards'})
  expect(await f.history(1)).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.history(0,1)).toEqual({ok:false,error:'wrong_phase'})
  expectAwards(await f.screen(),'ready',[])
  ok(await f.step('reopen'))
  expect(await f.state()).toMatchObject({phase:'running',game_id:f.game,status:'completed',control:{finish:null}})
  expect(sql(`SELECT status FROM jingle.games WHERE id='${f.oldGame}'`)).toBe('skipped')
  expect(f.ledger()).toBe(ledger)
  expect(ok(await f.history(1))[0]).toMatchObject({balance_after:80})
})

it('blocks an early finish during a duel series even after one duel has settled',async()=>{
  const f=fixture([100,80,60],'internal_timer','playing')
  sql(`insert into jingle.duels(tournament_id,game_id,code,queue_position,assigned_ids,available_ids,status) values
    ('${f.room}','${f.game}','internal_timer',1,array['${f.ids[0]}'::uuid,'${f.ids[1]}'::uuid],array['${f.ids[0]}'::uuid,'${f.ids[1]}'::uuid],'settled'),
    ('${f.room}','${f.game}','internal_timer',2,array['${f.ids[1]}'::uuid,'${f.ids[2]}'::uuid],array['${f.ids[1]}'::uuid,'${f.ids[2]}'::uuid],'queued');`)
  expect((await f.state()).control!.can_finish).toBe(false)
  expect(await f.step('finish')).toEqual({ok:false,error:'wrong_phase'})
})

it.each(['intro','skipped','schedule'] as const)('preserves an unstarted program cursor when reopening from %s',async checkpoint=>{
  const f=fixture([100,80,60])
  const next=randomUUID()
  sql(`insert into jingle.games(id,tournament_id,ordinal,code,status) values
    ('${next}','${f.room}',4,'minesweeper','${checkpoint==='skipped'?'skipped':'intro'}');
    update jingle.tournaments set current_game_id='${next}' where id='${f.room}';`)
  if(checkpoint==='schedule') {
    sql(`update jingle.games set code='internal_timer',ordinal=2,state='{"schedule_shown":true,"revealed_bet_ids":[]}' where id='${next}';
      update jingle.games set status='completed',completed_at=now()-interval '15 seconds',
        result=(select result from jingle.games where id='${f.game}') where id='${f.oldGame}';
      update jingle.games set status='pending',result=null,started_at=null,completed_at=null where id='${f.game}';
      update jingle.tournaments set last_result=jsonb_set(last_result,'{game_id}',to_jsonb('${f.oldGame}'::uuid)) where id='${f.room}';
      insert into jingle.duels(tournament_id,game_id,code,queue_position,assigned_ids,available_ids)
        values ('${f.room}','${next}','internal_timer',1,ARRAY['${f.ids[0]}'::uuid,'${f.ids[1]}'::uuid,'${f.ids[2]}'::uuid],
        ARRAY['${f.ids[0]}'::uuid,'${f.ids[1]}'::uuid,'${f.ids[2]}'::uuid]);`)
  }
  const before=await f.state()
  expect(before.control!.can_finish).toBe(true)
  ok(await f.step('finish'))
  expect(await f.host('manage_player',{action:'withdraw',player_id:f.ids[1]})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.host('tournament_step',{action:'skip',game_id:next})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.step('reopen'))
  const restored=await f.state()
  expect(restored).toMatchObject({game_id:next,status:before.status,phase:'running'})
  expect(restored.control!.schedule).toEqual(before.control!.schedule)
})

it('resolves a podium tie, retries just the best for that place and invites every remaining contender for the next',async()=>{
  const f=fixture([90,90,90,90,50,50])
  ok(await f.step('finish'))
  expect((await f.finish()).step).toBe('ties')
  expectAwards(await f.screen(),'ties',[])
  expect(await f.award('reveal',{place:3})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.award('target',{target_cm:100}))
  const measure=(i:number,length_cm:number)=>f.award('measure',{player_id:f.ids[i],length_cm})
  ok(await measure(0,90))
  expect(await f.award('target',{target_cm:80})).toEqual({ok:false,error:'wrong_phase'})
  ok(await measure(1,110)); ok(await measure(2,78)); ok(await measure(3,120))
  expect(await f.award('target',{target_cm:100})).toEqual({ok:false,error:'invalid_input'})
  ok(await f.award('target',{target_cm:80}))
  expect((await f.finish()).tie?.contenders).toEqual(expect.arrayContaining([f.ids[0],f.ids[1]]))
  expect((await f.finish()).tie?.contenders).toHaveLength(2)
  expect(await measure(2,80)).toEqual({ok:false,error:'not_eligible'})
  ok(await measure(0,75)); ok(await measure(1,82))
  expect((await f.finish()).fixed_places[1]).toBe(f.ids[1])
  ok(await f.award('target',{target_cm:60}))
  expect((await f.finish()).tie?.contenders).toEqual(expect.arrayContaining([f.ids[0],f.ids[2],f.ids[3]]))
  expect((await f.finish()).tie?.contenders).toHaveLength(3)
  ok(await measure(0,40)); ok(await measure(2,60)); ok(await measure(3,70))
  ok(await f.award('target',{target_cm:55}))
  ok(await measure(0,53)); ok(await measure(3,50))
  expect(await f.finish()).toMatchObject({step:'ready',fixed_places:{1:f.ids[1],2:f.ids[2],3:f.ids[0]}})
  expectAwards(await f.screen(),'ready',[])
})

it('accepts an exact retry once and rejects replacing a measurement or administering awards as a player',async()=>{
  const f=fixture([90,90,50])
  f.seedTie()
  expect(await f.send('award_step',{action:'target',target_cm:80,control_version:0},1)).toEqual({ok:false,error:'access_denied'})
  ok(await f.award('target',{target_cm:80}))
  const operation=randomUUID()
  const payload={action:'measure',player_id:f.ids[0],length_cm:78,control_version:(await f.state()).control!.control_version}
  expect(ok(await f.send('award_step',payload,0,operation)).duplicate).toBe(false)
  expect(ok(await f.send('award_step',payload,0,operation)).duplicate).toBe(true)
  expect(await f.send('award_step',{...payload,length_cm:79},0,operation)).toEqual({ok:false,error:'operation_conflict'})
  expect(await f.award('measure',{player_id:f.ids[0],length_cm:79})).toEqual({ok:false,error:'not_eligible'})
})

it('compares millimeter precision exactly and gives shared consecutive places below the podium',async()=>{
  const f=fixture([120,110,90,90,90,90,50])
  ok(await f.step('finish'))
  expect(await f.award('target',{target_cm:49.81})).toEqual({ok:false,error:'invalid_input'})
  ok(await f.award('target',{target_cm:49.8}))
  expect(await f.award('measure',{player_id:f.ids[2],length_cm:49.71})).toEqual({ok:false,error:'invalid_input'})
  for(const [i,length] of [[2,49.7],[3,49.9],[4,50.1],[5,49.5]])
    ok(await f.award('measure',{player_id:f.ids[i],length_cm:length}))
  ok(await f.award('target',{target_cm:55.1}))
  expect((await f.finish()).tie?.contenders).toEqual(expect.arrayContaining([f.ids[2],f.ids[3]]))
  expect((await f.finish()).tie?.contenders).toHaveLength(2)
  ok(await f.award('measure',{player_id:f.ids[2],length_cm:55.1}))
  ok(await f.award('measure',{player_id:f.ids[3],length_cm:55.3}))
  expect((await f.finish()).ordered.map(row=>row.rank)).toEqual([1,2,3,4,4,4,5])
})

it.each([1,2,3])('reveals only the occupied places in descending order and publishes once (%s)',async size=>{
  const f=fixture([120,80,60].slice(0,size))
  ok(await f.step('finish'))
  expectAwards(await f.screen(),'ready',[])
  expect(await f.award('publish')).toEqual({ok:false,error:'wrong_phase'})
  if(size>1) expect(await f.award('reveal',{place:1})).toEqual({ok:false,error:'wrong_phase'})
  const shown:number[]=[]
  for(let place=size;place>=1;place--) {
    ok(await f.award('reveal',{place}))
    const entered=(await f.finish()).entered_at
    shown.push(place)
    expectAwards(await f.screen(),['','first','second','third'][place],shown)
    expect((await f.finish()).entered_at).toBe(entered)
    expect(await f.step('reopen')).toEqual({ok:false,error:'wrong_phase'})
    if(place===1) expect(await f.award('publish')).toEqual({ok:false,error:'wrong_phase'})
    f.age(9)
    if(place>1) expect(await f.award('reveal',{place:place-1})).toEqual({ok:false,error:'wrong_phase'})
    else {
      expectAwards(await f.screen(),'first',shown)
      f.age(11)
      expectAwards(await f.screen(),'podium',shown)
      f.age(24)
      expect(await f.award('publish')).toEqual({ok:false,error:'wrong_phase'})
    }
    f.age()
    expectAwards(await f.screen(),place===1?'podium':['','first','second','third'][place],shown)
    expect((await f.state()).phase).toBe('awards')
  }
  const operation=randomUUID(), guard=(await f.state()).control!.control_version
  const payload={action:'publish',control_version:guard}
  const results=await Promise.all([f.send('award_step',payload,0,operation),f.send('award_step',payload,0,operation)])
  expect(results.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect((await f.screen()).current).toMatchObject({scene:'standings',rows:Array.from({length:size},(_,i)=>expect.objectContaining({rank:i+1}))})
  expect((await f.state(size-1)).personal).toMatchObject({screen:'finished',rank:size})
  expect(await f.award('publish')).toEqual({ok:false,error:'wrong_phase'})
})

it('embargoes the final poker settlement before the ceremony and preserves organizer access recovery',async()=>{
  const f=fixture([100,80,60],'holdem')
  expect((await f.state(1)).personal).toEqual({screen:'awards'})
  expect((await f.state(1)).control).toBeNull()
  expect(await f.history(1)).toEqual({ok:false,error:'wrong_phase'})
  expectAwards(await f.screen(),'ready',[])
  expect((await f.state()).control!.finish?.ordered[0]).toMatchObject({balance:100})
  ok(await f.step('finish'))
  ok(await f.award('reveal',{place:3}))
  const previous=await f.finish()
  ok(await f.send('recover_access',{action:'host',host_invite:f.hostToken},7))
  expect((await f.state()).control).toBeNull()
  expect((await f.state(7)).control!.finish).toEqual(previous)
  expectAwards(await f.screen(),'third',[3])
  expect(await f.history(7,0)).toEqual({ok:false,error:'wrong_phase'})
  expect((await tv.rpc('award_step',{p_request:{tournament_id:f.room,operation_id:randomUUID(),action:'publish'}})).error).toBeTruthy()
})

it('recovers after the first reveal and publishes once under the new organizer authority',async()=>{
  const f=fixture([100])
  ok(await f.step('finish'))
  ok(await f.award('reveal',{place:1}))
  f.age(30)
  const before=await f.finish()
  const version=(await f.state()).control!.control_version
  ok(await f.send('recover_access',{action:'host',host_invite:f.hostToken},7))
  expect(await f.send('award_step',{action:'publish',control_version:version},7)).toEqual({ok:false,error:'stale_state'})
  expect(await f.send('award_step',{action:'publish',control_version:version})).toEqual({ok:false,error:'access_denied'})
  expect((await f.state(7)).control!.finish).toEqual(before)
  expectAwards(await f.screen(),'podium',[1])
  ok(await f.host('award_step',{action:'publish'},7))
  expect((await f.state(7)).personal).toMatchObject({screen:'finished',rank:1,balance:100})
})
