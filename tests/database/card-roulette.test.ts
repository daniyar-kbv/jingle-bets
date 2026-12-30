import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, expect, it, vi } from 'vitest'
import type { Ack, HistoryItem, MyView, Reply, TVView } from '../../src/contracts'

const endpoint = 'http://127.0.0.1:54821'
const env = { ...process.env, DOCKER_HOST: `unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`, DOCKER_CONTEXT: '' }
const avatars = ['penguin','fox','lion','cat','deer','owl','raccoon','hare','bear','panda','wolf','squirrel','walrus','tiger','mouse','bulldog']
let clients: SupabaseClient[]
let actors: string[]
let tv: SupabaseClient

function sql(input: string) {
  return execFileSync('docker',['exec','-i','supabase_db_jingle-bets-stage1','psql','-XAt','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],
    {env,input,encoding:'utf8',stdio:['pipe','pipe','pipe']}).trim()
}

async function rpc<T>(client:SupabaseClient,name:string,args:object): Promise<Reply<T>> {
  const {data,error}=await client.rpc(name,args)
  if(error) throw new Error(error.message)
  return data
}

function ok<T>(response:Reply<T>) {
  if(!response.ok) throw new Error(response.error)
  return response.data
}

beforeAll(async()=>{
  const local=JSON.parse(execFileSync('./node_modules/.bin/supabase',['status','-o','json'],
    {env,encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  if(local.API_URL!==endpoint) throw new Error('Expected the isolated Jingle Bets stack')
  const session=()=>createClient(endpoint,local.ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}})
  tv=session()
  clients=Array.from({length:3},session)
  actors=await Promise.all(clients.map(async client=>{
    const {data,error}=await client.auth.signInAnonymously()
    if(error) throw error
    return data.user!.id
  }))
})

function fixture(balances:number[]) {
  const room=randomUUID(), token=randomUUID(), game=randomUUID(), next=randomUUID()
  const members=balances.map(()=>randomUUID())
  const identities=balances.map((_,i)=>actors[i]??randomUUID())
  const hash=createHash('sha256').update(token).digest('hex')
  sql(`INSERT INTO jingle.tournaments(id,kind,phase,tv_invite_hash) VALUES ('${room}','test','running','${hash}');
    INSERT INTO jingle.games(id,tournament_id,ordinal,code,status) VALUES
      ('${game}','${room}',3,'card_roulette','intro'),('${next}','${room}',4,'minesweeper','pending');
    ${identities.length>3?`INSERT INTO auth.users(id,is_anonymous) VALUES ${identities.slice(3).map(id=>`('${id}',true)`).join(',')};`:''}
    INSERT INTO jingle.players(id,tournament_id,auth_user_id,nickname,avatar_key,role,status,balance) VALUES
      ${members.map((id,i)=>`('${id}','${room}','${identities[i]}','Игрок ${i+1}','${avatars[i]}',
        '${i?'player':'organizer'}','active',${balances[i]})`).join(',')};
    INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
      SELECT '${room}',id,gen_random_uuid(),'entry',balance,balance FROM jingle.players WHERE tournament_id='${room}' AND balance>0;
    UPDATE jingle.games SET roster=ARRAY[${members.map(id=>`'${id}'::uuid`).join(',')}] WHERE id='${game}';
    UPDATE jingle.tournaments SET current_game_id='${game}' WHERE id='${room}';`)
  const state=async(who=0)=>ok(await rpc<MyView>(clients[who],'get_state',{p_tournament_id:room}))
  const screen=async()=>ok(await rpc<TVView>(tv,'get_tv',{p_tournament_id:room,p_tv_invite:token}))
  const send=(name:string,fields:object,who=0,operation_id:string=randomUUID())=>
    rpc<Ack>(clients[who],name,{p_request:{tournament_id:room,game_id:game,operation_id,...fields}})
  const host=async(name:string,fields:object,operation?:string)=>
    send(name,{control_version:(await state()).control!.control_version,...fields},0,operation)
  const step=(action:string,fields={})=>host('casino_step',{action,...fields})
  const progress=(action:string,fields={})=>host('tournament_step',{action,...fields})
  const count=(who:number,total:number,count_version=0)=>send('submit_count',{total,count_version},who)
  const total=()=>Number(sql(`SELECT sum(balance) FROM jingle.players WHERE tournament_id='${room}'`))
  const history=async(who=0,player=who)=>ok(await rpc<HistoryItem[]>(clients[who],'get_history',
    {p_tournament_id:room,p_player_id:members[player]}))
  const ageResult=(seconds=6,settledGame=game)=>sql(`WITH stamp AS (SELECT statement_timestamp()-make_interval(secs=>${seconds}) AS at), aged AS (
    UPDATE jingle.games SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp
      WHERE id='${settledGame}' RETURNING 1) UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${room}';`)
  const tvTopic='jingle:tv:'+createHash('sha256').update(`jingle-tv:${hash}`).digest('hex')
  const collecting=()=>sql(`UPDATE jingle.games SET status='playing',started_at=now(),state=jsonb_build_object(
    'stage','collecting','opening',(SELECT jsonb_object_agg(id,balance) FROM jingle.players WHERE tournament_id='${room}'),
    'stacks',null,'shortage',true) WHERE id='${game}';
    INSERT INTO jingle.submissions(tournament_id,game_id,player_id,kind)
      SELECT '${room}','${game}',id,'count' FROM jingle.players WHERE tournament_id='${room}';`)
  return {room,game,next,members,state,screen,send,host,step,progress,count,total,history,ageResult,tvTopic,collecting}
}

function extendProgram(f:ReturnType<typeof fixture>) {
  const hockey=randomUUID(),blackjack=randomUUID(),bounce=randomUUID(),poker=randomUUID()
  sql(`INSERT INTO jingle.games(id,tournament_id,ordinal,code,status) VALUES
    ('${hockey}','${f.room}',5,'air_hockey','pending'),('${blackjack}','${f.room}',6,'blackjack','pending'),
    ('${bounce}','${f.room}',7,'bounce_pong','pending'),('${poker}','${f.room}',9,'holdem','pending');`)
  const throughSkips=async()=>{
    for(const game_id of [f.next,hockey]) {
      ok(await f.progress('introduce',{game_id}))
      ok(await f.progress('skip',{game_id}))
    }
    ok(await f.progress('introduce',{game_id:blackjack}))
  }
  return {blackjack,bounce,poker,throughSkips}
}

it.each([
  ['card_roulette','blackjack'],
  ['blackjack','bounce_pong'],
] as const)('identifies the %s result before restoring the %s introduction',async (settledCode,nextCode)=>{
  const f=fixture([50,50,50])
  const {blackjack,bounce}=extendProgram(f)
  const settled=settledCode==='card_roulette'?f.game:blackjack
  const cursor=nextCode==='blackjack'?blackjack:bounce
  const id=randomUUID()
  sql(`WITH stamp AS (SELECT statement_timestamp() AS at), saved AS (
    UPDATE jingle.games SET status='completed',started_at=stamp.at,completed_at=stamp.at,
      result=jsonb_build_object('id','${id}','outcome','{"type":"casino","closing":{}}'::jsonb,
        'confirmed_at',stamp.at,'before','[]'::jsonb,'after','[]'::jsonb,'awards','{}'::jsonb)
    FROM stamp WHERE id='${settled}' RETURNING 1), introduced AS (
    UPDATE jingle.games SET status='intro' WHERE id='${cursor}' RETURNING 1)
    UPDATE jingle.tournaments SET current_game_id='${cursor}',stage_at=stamp.at,
      last_result=jsonb_build_object('game_id','${settled}','duel_id',null,'result_id','${id}')
    FROM stamp,saved,introduced WHERE id='${f.room}';`)
  expect(await f.screen()).toMatchObject({game:settledCode,current:{scene:'result',outcome:'casino'},next:{scene:'standings'}})
  expect((await f.state()).game).toBe(nextCode)
  f.ageResult(12,settled)
  expect(await f.screen()).toMatchObject({game:nextCode,current:{scene:'intro',game:nextCode}})
})

it('keeps Blackjack skippable before issue, preserves the program order, and leaves poker out of casino writes',async()=>{
  const f=fixture([50,50,50])
  const {blackjack,bounce,poker,throughSkips}=extendProgram(f)
  ok(await f.progress('skip'))
  await throughSkips()
  expect((await f.screen()).current).toEqual({scene:'intro',game:'blackjack'})
  expect((await f.state()).control).toMatchObject({can_skip:true,casino_stage:null})
  ok(await f.progress('skip',{game_id:blackjack}))
  expect(await f.progress('issue_chips',{game_id:blackjack})).toEqual({ok:false,error:'wrong_phase'})
  expect(f.total()).toBe(150)
  ok(await f.progress('introduce',{game_id:bounce}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'bounce_pong'})
  // Synthetic later cursor: do not implement or simulate intervening games for this guard.
  sql(`UPDATE jingle.games SET status='intro' WHERE id='${poker}';
    UPDATE jingle.tournaments SET current_game_id='${poker}' WHERE id='${f.room}';`)
  expect(await f.progress('issue_chips',{game_id:poker})).toMatchObject({ok:false})
  expect(await f.step('play',{game_id:poker})).toMatchObject({ok:false})
  expect(await f.send('submit_count',{game_id:poker,total:50,count_version:0},1)).toMatchObject({ok:false})
  expect(f.total()).toBe(150)
})

it('protects an early Blackjack count after restoration and reverses only the confirmed ledger delta',async()=>{
  const f=fixture([50,50,50])
  const {blackjack}=extendProgram(f)
  sql(`UPDATE jingle.tournaments SET current_game_id='${blackjack}' WHERE id='${f.room}';
    UPDATE jingle.games SET status='playing',started_at=now(),state=jsonb_build_object('stage','playing',
      'opening',(SELECT jsonb_object_agg(id,balance) FROM jingle.players WHERE tournament_id='${f.room}'),
      'stacks',null,'shortage',true) WHERE id='${blackjack}';
    INSERT INTO jingle.submissions(tournament_id,game_id,player_id,kind)
    SELECT '${f.room}','${blackjack}',id,'count' FROM jingle.players WHERE tournament_id='${f.room}';`)
  ok(await f.host('manage_player',{action:'withdraw',game_id:undefined,player_id:f.members[1]}))
  ok(await f.step('collect_early',{game_id:blackjack,player_id:f.members[1],count_version:0,total:40}))
  ok(await f.host('manage_player',{action:'restore',game_id:undefined,player_id:f.members[1]}))
  ok(await f.step('collect',{game_id:blackjack}))
  expect(await f.send('submit_count',{game_id:blackjack,count_version:1,total:50},1)).toEqual({ok:false,error:'not_eligible'})
  expect((await f.state(1)).personal).toMatchObject({task:{kind:'count',value:40,editable:false}})
  ok(await f.send('submit_count',{game_id:blackjack,count_version:0,total:50},0))
  ok(await f.send('submit_count',{game_id:blackjack,count_version:0,total:50},2))
  ok(await f.step('review',{game_id:blackjack}))
  ok(await f.host('confirm_result',{game_id:blackjack,duel_id:null}))
  const result=(await f.state()).control!.undoable!.result_id
  expect((await f.history(1))[0]).toMatchObject({delta:-10,reason:'casino_close'})
  ok(await f.progress('undo_result',{game_id:undefined,result_id:result}))
  expect(f.total()).toBe(150)
  expect((await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[1])).toMatchObject({early:true,value:40,version:1})
  expect((await f.history(1))[0]).toMatchObject({delta:10,reason:'reversal'})
})

it('runs both casinos in order, charges only player stacks and reverses Blackjack without duplicating credits or early collection',async()=>{
  const f=fixture([50,50,50,0])
  const {blackjack,bounce,throughSkips}=extendProgram(f)
  ok(await f.progress('issue_chips'))
  ok(await f.step('play'))
  ok(await f.step('collect'))
  expect(f.total()).toBe(160)
  for(const row of (await f.state()).control!.count_sheet!) {
    ok(await f.step('correct',{player_id:row.player_id,count_version:0,total:row.player_id===f.members[3]?0:50}))
  }
  ok(await f.step('review'))
  ok(await f.host('confirm_result',{duel_id:null}))
  const roulette=(await f.state()).control!.undoable!.result_id
  expect(f.total()).toBe(150)
  f.ageResult()
  await throughSkips()
  expect((await f.state()).control).toMatchObject({can_skip:true,undoable:{result_id:roulette}})
  ok(await f.progress('undo_result',{game_id:undefined,result_id:roulette}))
  ok(await f.host('confirm_result',{duel_id:null}))
  expect((await f.state()).game_id).toBe(blackjack)
  expect(await f.screen()).toMatchObject({game:'card_roulette',current:{scene:'result',outcome:'casino'},
    next:{scene:'standings'}})
  expect(await f.progress('issue_chips',{game_id:blackjack})).toEqual({ok:false,error:'wrong_phase'})
  f.ageResult(12)
  expect((await f.screen()).current).toEqual({scene:'intro',game:'blackjack'})
  const correctedRoulette=(await f.state()).control!.undoable!.result_id
  const operation=randomUUID()
  const issue={action:'issue_chips',game_id:blackjack,control_version:(await f.state()).control!.control_version}
  expect(ok(await f.send('tournament_step',issue,0,operation)).duplicate).toBe(false)
  expect(ok(await f.send('tournament_step',issue,0,operation)).duplicate).toBe(true)
  const issued=(await f.state()).control!
  expect(issued).toMatchObject({casino_stage:'issued',can_skip:false,undoable:null,shortage:false})
  for(const row of issued.count_sheet!) {
    expect(Object.entries(issued.allocation![row.player_id]).reduce((sum,[d,n])=>sum+Number(d)*n,0)).toBe(row.opening)
  }
  expect(f.total()).toBe(160)
  expect(await f.progress('skip',{game_id:blackjack})).toEqual({ok:false,error:'wrong_phase'})
  expect(await f.progress('undo_result',{game_id:undefined,result_id:correctedRoulette})).toEqual({ok:false,error:'undo_closed'})
  ok(await f.step('play',{game_id:blackjack}))
  expect((await f.screen()).current).toEqual({scene:'casino',game:'blackjack',first_actor:null})
  ok(await f.host('manage_player',{game_id:undefined,action:'withdraw',player_id:f.members[2]}))
  expect(await f.step('collect_early',{game_id:blackjack,player_id:f.members[2],count_version:0,total:43})).toEqual({ok:false,error:'invalid_input'})
  ok(await f.step('collect_early',{game_id:blackjack,player_id:f.members[2],count_version:0,total:40}))
  expect(f.total()).toBe(160)
  ok(await f.step('collect',{game_id:blackjack}))
  ok(await f.send('submit_count',{game_id:blackjack,total:70,count_version:0}))
  ok(await f.send('submit_count',{game_id:blackjack,total:30,count_version:0},1))
  expect((await f.state(1)).personal).toMatchObject({balance:50,task:{kind:'count',value:30}})
  expect((await f.state(1)).control).toBeNull()
  expect(JSON.stringify(await f.screen())).not.toMatch(/count_sheet|closing|allocation|value|bank/)
  expect(await f.step('review',{game_id:blackjack})).toEqual({ok:false,error:'counts_incomplete'})
  ok(await f.step('correct',{game_id:blackjack,player_id:f.members[3],count_version:0,total:0}))
  ok(await f.step('review',{game_id:blackjack}))
  const confirmation={game_id:blackjack,duel_id:null,control_version:(await f.state()).control!.control_version}
  const confirmationId=randomUUID()
  const results=await Promise.all([f.send('confirm_result',confirmation,0,confirmationId),f.send('confirm_result',confirmation,0,confirmationId)])
  expect(results.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect(f.total()).toBe(140)
  expect(await f.history()).toMatchObject([{reason:'casino_close',delta:20,balance_after:70},{reason:'entry'}])
  expect(await f.screen()).toMatchObject({game:'blackjack',current:{scene:'result',outcome:'casino'},
    next:{scene:'standings'}})
  const result=(await f.state()).control!.undoable!.result_id
  f.ageResult(6,blackjack)
  expect((await f.screen()).current).toMatchObject({scene:'standings',rows:expect.arrayContaining([
    expect.objectContaining({player_id:f.members[0],balance:70,delta:20,rank:1}),
  ])})
  ok(await f.progress('finish',{game_id:undefined}))
  expect((await f.state()).phase).toBe('awards')
  ok(await f.progress('reopen',{game_id:undefined}))
  ok(await f.progress('introduce',{game_id:bounce}))
  ok(await f.progress('undo_result',{game_id:undefined,result_id:result}))
  expect(f.total()).toBe(160)
  expect((await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[2])).toMatchObject({value:40,early:true})
  ok(await f.step('resume_collection',{game_id:blackjack}))
  ok(await f.step('correct',{game_id:blackjack,player_id:f.members[0],count_version:1,total:65}))
  ok(await f.step('review',{game_id:blackjack}))
  ok(await f.host('confirm_result',{game_id:blackjack,duel_id:null}))
  expect(f.total()).toBe(135)
  expect((await f.state()).game_id).toBe(bounce)
  expect(await f.screen()).toMatchObject({game:'blackjack',current:{scene:'result',outcome:'casino'},
    next:{scene:'standings'}})
  f.ageResult(12,blackjack)
  expect((await f.screen()).current).toEqual({scene:'intro',game:'bounce_pong'})
  expect((await f.history(0,3)).filter(row=>row.reason==='casino_credit').map(row=>row.delta)).toEqual([10,10])
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}'
    AND p.balance<>(SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
})

it('rejects nonmultiples of five for every count writer and permits a real zero',async()=>{
  const f=fixture([80,50,50])
  f.collecting()
  expect(await f.send('submit_count',{action:'collect_early',total:65,count_version:0},1)).toEqual({ok:false,error:'invalid_input'})
  expect(await f.count(1,63)).toEqual({ok:false,error:'invalid_input'})
  expect(await f.step('correct',{player_id:f.members[1],count_version:0,total:63})).toEqual({ok:false,error:'invalid_input'})
  expect(await f.step('collect_early',{player_id:f.members[2],count_version:0,total:63})).toEqual({ok:false,error:'invalid_input'})
  ok(await f.count(1,0))
  expect((await f.state(1)).personal).toMatchObject({task:{kind:'count',value:0}})
  expect((await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[1])).toMatchObject({checked:false,early:false,corrected:false})
  expect((await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[2])?.value).toBeNull()
})

it('serializes count edits with collection marks and sends private Realtime hints',async()=>{
  const f=fixture([80,50,50])
  f.collecting()
  const events={host:[],author:[],other:[],screen:[]} as Record<string,unknown[]>
  const listen=(client:SupabaseClient,topic:string,key:string)=>client.channel(topic,{config:{private:true}})
    .on('broadcast',{event:'refresh'},msg=>events[key].push(msg.payload))
  const channels=[...['host','author','other'].map((key,i)=>listen(clients[i],`jingle:player:${f.room}:${actors[i]}`,key)),
    listen(tv,f.tvTopic,'screen')]
  try {
    await Promise.all(channels.map(ch=>new Promise<void>((resolve,reject)=>ch.subscribe(status=>{
      if(status==='SUBSCRIBED') resolve()
      if(status==='CHANNEL_ERROR'||status==='TIMED_OUT') reject(new Error(status))
    }))))
    const results=await Promise.all([f.count(1,65),f.count(1,60)])
    expect(results.filter(r=>r.ok)).toHaveLength(1)
    expect(results.find(r=>!r.ok)).toEqual({ok:false,error:'stale_state'})
    await vi.waitFor(()=>expect([events.host.length,events.author.length]).toEqual([1,1]))
    expect(events.other).toEqual([])
    expect(events.screen).toEqual([])
    expect(Object.keys(events.host[0] as object)).toEqual(['id'])
    expect(await f.send('casino_step',{action:'review',control_version:0},1)).toEqual({ok:false,error:'access_denied'})
    ok(await f.step('mark',{player_id:f.members[2],count_version:0,checked:true}))
    expect(await f.step('review')).toEqual({ok:false,error:'counts_incomplete'})
    expect((await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[2])).toMatchObject({checked:true,value:null})
    const version=(await f.state()).control!.control_version
    const changes=await Promise.all([f.send('casino_step',{action:'correct',player_id:f.members[0],total:85,count_version:0,control_version:version}),
      f.send('casino_step',{action:'correct',player_id:f.members[2],total:45,count_version:1,control_version:version})])
    expect(changes.every(reply=>reply.ok)).toBe(true)
    expect((await f.state()).control!.control_version).toBe(version)
  } finally {
    await Promise.all(channels.map((ch,i)=>(i===3?tv:clients[i]).removeChannel(ch)))
  }
},10000)

it('allocates exact 16 stacks against the shared inventory and warns for an impossible amount',async()=>{
  const f=fixture(Array(16).fill(150))
  ok(await f.progress('issue_chips'))
  const control=(await f.state()).control!
  expect(control).toMatchObject({casino_stage:'issued',shortage:false,can_skip:false})
  const used:Record<string,number>={}
  for(const stack of Object.values(control.allocation!)) {
    expect(Object.entries(stack).reduce((amount,[denom,count])=>amount+Number(denom)*count,0)).toBe(150)
    for(const [denom,count] of Object.entries(stack)) used[denom]=(used[denom]??0)+count
  }
  expect(Object.keys(control.allocation!)).toHaveLength(16)
  for(const [denom,count] of Object.entries({5:20,10:100,20:40,50:40,100:60,500:20,1000:20}))
    expect(used[denom]??0).toBeLessThanOrEqual(count)
  expect(await f.progress('skip')).toEqual({ok:false,error:'wrong_phase'})
  for(const balances of [[40000,50,50],[51,50,50]]) {
    const shortage=fixture(balances)
    ok(await shortage.progress('issue_chips'))
    expect((await shortage.state()).control).toMatchObject({shortage:true,allocation:null})
    expect(shortage.total()).toBe(balances.reduce((sum,v)=>sum+v,0))
  }
})

it('collects only private counts, accepts zero, and freezes an unchecked 1210 to 1200 settlement once',async()=>{
  const f=fixture([150,80,50,90,90,90,90,90,90,90,90,90,120])
  expect(f.total()).toBe(1210)
  ok(await f.progress('issue_chips'))
  expect(await f.count(1,65)).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.step('play'))
  expect((await f.screen()).current).toEqual({scene:'casino',game:'card_roulette',first_actor:null})
  ok(await f.step('collect'))
  expect(await f.step('review')).toEqual({ok:false,error:'counts_incomplete'})
  const before=(await f.state()).control!.control_version
  const edits=await Promise.all([f.count(1,60),f.count(2,0)])
  expect(edits.every(x=>x.ok)).toBe(true)
  expect((await f.state()).control!.control_version).toBe(before)
  expect((await f.state(1)).personal).toMatchObject({balance:80,task:{kind:'count',value:60,version:1}})
  expect((await f.state(2)).personal).toMatchObject({balance:50,task:{kind:'count',value:0}})
  expect((await f.state(2)).control).toBeNull()
  expect(JSON.stringify(await f.screen())).not.toMatch(/count_sheet|closing|allocation|value/)
  expect(await f.history(1)).toMatchObject([{reason:'entry',balance_after:80}])
  ok(await f.count(0,205))
  const counts=(await f.state()).control!.count_sheet!
  for(const row of counts.filter(row=>row.value===null||row.player_id===f.members[1]))
    ok(await f.step('correct',{player_id:row.player_id,count_version:row.version,total:row.player_id===f.members[1]?65:row.opening}))
  expect(await f.count(1,70,2)).toEqual({ok:false,error:'not_eligible'})
  ok(await f.step('review'))
  expect(f.total()).toBe(1210)
  expect((await f.state()).control!.count_sheet!.every(row=>!row.checked)).toBe(true)
  expect(await f.count(0,206,1)).toEqual({ok:false,error:'wrong_phase'})
  const guard=(await f.state()).control!.control_version
  const operation=randomUUID()
  const requests=await Promise.all([f.send('confirm_result',{duel_id:null,control_version:guard},0,operation),
    f.send('confirm_result',{duel_id:null,control_version:guard},0,operation)])
  expect(requests.map(reply=>ok(reply).duplicate).sort()).toEqual([false,true])
  expect(await f.send('confirm_result',{duel_id:null,control_version:guard+1},0,operation))
    .toEqual({ok:false,error:'operation_conflict'})
  expect(f.total()).toBe(1200)
  expect(sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${f.room}'
    AND p.balance<>(SELECT coalesce(sum(delta),0) FROM jingle.transactions t WHERE t.player_id=p.id);`)).toBe('0')
  expect((await f.screen()).current).toMatchObject({scene:'result',outcome:'casino'})
  expect(await f.history()).toMatchObject([{reason:'casino_close',delta:55,balance_after:205},{reason:'entry'}])
  expect(await f.progress('introduce',{game_id:f.next})).toEqual({ok:false,error:'wrong_phase'})
  f.ageResult()
  expect((await f.screen()).current.scene).toBe('standings')
  ok(await f.progress('introduce',{game_id:f.next}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'minesweeper'})
})

it('preserves the entry credit and early count across withdrawal, reopening and correction after the next intro',async()=>{
  const f=fixture([0,80,50])
  const initial=await f.state()
  const issue={action:'issue_chips',control_version:initial.control!.control_version}
  const operation=randomUUID()
  ok(await f.send('tournament_step',issue,0,operation))
  expect(ok(await f.send('tournament_step',issue,0,operation)).duplicate).toBe(true)
  expect(f.total()).toBe(140)
  ok(await f.step('play'))
  ok(await f.host('manage_player',{action:'withdraw',player_id:f.members[2],game_id:undefined}))
  ok(await f.step('collect_early',{player_id:f.members[2],count_version:0,total:40}))
  expect(f.total()).toBe(140)
  ok(await f.step('collect'))
  ok(await f.count(0,130))
  ok(await f.count(1,80))
  ok(await f.step('review'))
  ok(await f.step('resume_collection'))
  expect(await f.host('confirm_result',{duel_id:null})).toEqual({ok:false,error:'wrong_phase'})
  ok(await f.step('review'))
  ok(await f.host('confirm_result',{duel_id:null}))
  expect(f.total()).toBe(250)
  const result=(await f.state()).control!.undoable!.result_id
  f.ageResult()
  ok(await f.progress('introduce',{game_id:f.next}))
  ok(await f.progress('undo_result',{game_id:undefined,result_id:result}))
  expect(f.total()).toBe(140)
  expect((await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[2])).toMatchObject({value:40,early:true})
  ok(await f.step('resume_collection'))
  const row=(await f.state()).control!.count_sheet!.find(row=>row.player_id===f.members[0])!
  ok(await f.step('correct',{player_id:row.player_id,count_version:row.version,total:30}))
  ok(await f.step('review'))
  ok(await f.host('confirm_result',{duel_id:null}))
  expect((await f.state()).game_id).toBe(f.next)
  expect((await f.screen()).next?.scene).toBe('standings')
  expect(f.total()).toBe(150)
  expect((await f.history()).filter(entry=>entry.reason==='casino_credit')).toMatchObject([{delta:10}])
  f.ageResult(12)
  ok(await f.progress('skip',{game_id:f.next}))
  const revised=(await f.state()).control!.undoable!.result_id
  ok(await f.progress('undo_result',{game_id:undefined,result_id:revised}))
  ok(await f.host('confirm_result',{duel_id:null}))
  expect(await f.state()).toMatchObject({game_id:f.next,status:'skipped'})
  f.ageResult(12)
  expect((await f.screen()).current.scene).toBe('standings')
})
