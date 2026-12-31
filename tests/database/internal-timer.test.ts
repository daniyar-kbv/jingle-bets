import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, expect, it, vi } from 'vitest'
import type { Ack, HistoryItem, MyView, Reply, TVView } from '../../src/contracts'

const endpoint = 'http://127.0.0.1:54821'
const env = { ...process.env, DOCKER_HOST: `unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`, DOCKER_CONTEXT: '' }
const avatars = ['penguin','fox','lion','cat','deer','owl','raccoon','hare','bear','panda','wolf','squirrel','walrus']
let clients: SupabaseClient[]
let tv: SupabaseClient
let actors: string[]
let anonKey: string

function sql(input: string) {
  return execFileSync('docker', ['exec','-i','supabase_db_jingle-bets-stage1',
    'psql','-XAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
  { env, input, encoding:'utf8', stdio:['pipe','pipe','pipe'] }).trim()
}

async function rpc<T>(client: SupabaseClient, name: string, args: object): Promise<Reply<T>> {
  const {data,error} = await client.rpc(name,args)
  expect(error?.message).toBeUndefined()
  return data
}

function ok<T>(reply: Reply<T>) {
  if (!reply.ok) throw new Error(reply.error)
  return reply.data
}

beforeAll(async () => {
  const local = JSON.parse(execFileSync('./node_modules/.bin/supabase',['status','-o','json'],
    {env,encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  if (local.API_URL !== endpoint) throw new Error('Expected the isolated Jingle Bets stack')
  anonKey = local.ANON_KEY
  const session = () => createClient(endpoint,local.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  tv = session()
  clients = Array.from({length:5},session)
  actors = await Promise.all(clients.map(async client => {
    const {data,error} = await client.auth.signInAnonymously()
    if (error) throw error
    return data.user!.id
  }))
})

async function newIdentity() {
  const client=createClient(endpoint,anonKey,{auth:{persistSession:false,autoRefreshToken:false}})
  const {error}=await client.auth.signInAnonymously()
  if (error) throw error
  return client
}

function fixture() {
  const room = randomUUID(), tvToken = randomUUID(), rum = randomUUID(), game = randomUUID(), next = randomUUID()
  const members = Array.from({length:13},()=>randomUUID())
  const identities = [...actors, ...Array.from({length:8},()=>randomUUID())]
  sql(`
    INSERT INTO jingle.tournaments(id,kind,phase,tv_invite_hash) VALUES
      ('${room}','test','running','${createHash('sha256').update(tvToken).digest('hex')}');
    INSERT INTO jingle.games (id,tournament_id,ordinal,code,status) VALUES
      ('${rum}','${room}',1,'rum_pong','completed'),('${game}','${room}',2,'internal_timer','intro'),
      ('${next}','${room}',3,'card_roulette','pending');
    INSERT INTO auth.users(id,is_anonymous) VALUES ${identities.slice(5).map(id=>`('${id}',true)`).join(',')};
    INSERT INTO jingle.players(id,tournament_id,auth_user_id,nickname,avatar_key,role,status,balance) VALUES
      ${members.map((id,i)=>`('${id}','${room}','${identities[i]}','Игрок ${i+1}','${avatars[i]}','${i===0?'organizer':'player'}','active',${i<6?50:90})`).join(',')};
    INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
      SELECT '${room}',id,gen_random_uuid(),'entry',50,50 FROM jingle.players WHERE tournament_id='${room}';
    WITH first AS (SELECT gen_random_uuid() AS id), posted AS (
      INSERT INTO jingle.transactions(tournament_id,player_id,game_id,operation_id,result_id,reason,delta,balance_after)
      SELECT '${room}',p.id,'${rum}',gen_random_uuid(),first.id,'team_award',40,90 FROM jingle.players p CROSS JOIN first
      WHERE p.tournament_id='${room}' AND p.balance=90
    ) UPDATE jingle.games SET result=jsonb_build_object('id',first.id,'outcome',jsonb_build_object('type','team','winner','A','excluded','[]'::jsonb),
      'confirmed_at',statement_timestamp(),'before','[]'::jsonb,'after',jingle.rum_standings('${room}'),'awards','{}'::jsonb)
      FROM first WHERE games.id='${rum}';
    UPDATE jingle.games SET roster=ARRAY[${members.map(id=>`'${id}'::uuid`).join(',')}] WHERE id='${game}';
    UPDATE jingle.tournaments SET current_game_id='${game}' WHERE id='${room}';
  `)
  const channelName = 'jingle:tv:'+createHash('sha256').update(`jingle-tv:${createHash('sha256').update(tvToken).digest('hex')}`).digest('hex')
  const state = async (who=0) => ok(await rpc<MyView>(clients[who],'get_state',{p_tournament_id:room}))
  const broadcast = async () => ok(await rpc<TVView>(tv,'get_tv',{p_tournament_id:room,p_tv_invite:tvToken}))
  const history = async (who: number, member: number) => ok(await rpc<HistoryItem[]>(clients[who],'get_history',
    {p_tournament_id:room,p_player_id:members[member]}))
  const send = (name: string, fields: object, who=0, operation_id=randomUUID()) =>
    rpc<Ack>(clients[who],name,{p_request:{tournament_id:room,operation_id,...fields}})
  const host = async (name: string, fields: object) => send(name,{control_version:(await state()).control!.control_version,...fields})
  const step = (action: string, duel_id: string, fields = {}) => host('duel_step',{game_id:game,duel_id,action,...fields})
  const bet = (duel_id: string, who: number, window_no: number, bet_version: number, fields: object) =>
    send('write_bet',{duel_id,window_no,bet_version,...fields},who)
  const total = () => Number(sql(`SELECT sum(balance) FROM jingle.players WHERE tournament_id='${room}'`))
  const draw = () => host('tournament_step',{action:'show_schedule',game_id:game})
  const fixed = () => {
    const order = [[1,2],[4,5],[0,3],[6,7],[8,9],[10,11,12]]
    const ids = order.map(()=>randomUUID())
    sql(`INSERT INTO jingle.duels(id,tournament_id,game_id,code,queue_position,assigned_ids,available_ids)
      VALUES ${order.map((group,i)=>{
        const list = `ARRAY[${group.map(n=>`'${members[n]}'::uuid`).join(',')}]`
        return `('${ids[i]}','${room}','${game}','internal_timer',${i+1},${list},${list})`
      }).join(',')};
      UPDATE jingle.games SET state='{"schedule_shown":true}' WHERE id='${game}';`)
    return ids
  }
  // Synthetic clock adjustment for data-layer checks. Actual timing is checked separately in IAB.
  const elapse = (duel: string) => sql(`WITH time AS (SELECT statement_timestamp()-interval '12 seconds' AS past),
    d AS (UPDATE jingle.duels SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(time.past))
      FROM time WHERE duels.id='${duel}' RETURNING id)
    UPDATE jingle.tournaments SET stage_at=time.past FROM time,d WHERE tournaments.id='${room}';`)
  return {room,members,game,next,state,broadcast,history,send,host,step,bet,total,draw,fixed,elapse,channelName}
}

it('publishes one fixed 13-player schedule and keeps upcoming play skippable until bets open', async () => {
  const f = fixture()
  ok(await f.draw())
  const drawn = (await f.state()).control!
  expect(drawn.can_skip).toBe(true)
  expect(drawn.schedule.map(group=>group.length).sort()).toEqual([2,2,2,2,2,3])
  expect(new Set(drawn.schedule.flat()).size).toBe(13)
  expect((await f.broadcast()).current.scene).toBe('schedule')
  ok(await f.step('advance',drawn.next_duel_id!))
  expect((await f.state()).control!.can_skip).toBe(false)
  expect(await f.host('tournament_step',{action:'skip',game_id:f.game})).toMatchObject({ok:false})
  expect((await f.state()).control!.schedule).toEqual(drawn.schedule)
})

it('does not impose a playback wait on a timer introduction without a result in playback',async()=>{
  const f=fixture()
  // A cursor timestamp can be slightly ahead after the wall clock moves backward.
  sql(`UPDATE jingle.tournaments SET stage_at=statement_timestamp()+interval '2 seconds' WHERE id='${f.room}';`)
  ok(await f.draw())
  expect((await f.broadcast()).current.scene).toBe('schedule')
})

it('cannot advance a schedule that was published and then skipped', async () => {
  const f=fixture()
  ok(await f.draw())
  const group=(await f.state()).control!.next_duel_id!
  ok(await f.host('tournament_step',{action:'skip',game_id:f.game}))
  expect((await f.state()).control).toMatchObject({next_duel_id:null,next_game_id:f.next})
  expect(await f.step('advance',group)).toMatchObject({ok:false})
  expect(f.total()).toBe(930)
})

it('can postpone the next queued duel and record a known forfeit before opening bets', async () => {
  const f=fixture()
  const [first,second,third]=f.fixed()
  ok(await f.step('postpone',first))
  expect((await f.state()).control).toMatchObject({next_duel_id:second,assigned:[f.members[4],f.members[5]]})
  ok(await f.step('availability',second,{available_ids:[f.members[4]],confirm_no_play:true}))
  f.elapse(second)
  expect((await f.state()).control).toMatchObject({next_duel_id:third,assigned:[f.members[0],f.members[3]]})
  ok(await f.step('availability',third,{available_ids:[f.members[0]],confirm_no_play:true}))
  expect((await f.state()).personal).toMatchObject({balance:90})
  expect(sql(`select window_no from jingle.duels where id='${third}'`)).toBe('0')
  expect((await f.state()).control!.can_skip).toBe(false)
})

it('keeps the public scene and unrelated subscriptions quiet during a private timer restart', async () => {
  const f=fixture()
  const [duel]=f.fixed()
  ok(await f.step('advance',duel))
  ok(await f.step('close_bets',duel))
  ok(await f.step('start',duel))
  expect(await f.step('memory_result',duel,{places:[{player_id:f.members[1],place:1},{player_id:f.members[2],place:2}]}))
    .toEqual({ok:false,error:'wrong_phase'})
  const before=await f.broadcast()
  const host=(await f.state()).control!
  const spectatorEvents: unknown[]=[]
  const affectedEvents: unknown[]=[]
  const screenEvents: unknown[]=[]
  const listener=(api:SupabaseClient,topic:string,events:unknown[])=>api.channel(topic,{config:{private:true}})
    .on('broadcast',{event:'refresh'},msg=>events.push(msg.payload))
  const affected=listener(clients[1],`jingle:player:${f.room}:${actors[1]}`,affectedEvents)
  const spectator=listener(clients[3],`jingle:player:${f.room}:${actors[3]}`,spectatorEvents)
  const screen=listener(tv,f.channelName,screenEvents)
  const channels=[affected,spectator,screen]
  try {
    await Promise.all(channels.map(ch=>new Promise<void>((resolve,reject)=>ch.subscribe(status=>{
      if(status==='SUBSCRIBED') resolve()
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') reject(new Error(status))
    }))))
    ok(await f.step('restart_timer',duel,{player_id:f.members[1]}))
    await vi.waitFor(()=>expect(affectedEvents).toHaveLength(1),{timeout:2000})
    expect(await f.broadcast()).toEqual(before)
    expect(spectatorEvents).toEqual([])
    expect(screenEvents).toEqual([])
    expect((await f.state()).control!.control_version).toBe(host.control_version+1)
    expect((await f.state(1)).personal).toMatchObject({task:{kind:'timer',attempt_no:2}})
  } finally {
    await Promise.all([clients[1].removeChannel(affected),clients[3].removeChannel(spectator),tv.removeChannel(screen)])
  }
},8000)

it.each(['none','before open','after open'] as const)('pays the effective multiplier for one available contestant (earlier pair reduction: %s)',async reduction=>{
  const f=fixture()
  const [duel]=f.fixed()
  const trio = [f.members[1],f.members[2],f.members[4]]
  const reduced=reduction!=='none'
  const assigned = `ARRAY[${trio.map(id=>`'${id}'::uuid`).join(',')}]`
  sql(`UPDATE jingle.duels SET assigned_ids=${assigned},available_ids=${assigned} WHERE id='${duel}';`)
  if (reduction==='before open') ok(await f.step('availability',duel,{available_ids:trio.slice(0,2),confirm_no_play:false}))
  ok(await f.step('advance',duel))
  ok(await f.bet(duel,3,1,0,{action:'set',pick_id:trio[0],stake:20}))
  if (reduction!=='before open') ok(await f.bet(duel,0,1,0,{action:'set',pick_id:trio[2],stake:10}))
  if (reduction==='after open') ok(await f.step('availability',duel,{available_ids:trio.slice(0,2),confirm_no_play:false}))
  ok(await f.step('availability',duel,{available_ids:[trio[0]],confirm_no_play:true}))
  expect((await f.state(3)).personal).toMatchObject({balance:reduced?70:90})
  expect((await f.state()).personal).toMatchObject({balance:reduced?50:40})
  const id=(await f.state()).control!.undoable!.result_id
  ok(await f.host('tournament_step',{action:'undo_result',result_id:id}))
  ok(await f.step('availability',duel,{available_ids:[trio[0]],confirm_no_play:true}))
  expect((await f.state(3)).personal).toMatchObject({balance:reduced?70:90})
})

it('refreshes host eligibility on approval and TV count on a refunded withdrawal',async()=>{
  const f=fixture()
  const [duel]=f.fixed()
  ok(await f.step('advance',duel))
  ok(await f.bet(duel,3,1,0,{action:'set',pick_id:f.members[1],stake:20}))
  const phoneEvents: unknown[]=[]
  const tvEvents: unknown[]=[]
  const host=clients[0].channel(`jingle:player:${f.room}:${actors[0]}`,{config:{private:true}})
    .on('broadcast',{event:'refresh'},msg=>phoneEvents.push(msg.payload))
  const screen=tv.channel(f.channelName,{config:{private:true}})
    .on('broadcast',{event:'refresh'},msg=>tvEvents.push(msg.payload))
  try {
    await Promise.all([host,screen].map(ch=>new Promise<void>((resolve,reject)=>ch.subscribe(status=>{
      if(status==='SUBSCRIBED') resolve()
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') reject(new Error(status))
    }))))
    const visitor=await newIdentity()
    const before=(await f.state()).control!.response!.eligible
    ok(await rpc<Ack>(visitor,'join_tournament',{p_request:{tournament_id:f.room,operation_id:randomUUID(),
      nickname:'Новый зритель',avatar_key:'tiger'}}))
    await vi.waitFor(()=>expect(phoneEvents.length).toBeGreaterThan(0),{timeout:3000})
    const pending=(await f.state()).control!.roster.find(p=>p.status==='pending')!
    const eventCount=phoneEvents.length
    ok(await f.host('manage_player',{action:'approve',player_id:pending.id}))
    await vi.waitFor(()=>expect(phoneEvents.length).toBeGreaterThan(eventCount),{timeout:3000})
    expect((await f.state()).control!.response!.eligible).toBe(before+1)
    expect((await f.broadcast()).current).toMatchObject({scene:'betting',confirmed:1})
    ok(await f.host('manage_player',{action:'withdraw',player_id:f.members[3]}))
    await vi.waitFor(()=>expect(tvEvents).toHaveLength(1),{timeout:3200})
    expect((await f.broadcast()).current).toMatchObject({scene:'betting',confirmed:0})
    expect(f.total()).toBe(980)
    expect(await f.history(0,3)).toMatchObject([{seq:1,delta:50}])
  } finally {
    await Promise.all([clients[0].removeChannel(host),tv.removeChannel(screen)])
  }
},12000)

it('edits, cancels and locks tickets without exposing open stakes or rejecting independent bettors', async () => {
  const f = fixture()
  const [duel,next] = f.fixed()
  ok(await f.step('advance',duel))
  const a = f.members[1], b = f.members[2]
  expect(await f.bet(duel,1,1,0,{action:'set',pick_id:b,stake:20})).toEqual({ok:false,error:'not_eligible'})
  const replies = await Promise.all([
    f.bet(duel,3,1,0,{action:'set',pick_id:a,stake:20}),
    f.bet(duel,4,1,0,{action:'set',pick_id:b,stake:10}),
  ])
  expect(replies.every(item=>item.ok)).toBe(true)
  expect((await f.state(3)).personal).toMatchObject({balance:30,task:{kind:'bet',ticket:{pick_id:a,stake:20}}})
  expect((await f.state()).control!.roster.find(member=>member.id===f.members[3])?.visible_balance).toBe(50)
  expect(await f.history(0,3)).toMatchObject([{seq:1,reason:'entry',balance_after:50}])
  expect((await f.broadcast()).current).toMatchObject({scene:'betting',confirmed:2})
  expect(JSON.stringify(await f.broadcast())).not.toContain('stake')
  ok(await f.bet(duel,3,1,1,{action:'set',pick_id:b,stake:10}))
  expect((await f.state(3)).personal).toMatchObject({balance:40})
  ok(await f.bet(duel,3,1,2,{action:'cancel'}))
  expect((await f.state(3)).personal).toMatchObject({balance:50})
  ok(await f.bet(duel,0,1,0,{action:'set',pick_id:b,stake:10}))
  const race = await Promise.all([
    f.bet(duel,3,1,3,{action:'set',pick_id:a,stake:20}),f.step('close_bets',duel),
  ])
  expect(race[1].ok).toBe(true)
  if (!race[0].ok) expect(race[0].error).toBe('bets_closed')
  expect((await f.broadcast()).current).toMatchObject({scene:'locked',bets:expect.arrayContaining([{bettor:expect.anything(),pick_id:b,stake:10}])})
  ok(await f.step('postpone',duel))
  expect(f.total()).toBe(930)
  expect(await f.bet(duel,3,1,0,{action:'set',pick_id:a,stake:20})).toMatchObject({ok:false})
  expect((await f.state()).control!.next_duel_id).toBe(next)
})

it('draws 10 through 30 inclusive and excludes only the previous target on a replay', () => {
  const f=fixture()
  const [duel]=f.fixed()
  // A fixed random stream exercises the actual draw, including replays of pre-migration duels.
  const results=sql(`BEGIN;
    CREATE TEMP TABLE draws(previous integer, target integer);
    DO $$
    DECLARE d jingle.duels; previous integer;
    BEGIN
      SELECT * INTO d FROM jingle.duels WHERE id='${duel}';
      PERFORM setseed(0.42);
      FOREACH previous IN ARRAY ARRAY[NULL,10,20,30,54] LOOP
        d.state := jsonb_build_object('target_s',previous);
        FOR i IN 1..300 LOOP
          PERFORM jingle.begin_timer(d,d.available_ids,'[]');
          INSERT INTO draws SELECT previous,(state->>'target_s')::integer FROM jingle.duels WHERE id=d.id;
        END LOOP;
      END LOOP;
    END $$;
    SELECT json_agg(target ORDER BY target) FROM (SELECT DISTINCT previous,target FROM draws) choices
      GROUP BY previous ORDER BY previous NULLS FIRST;
    ROLLBACK;`).split('\n').filter(row=>row.startsWith('[')).map(row=>JSON.parse(row))
  const targets=Array.from({length:21},(_,i)=>i+10)
  expect(results).toEqual([null,10,20,30,54].map(previous=>targets.filter(n=>n!==previous)))
})

it('keeps the shared target on individual restart and records stops beyond 30 seconds', async () => {
  const f=fixture()
  const [duel]=f.fixed()
  ok(await f.step('advance',duel))
  ok(await f.step('close_bets',duel))
  ok(await f.step('start',duel))
  const scene=(await f.broadcast()).current
  if (scene.scene!=='timer') throw new Error('Expected the shared target')
  expect(scene.target_s).toBeGreaterThanOrEqual(10)
  expect(scene.target_s).toBeLessThanOrEqual(30)
  ok(await f.step('restart_timer',duel,{player_id:f.members[1]}))
  expect((await f.state(1)).personal).toMatchObject({task:{attempt_no:2,target_s:scene.target_s}})
  expect((await f.state(2)).personal).toMatchObject({task:{attempt_no:1,target_s:scene.target_s}})
  ok(await f.send('submit_timer',{duel_id:duel,attempt_no:2,elapsed_cs:3101},1))
  ok(await f.send('submit_timer',{duel_id:duel,attempt_no:1,elapsed_cs:scene.target_s*100},2))
  expect((await f.broadcast()).current).toMatchObject({scene:'timer_results',readings:expect.arrayContaining([
    expect.objectContaining({elapsed_cs:3101,error_cs:3101-scene.target_s*100}),
  ])})
})

it('keeps partial readings private, restarts only the affected contestant and settles the correction branch at 950', async () => {
  const f = fixture()
  const [first,next] = f.fixed()
  ok(await f.step('advance',first))
  ok(await f.bet(first,3,1,0,{action:'set',pick_id:f.members[1],stake:20}))
  expect(f.total()).toBe(910)
  ok(await f.step('close_bets',first))
  ok(await f.step('start',first))
  const stop = async (who: number, offset: number, attempt?: number) => {
    const {personal} = await f.state(who)
    if (personal.screen!=='playing' || personal.task.kind!=='timer') throw new Error('Expected personal timer')
    return f.send('submit_timer',{
      duel_id:first,attempt_no:attempt??personal.task.attempt_no,elapsed_cs:personal.task.target_s*100+offset,
    },who)
  }
  const version = (await f.state()).control!.control_version
  ok(await stop(1,1))
  expect((await f.state()).control).toMatchObject({control_version:version,timer_results:null,draft:null})
  expect((await f.broadcast()).current).toMatchObject({scene:'timer'})
  expect((await f.state(2)).personal).toMatchObject({task:{kind:'timer',attempt_no:1,mine_submitted:false}})
  ok(await stop(2,7))
  expect((await f.broadcast()).current).toMatchObject({scene:'timer_results',readings:expect.any(Array)})
  ok(await f.step('restart_timer',first,{player_id:f.members[1]}))
  expect((await f.broadcast()).current.scene).toBe('timer')
  expect((await f.state(2)).personal).toMatchObject({task:{kind:'timer',attempt_no:1,mine_submitted:true}})
  expect(await stop(1,2,1)).toEqual({ok:false,error:'attempt_expired'})
  ok(await stop(1,2))
  const settle = () => f.host('confirm_result',{game_id:f.game,duel_id:first})
  ok(await settle())
  expect(f.total()).toBe(990)
  const result = (await f.state()).control!.undoable!.result_id
  f.elapse(first)
  ok(await f.step('advance',next))
  ok(await f.bet(next,3,1,0,{action:'set',pick_id:f.members[4],stake:20}))
  ok(await f.step('close_bets',next))
  ok(await f.host('tournament_step',{action:'undo_result',result_id:result}))
  expect((await f.state()).duel_id).toBe(first)
  expect(f.total()).toBe(910)
  ok(await f.step('restart_timer',first,{player_id:f.members[1]}))
  ok(await stop(1,50))
  ok(await settle())
  expect(f.total()).toBe(950)
  expect((await f.state(1)).personal).toMatchObject({balance:50})
  expect((await f.state(2)).personal).toMatchObject({balance:90})
  expect((await f.state(3)).personal).toMatchObject({balance:30,task:{kind:'bet',duel_id:next,window_no:2,ticket:null}})
  expect(await f.bet(next,3,1,1,{action:'set',pick_id:f.members[4],stake:10})).toEqual({ok:false,error:'bets_closed'})
})

it('replays only tied contestants on an explicit start and preserves locked stakes and settled places', async () => {
  const f = fixture()
  const [duel] = f.fixed()
  sql(`UPDATE jingle.duels SET assigned_ids=ARRAY[${[1,2,4].map(i=>`'${f.members[i]}'::uuid`).join(',')}],
    available_ids=ARRAY[${[1,2,4].map(i=>`'${f.members[i]}'::uuid`).join(',')}] WHERE id='${duel}';`)
  ok(await f.step('advance',duel))
  ok(await f.bet(duel,3,1,0,{action:'set',pick_id:f.members[1],stake:20}))
  ok(await f.step('close_bets',duel))
  ok(await f.step('start',duel))
  const timer = async (who: number) => {
    const {personal} = await f.state(who)
    if (personal.screen!=='playing'||personal.task.kind!=='timer') throw new Error('Expected personal timer')
    return personal.task
  }
  const stop = async (who: number, delta: number) => {
    const task=await timer(who)
    return f.send('submit_timer',{duel_id:duel,attempt_no:task.attempt_no,elapsed_cs:task.target_s*100+delta},who)
  }
  const first = await timer(1)
  for (const [who,delta] of [[1,1],[2,-1],[4,8]]) ok(await stop(who,delta))
  expect((await f.broadcast()).current.scene).toBe('timer_results')
  expect((await f.state()).control).toMatchObject({duel_status:'review',draft:null})
  expect(await f.host('confirm_result',{game_id:f.game,duel_id:duel})).toMatchObject({ok:false})
  ok(await f.step('start',duel))
  expect((await timer(1)).target_s).not.toBe(first.target_s)
  expect((await f.state(4)).personal).not.toMatchObject({task:{kind:'timer'}})
  expect((await f.state(3)).personal).toMatchObject({balance:30,task:{ticket:{status:'locked',stake:20}}})
  ok(await stop(1,1))
  ok(await stop(2,3))
  expect((await f.state()).control!.draft).toMatchObject({places:expect.arrayContaining([{player_id:f.members[4],place:3}])})
  ok(await f.host('confirm_result',{game_id:f.game,duel_id:duel}))
  expect(f.total()).toBe(1030)
})

it('hides retired open windows forever and collapses only the final revealed ticket in organizer history', async () => {
  const f = fixture()
  const [first,next] = f.fixed()
  ok(await f.step('advance',first))
  ok(await f.bet(first,3,1,0,{action:'set',pick_id:f.members[1],stake:20}))
  ok(await f.step('postpone',first))
  expect(await f.history(0,3)).toMatchObject([{seq:1,delta:50}])
  ok(await f.step('advance',next))
  ok(await f.bet(next,3,1,0,{action:'set',pick_id:f.members[4],stake:20}))
  ok(await f.bet(next,3,1,1,{action:'cancel'}))
  ok(await f.bet(next,3,1,2,{action:'set',pick_id:f.members[5],stake:20}))
  ok(await f.bet(next,3,1,3,{action:'set',pick_id:f.members[5],stake:10}))
  ok(await f.step('close_bets',next))
  expect(await f.history(0,3)).toEqual([
    expect.objectContaining({seq:2,delta:-10,balance_after:40,reason:'stake'}),
    expect.objectContaining({seq:1,delta:50,balance_after:50}),
  ])
  ok(await f.step('availability',next,{available_ids:[],confirm_no_play:true}))
  expect(await f.history(0,3)).toMatchObject([{seq:3,delta:10,balance_after:50},{seq:2,delta:-10},{seq:1,delta:50}])
  const result = (await f.state()).control!.undoable!.result_id
  ok(await f.host('tournament_step',{action:'undo_result',result_id:result}))
  expect(f.total()).toBe(920)
  expect((await f.state(3)).personal).toMatchObject({task:{ticket:{stake:10,status:'locked'}}})
})

it.each([false,true])('refunds both upcoming stakes before reversing chips already spent (revealed: %s)',async locked=>{
  const f=fixture()
  const [duel,next]=f.fixed()
  sql(`UPDATE jingle.players SET balance=10 WHERE id='${f.members[3]}';
    INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
    VALUES ('${f.room}','${f.members[3]}',gen_random_uuid(),'casino_close',-40,10);`)
  ok(await f.step('advance',duel))
  ok(await f.bet(duel,3,1,0,{action:'set',pick_id:f.members[1],stake:10}))
  ok(await f.step('close_bets',duel))
  ok(await f.step('start',duel))
  const stop = async (who:number,offset:number)=>{
    const {personal}=await f.state(who)
    if(personal.screen!=='playing'||personal.task.kind!=='timer') throw new Error('Expected the private timer')
    ok(await f.send('submit_timer',{duel_id:duel,attempt_no:personal.task.attempt_no,elapsed_cs:personal.task.target_s*100+offset},who))
  }
  await stop(1,1)
  await stop(2,8)
  ok(await f.host('confirm_result',{game_id:f.game,duel_id:duel}))
  expect((await f.state(3)).personal).toMatchObject({balance:20})
  const original=(await f.state()).control!.undoable!.result_id
  f.elapse(duel)
  ok(await f.step('advance',next))
  ok(await f.bet(next,3,1,0,{action:'set',pick_id:f.members[4],stake:20}))
  ok(await f.bet(next,0,1,0,{action:'set',pick_id:f.members[5],stake:10}))
  if(locked) ok(await f.step('close_bets',next))
  ok(await f.host('tournament_step',{action:'undo_result',result_id:original}))
  ok(await f.step('restart_timer',duel,{player_id:f.members[1]}))
  await stop(1,50)
  ok(await f.host('confirm_result',{game_id:f.game,duel_id:duel}))
  expect((await f.state(3)).personal).toMatchObject({balance:0,task:{window_no:2,ticket:null}})
  expect((await f.state()).personal).toMatchObject({balance:50,task:{window_no:2,ticket:null}})
  expect(await f.host('tournament_step',{action:'undo_result',result_id:original})).toMatchObject({ok:false})
})

it('settles the series without a second award and introduces only Card Roulette',async()=>{
  const f=fixture()
  const groups=f.fixed()
  for (const group of groups) {
    ok(await f.step('availability',group,{available_ids:[],confirm_no_play:true}))
    f.elapse(group)
  }
  expect((await f.state())).toMatchObject({status:'completed',control:{next_duel_id:null,next_game_id:f.next}})
  expect(f.total()).toBe(930)
  ok(await f.host('tournament_step',{action:'introduce',game_id:f.next}))
  expect(await f.state()).toMatchObject({game:'card_roulette',status:'intro',duel_id:null})
  expect((await f.broadcast()).current).toEqual({scene:'intro',game:'card_roulette'})
},15000)

it('keeps Card Roulette unissued until timer correction playback reaches the restored intro',async()=>{
  const f=fixture()
  const groups=f.fixed()
  for (const group of groups) {
    ok(await f.step('availability',group,{available_ids:[],confirm_no_play:true}))
    f.elapse(group)
  }
  const last=groups.at(-1)!
  const result=(await f.state()).control!.undoable!.result_id
  ok(await f.host('tournament_step',{action:'introduce',game_id:f.next}))
  ok(await f.host('tournament_step',{action:'undo_result',result_id:result}))
  ok(await f.step('availability',last,{available_ids:[],confirm_no_play:true}))
  expect((await f.broadcast()).current).toMatchObject({scene:'result',outcome:'absent'})
  expect(await f.host('tournament_step',{action:'issue_chips',game_id:f.next})).toEqual({ok:false,error:'wrong_phase'})
  expect((await f.state()).control!.can_skip).toBe(false)
  expect(await f.host('tournament_step',{action:'skip',game_id:f.next})).toEqual({ok:false,error:'wrong_phase'})
  f.elapse(last)
  expect((await f.broadcast()).current).toEqual({scene:'intro',game:'card_roulette'})
  const corrected=(await f.state()).control!.undoable!.result_id
  ok(await f.host('tournament_step',{action:'issue_chips',game_id:f.next}))
  expect((await f.state()).control).toMatchObject({casino_stage:'issued',undoable:null})
  expect(await f.host('tournament_step',{action:'undo_result',result_id:corrected})).toEqual({ok:false,error:'undo_closed'})
})

it('recovers exactly one existing identity under organizer approval and revokes the former session immediately', async () => {
  const f=fixture()
  const replacement=await newIdentity()
  const rival=await newIdentity()
  const state=async (client:SupabaseClient)=>ok(await rpc<MyView>(client,'get_state',{p_tournament_id:f.room}))
  const recover=(client:SupabaseClient,fields:object,operation_id=randomUUID())=>rpc<Ack>(client,'recover_access',{
    p_request:{tournament_id:f.room,operation_id,...fields},
  })
  const [duel]=f.fixed()
  ok(await f.step('advance',duel))
  ok(await f.bet(duel,3,1,0,{action:'set',pick_id:f.members[1],stake:20}))
  const list=(await state(replacement)).recovery!
  expect(list.players.map(person=>person.id)).not.toContain(f.members[0])
  expect(JSON.stringify(list)).not.toMatch(/balance|auth_user_id|stake/)
  const request=randomUUID()
  ok(await recover(replacement,{action:'request',player_id:f.members[3]},request))
  expect(await recover(rival,{action:'request',player_id:f.members[3]})).toMatchObject({ok:false})
  expect((await state(replacement)).recovery?.pending_player_id).toBe(f.members[3])
  const host=(await f.state()).control!
  expect(host.recovery_requests).toContainEqual({request_id:request,player_id:f.members[3]})
  const payload={action:'approve',request_id:request,control_version:host.control_version}
  const approvals=await Promise.all([recover(clients[0],payload),recover(clients[0],payload)])
  expect(approvals.filter(response=>response.ok)).toHaveLength(1)
  expect((await state(replacement)).personal).toMatchObject({screen:'playing',balance:30,me:{id:f.members[3]},task:{ticket:{stake:20}}})
  expect((await f.state(3)).personal).toMatchObject({screen:'join'})
  expect(await f.bet(duel,3,1,1,{action:'cancel'})).toEqual({ok:false,error:'access_denied'})
  expect(await rpc<HistoryItem[]>(clients[3],'get_history',{p_tournament_id:f.room,p_player_id:f.members[3]}))
    .toEqual({ok:false,error:'access_denied'})
  expect(ok(await rpc<HistoryItem[]>(replacement,'get_history',{p_tournament_id:f.room,p_player_id:f.members[3]})))
    .toMatchObject([{reason:'stake',delta:-20},{reason:'entry',delta:50}])
  expect(f.total()).toBe(910)
})

it.each(['awards','finished'] as const)('recovers the organizer using only an explicit secret-link action during %s', async phase=>{
  const f=fixture()
  const guest=await newIdentity()
  const token=randomUUID()
  sql(`UPDATE jingle.tournaments SET phase='${phase}',host_invite_hash='${createHash('sha256').update(token).digest('hex')}',
    finish_state=jsonb_build_object('ordered',jingle.rum_standings('${f.room}')) WHERE id='${f.room}';`)
  const read=async()=>ok(await rpc<MyView>(guest,'get_state',{p_tournament_id:f.room}))
  const recover=(host_invite:string)=>rpc<Ack>(guest,'recover_access',{p_request:{
    tournament_id:f.room,operation_id:randomUUID(),action:'host',host_invite,
  }})
  expect((await read()).control).toBeNull()
  expect((await read()).recovery?.organizer_registered).toBe(true)
  expect(await recover('different-link')).toEqual({ok:false,error:'access_denied'})
  ok(await recover(token))
  expect((await read()).control).not.toBeNull()
  if (phase==='awards') expect((await read()).personal).toEqual({screen:'awards'})
  expect((await f.state()).control).toBeNull()
  expect(f.total()).toBe(930)
})
