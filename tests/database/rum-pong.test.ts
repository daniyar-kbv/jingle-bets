import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, expect, it, vi } from 'vitest'
import type { Ack, MyView, Reply, TVView, Writes } from '../../src/contracts'

const endpoint = 'http://127.0.0.1:54821'
const env = { ...process.env, DOCKER_HOST: `unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`, DOCKER_CONTEXT: '' }
const avatars = ['penguin','fox','lion','cat','deer','owl','raccoon','hare','bear','panda','wolf','squirrel','walrus']
const codes = ['rum_pong','internal_timer','card_roulette','minesweeper','air_hockey','blackjack','bounce_pong','memory','holdem']
let anonKey: string
let host: SupabaseClient
let guest: SupabaseClient
let tv: SupabaseClient
let hostId: string
let guestId: string

function sql(statement: string) {
  return execFileSync('docker', ['exec', '-i', 'supabase_db_jingle-bets-stage1',
    'psql', '-XAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
  { env, input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}

async function call<T>(client: SupabaseClient, rpc: string, args: object) {
  const { data, error } = await client.rpc(rpc, args)
  expect(error?.message).toBeUndefined()
  return data as Reply<T>
}

function value<T>(reply: Reply<T>): T {
  if (!reply.ok) throw new Error(reply.error)
  return reply.data
}

beforeAll(async () => {
  const local = JSON.parse(execFileSync('./node_modules/.bin/supabase', ['status', '-o', 'json'],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  if (local.API_URL !== endpoint) throw new Error('Expected isolated local API')
  anonKey = local.ANON_KEY
  const client = () => createClient(endpoint, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  host = client()
  guest = client()
  tv = client()
  const [admin, participant] = await Promise.all([host.auth.signInAnonymously(), guest.auth.signInAnonymously()])
  hostId = admin.data.user!.id
  guestId = participant.data.user!.id
})

function fixture() {
  const room = randomUUID()
  const token = randomUUID()
  const games = codes.map(() => randomUUID())
  sql(`
    INSERT INTO jingle.tournaments(id,kind,tv_invite_hash)
    VALUES ('${room}','test','${createHash('sha256').update(token).digest('hex')}');
    INSERT INTO jingle.games(id,tournament_id,ordinal,code)
    VALUES ${codes.map((code,i)=>`('${games[i]}','${room}',${i+1},'${code}')`).join(',')};
    WITH identities AS (
      INSERT INTO auth.users(id,is_anonymous) SELECT gen_random_uuid(),true FROM generate_series(1,11) RETURNING id
    ), actors AS (
      SELECT id, row_number() OVER () + 2 AS idx FROM identities
      UNION ALL SELECT '${hostId}'::uuid,1 UNION ALL SELECT '${guestId}'::uuid,2
    ), roster AS (
      INSERT INTO jingle.players(tournament_id,auth_user_id,nickname,avatar_key,role,status,balance)
      SELECT '${room}',id,'Игрок '||idx,(ARRAY[${avatars.map(a=>`'${a}'`).join(',')}])[idx],
        CASE WHEN idx=1 THEN 'organizer' ELSE 'player' END,'active',50 FROM actors RETURNING id
    ) INSERT INTO jingle.transactions(tournament_id,player_id,operation_id,reason,delta,balance_after)
      SELECT '${room}',id,gen_random_uuid(),'entry',50,50 FROM roster;
  `)
  const state = async (client=host) => value(await call<MyView>(client,'get_state',{p_tournament_id:room}))
  const screen = async () => value(await call<TVView>(tv,'get_tv',{p_tournament_id:room,p_tv_invite:token}))
  const action = async <K extends 'tournament_step'|'score_team'|'confirm_result'|'manage_player'|'duel_step'|'casino_step'|'award_step'>(
    rpc: K, request: Omit<Writes[K],'tournament_id'|'operation_id'|'control_version'> | object,
  ) => call<Ack>(host,rpc,{p_request:{tournament_id:room,operation_id:randomUUID(),
    control_version:(await state()).control!.control_version,...request}})
  const step = (actionName: string, args = {}) => action('tournament_step',{action:actionName,...args})
  const score = (fields: object) => action('score_team',{game_id:games[0],...fields})
  const confirm = () => action('confirm_result',{game_id:games[0],duel_id:null})
  const total = () => Number(sql(`SELECT SUM(balance) FROM jingle.players WHERE tournament_id='${room}'`))
  const ledger = () => sql(`SELECT count(*) FROM jingle.players p WHERE p.tournament_id='${room}' AND
    p.balance <> (SELECT coalesce(sum(t.delta),0) FROM jingle.transactions t WHERE t.player_id=p.id)`)
  // Post-opening scenarios should have a margin past the six-second playback boundary.
  const elapseOpening = () => sql(`UPDATE jingle.tournaments SET stage_at=stage_at-interval '8 seconds' WHERE id='${room}'`)
  const tokenHash = createHash('sha256').update(token).digest('hex')
  const channelName = 'jingle:tv:' + createHash('sha256').update(`jingle-tv:${tokenHash}`).digest('hex')
  return {room,games,state,screen,action,step,score,confirm,total,ledger,elapseOpening,channelName}
}

it('plays the opening, keeps the draw frozen, pays 650 → 930 once and waits for manual advance', async () => {
  const f = fixture()
  expect(f.total()).toBe(650)
  const request = { tournament_id:f.room, operation_id:randomUUID(), control_version:(await f.state()).control!.control_version, action:'start' }
  expect(await call<Ack>(guest,'tournament_step',{p_request:request})).toEqual({ok:false,error:'access_denied'})
  expect((await tv.rpc('tournament_step',{p_request:request})).error).toBeTruthy()
  value(await call<Ack>(host,'tournament_step',{p_request:request}))
  expect((await f.screen()).current).toEqual({scene:'opening',count:13})
  expect((await f.screen()).next).toEqual({scene:'intro',game:'rum_pong'})
  expect(await f.step('start_team',{game_id:f.games[0]})).toMatchObject({ok:false})
  f.elapseOpening()
  expect((await f.screen()).current).toEqual({scene:'intro',game:'rum_pong'})
  value(await f.step('start_team',{game_id:f.games[0]}))
  expect(await f.step('skip',{game_id:f.games[0]})).toMatchObject({ok:false})
  const setup = (await f.state()).control!.scoring!
  expect([setup.teams.A.length,setup.teams.B.length].sort()).toEqual([6,7])
  expect(new Set([...setup.teams.A,...setup.teams.B]).size).toBe(13)
  expect(['A','B']).toContain(setup.starts)
  const winner = setup.teams.A.length === 7 ? 'A' : 'B'
  value(await f.score({action:'rum_result',winner}))
  expect((await f.screen()).current.scene).toBe('teams')
  expect(f.total()).toBe(650)
  const confirmation = {tournament_id:f.room, operation_id:randomUUID(),
    control_version:(await f.state()).control!.control_version, game_id:f.games[0],duel_id:null}
  const results = await Promise.all([confirmation,{...confirmation,operation_id:randomUUID()}].map(p_request=>
    call<Ack>(host,'confirm_result',{p_request})))
  expect(results.filter(r=>r.ok)).toHaveLength(1)
  const accepted = results.find(r=>r.ok)!
  expect(value(await call<Ack>(host,'confirm_result',{p_request:{...confirmation,operation_id:value(accepted).operation_id}})).duplicate).toBe(true)
  expect((await f.screen()).current).toMatchObject({scene:'result',winning_team:winner,awards:expect.arrayContaining([{player:expect.anything(),delta:40}])})
  expect(f.total()).toBe(930)
  expect(f.ledger()).toBe('0')
  expect((await f.state(guest)).control).toBeNull()
  expect(await f.step('introduce',{game_id:f.games[1]})).toMatchObject({ok:false})
  await vi.waitFor(async()=>expect((await f.screen()).current.scene).toBe('standings'),{timeout:6200,interval:250})
  const rows = (await f.screen()).current
  expect(rows.scene === 'standings' && rows.rows.map(r=>r.rank)).toEqual([
    ...Array(7).fill(1), ...Array(6).fill(2),
  ])
  expect(rows.scene === 'standings' && rows.rows.every(r=>r.rank_gain === null && r.delta === r.balance - 50)).toBe(true)
  expect((await f.state()).game_id).toBe(f.games[0])
  const hints: unknown[] = []
  const channel = tv.channel(f.channelName,{config:{private:true}}).on('broadcast',{event:'refresh'},event=>hints.push(event.payload))
  try {
    await new Promise<void>((resolve,reject)=>channel.subscribe(status=>{
      if (status==='SUBSCRIBED') resolve()
      if (status==='CHANNEL_ERROR' || status==='TIMED_OUT') reject(new Error(status))
    }))
    value(await f.action('manage_player',{player_id:setup.teams.A[0],action:'withdraw'}))
    await vi.waitFor(()=>expect(hints).toHaveLength(1),{timeout:3000})
    const table = (await f.screen()).current
    expect(table.scene === 'standings' && table.rows.map(row=>row.id)).not.toContain(setup.teams.A[0])
    value(await f.action('manage_player',{player_id:setup.teams.A[0],action:'restore'}))
    await vi.waitFor(()=>expect(hints).toHaveLength(2),{timeout:3000})
    const late = createClient(endpoint,anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
    await late.auth.signInAnonymously()
    value(await call<Ack>(late,'join_tournament',{p_request:{
      tournament_id:f.room,operation_id:randomUUID(),nickname:'Поздний гость таблицы',avatar_key:'tiger',
    }}))
    const applicant = (await f.state()).control!.roster.find(p=>p.status==='pending')!
    value(await f.action('manage_player',{player_id:applicant.id,action:'approve'}))
    await vi.waitFor(()=>expect(hints).toHaveLength(3),{timeout:3000})
    expect(hints).toEqual(Array.from({length:3},()=>({id:expect.stringMatching(/^[0-9a-f-]{36}$/)})))
  } finally {
    await tv.removeChannel(channel)
  }
  value(await f.step('introduce',{game_id:f.games[1]}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'internal_timer'})
},15000)

it('retains admissions and departures, reverses only the target settlement, and preserves a skipped cursor', async () => {
  const f = fixture()
  value(await f.step('start'))
  f.elapseOpening()
  const late = createClient(endpoint,anonKey,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  await late.auth.signInAnonymously()
  value(await call<Ack>(late,'join_tournament',{p_request:{tournament_id:f.room,operation_id:randomUUID(),nickname:'Поздний гость',avatar_key:'tiger'}}))
  const request = (await f.state()).control!.roster.find(p=>p.status==='pending')!
  value(await f.action('manage_player',{player_id:request.id,action:'approve'}))
  value(await f.step('start_team',{game_id:f.games[0]}))
  const setup = (await f.state()).control!.scoring!
  expect([...setup.teams.A,...setup.teams.B]).not.toContain(request.id)
  const awarded = setup.teams.A[0]
  const excluded = setup.teams.B[0]
  value(await f.action('manage_player',{player_id:awarded,action:'withdraw'}))
  value(await f.score({action:'rum_result',winner:'draw'}))
  value(await f.score({action:'set_exclusions',excluded:[excluded]}))
  value(await f.score({action:'undo_step'}))
  expect((await f.state()).control!.draft).toEqual({type:'team',winner:'draw',excluded:[]})
  value(await f.score({action:'undo_step'}))
  expect(await f.state()).toMatchObject({
    status:'playing',control:{draft:null,review_ready:false,can_undo_step:false,scoring:setup},
  })
  expect(await f.confirm()).toEqual({ok:false,error:'wrong_phase'})
  expect(f.total()).toBe(700)
  value(await f.score({action:'rum_result',winner:'draw'}))
  value(await f.score({action:'set_exclusions',excluded:[excluded]}))
  value(await f.confirm())
  expect(f.total()).toBe(940)
  expect((await f.state()).control!.roster.find(p=>p.id===awarded)).toMatchObject({status:'withdrawn',visible_balance:70})
  const first = (await f.state()).control!.undoable!.result_id
  await vi.waitFor(async()=>expect((await f.screen()).current.scene).toBe('standings'),{timeout:6200,interval:250})
  value(await f.step('introduce',{game_id:f.games[1]}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'internal_timer'})
  const nextRoster = () => sql(`SELECT roster FROM jingle.games WHERE tournament_id='${f.room}' AND id='${f.games[1]}'`)
  const introducedRoster = nextRoster()
  value(await f.step('show_rules'))
  value(await f.step('undo_result',{result_id:first}))
  expect((await f.screen()).rules_until).toBeNull()
  expect(f.total()).toBe(700)
  expect((await f.state()).control!.scoring).toEqual(setup)
  expect((await f.state()).control!.draft).toEqual({type:'team',winner:'draw',excluded:[excluded]})
  expect((await f.state()).control!.roster.find(p=>p.id===request.id)).toMatchObject({status:'active',visible_balance:50})
  value(await f.score({action:'rum_result',winner:'A'}))
  value(await f.confirm())
  expect(f.total()).toBe(700+setup.teams.A.length*40)
  expect((await f.state()).status).toBe('intro')
  expect((await f.state()).game_id).toBe(f.games[1])
  expect(nextRoster()).toBe(introducedRoster)
  const corrected = (await f.state()).control!.undoable!.result_id
  expect(corrected).not.toBe(first)
  expect(await f.step('undo_result',{result_id:first})).toMatchObject({ok:false})
  expect((await f.screen()).current.scene).toBe('result')
  await vi.waitFor(async()=>expect((await f.screen()).current).toEqual({scene:'intro',game:'internal_timer'}),
    {timeout:11200,interval:250})
  value(await f.step('skip',{game_id:f.games[1]}))
  value(await f.step('undo_result',{result_id:corrected}))
  value(await f.confirm())
  expect((await f.state()).status).toBe('skipped')
  expect(nextRoster()).toBe(introducedRoster)
  expect(f.ledger()).toBe('0')
},23000)

it.each(['queued','betting_open','locked'] as const)('corrects Rum Pong and keeps the intended timer cursor after %s', async phase => {
  const f=fixture()
  const [,timer]=f.games
  value(await f.step('start'))
  f.elapseOpening()
  value(await f.step('start_team',{game_id:f.games[0]}))
  value(await f.score({action:'rum_result',winner:'A'}))
  value(await f.confirm())
  const result=(await f.state()).control!.undoable!.result_id
  sql(`WITH time AS (SELECT statement_timestamp()-interval '6 seconds' AS at), aged AS (
    UPDATE jingle.games SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(time.at)) FROM time
    WHERE id='${f.games[0]}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=time.at FROM time,aged WHERE id='${f.room}';`)
  value(await f.step('introduce',{game_id:timer}))
  value(await f.step('show_schedule',{game_id:timer}))
  const initial=(await f.state()).control!
  const duel=initial.next_duel_id!
  if (phase==='queued') {
    sql(`UPDATE jingle.duels SET available_ids=assigned_ids[1:1] WHERE id='${duel}';`)
  }
  value(await f.action('duel_step',{action:'advance',game_id:timer,duel_id:duel}))
  if(phase==='locked') value(await f.action('duel_step',{action:'close_bets',game_id:timer,duel_id:duel}))
  expect((await f.state()).control!.duel_status).toBe(phase)
  value(await f.step('undo_result',{result_id:result}))
  value(await f.score({action:'rum_result',winner:'B'}))
  value(await f.confirm())
  expect(await f.state()).toMatchObject({game_id:timer,duel_id:duel,
    control:{duel_status:phase==='queued'?'queued':'betting_open',schedule:initial.schedule}})
  expect((await f.screen()).current.scene).toBe('result')
  expect((await f.screen()).next?.scene).toBe('standings')
  if (phase!=='queued') {
    const newcomer = createClient(endpoint,anonKey,{auth:{persistSession:false,autoRefreshToken:false}})
    await newcomer.auth.signInAnonymously()
    value(await call<Ack>(newcomer,'join_tournament',{p_request:{tournament_id:f.room,operation_id:randomUUID(),
      nickname:'Зритель коррекции',avatar_key:'tiger'}}))
    const late=(await f.state()).control!.roster.find(p=>p.status==='pending')!
    value(await f.action('manage_player',{action:'approve',player_id:late.id}))
    const {personal}=await f.state(newcomer)
    if(personal.screen!=='playing'||personal.task.kind!=='bet') throw new Error('Expected reopened betting')
    expect(personal.task).toMatchObject({duel_id:duel,window_no:2,editable:true,ticket:null})
    value(await call<Ack>(newcomer,'write_bet',{p_request:{tournament_id:f.room,operation_id:randomUUID(),action:'set',
      duel_id:duel,window_no:2,bet_version:0,pick_id:personal.task.choices[0].id,stake:20}}))
    expect((await f.state(newcomer)).personal).toMatchObject({balance:30})
    expect((await f.state()).control!.roster.find(p=>p.id===late.id)?.visible_balance).toBe(50)
    expect((await f.screen()).current.scene).toBe('result')
    expect((await f.screen()).next).toMatchObject({scene:'standings',rows:expect.arrayContaining([
      expect.objectContaining({player_id:late.id,balance:50}),
    ])})
  }
})

it('skips the first introduction without a draw or any award', async () => {
  const f = fixture()
  value(await f.step('start'))
  f.elapseOpening()
  value(await f.step('show_rules'))
  expect((await f.screen()).current).toEqual({scene:'rules',game:'rum_pong'})
  value(await f.step('skip',{game_id:f.games[0]}))
  expect((await f.screen()).rules_until).toBeNull()
  expect((await f.state()).status).toBe('skipped')
  expect((await f.state()).control!.undoable).toBeNull()
  expect(f.total()).toBe(650)
  expect(await f.confirm()).toMatchObject({ok:false})
  value(await f.step('introduce',{game_id:f.games[1]}))
  expect((await f.screen()).current).toEqual({scene:'intro',game:'internal_timer'})
})

it('completes block one and an early ceremony for thirteen players through the normal RPCs',async()=>{
  const f=fixture()
  const [rum,timer,casino]=f.games
  const ageResult=(table:'games'|'duels',id:string)=>sql(`WITH stamp AS (SELECT now()-interval '12 seconds' AS at), aged AS (
    UPDATE jingle.${table} SET result=jsonb_set(result,'{confirmed_at}',to_jsonb(stamp.at)) FROM stamp WHERE id='${id}' RETURNING 1)
    UPDATE jingle.tournaments SET stage_at=stamp.at FROM stamp,aged WHERE id='${f.room}';`)
  value(await f.step('start'))
  f.elapseOpening()
  value(await f.step('start_team',{game_id:rum}))
  value(await f.score({action:'rum_result',winner:'A'}))
  value(await f.confirm())
  expect(f.total()).toBe(930)
  ageResult('games',rum)
  value(await f.step('introduce',{game_id:timer}))
  value(await f.step('show_schedule',{game_id:timer}))
  const order=(await f.state()).control!.schedule
  expect(order.map(group=>group.length).sort()).toEqual([2,2,2,2,2,3])
  expect((await f.state()).control!.can_finish).toBe(true)
  for(const [index,group] of order.entries()) {
    const duel_id=(await f.state()).control!.next_duel_id!
    value(await f.action('duel_step',{game_id:timer,duel_id,action:'availability',available_ids:[group[0]],confirm_no_play:true}))
    ageResult('duels',duel_id)
    if(index===0) expect(await f.step('finish')).toEqual({ok:false,error:'wrong_phase'})
  }
  expect(f.total()).toBe(1170)
  value(await f.step('introduce',{game_id:casino}))
  value(await f.step('issue_chips',{game_id:casino}))
  value(await f.action('casino_step',{game_id:casino,action:'play'}))
  value(await f.action('casino_step',{game_id:casino,action:'collect'}))
  const collection=(await f.state()).control!
  const sheet=collection.count_sheet!
  const closing=[190,160,130,...Array(8).fill(70),60,60]
  for(const row of sheet) {
    const member=collection.roster.find(player=>player.id===row.player_id)!
    const index=Number(member.nickname.split(' ').at(-1))-1
    value(await f.action('casino_step',{game_id:casino,action:'correct',player_id:row.player_id,count_version:row.version,total:closing[index]}))
  }
  value(await f.action('casino_step',{game_id:casino,action:'review'}))
  value(await f.action('confirm_result',{game_id:casino,duel_id:null}))
  expect(f.total()).toBe(1160)
  expect(f.ledger()).toBe('0')
  ageResult('games',casino)
  const postings=sql(`SELECT count(*) FROM jingle.transactions WHERE tournament_id='${f.room}';`)
  value(await f.step('finish'))
  expect((await f.screen()).current).toEqual({scene:'awards',step:'ready',revealed:[]})
  for(const place of [3,2,1]) {
    value(await f.action('award_step',{action:'reveal',place}))
    sql(`UPDATE jingle.tournaments SET finish_state=jsonb_set(finish_state,'{entered_at}',to_jsonb(now()-interval '30 seconds'))
      WHERE id='${f.room}';`)
  }
  expect((await f.screen()).current).toMatchObject({scene:'awards',step:'podium'})
  value(await f.action('award_step',{action:'publish'}))
  const table=(await f.screen()).current
  expect(table).toMatchObject({scene:'standings',rows:closing.map((balance,i)=>expect.objectContaining({
    balance,rank:i<3?i+1:i<11?4:5,
  }))})
  expect((await f.state(guest)).personal).toMatchObject({screen:'finished',rank:2,balance:160})
  expect(sql(`SELECT count(*) FROM jingle.transactions WHERE tournament_id='${f.room}';`)).toBe(postings)
  expect(f.ledger()).toBe('0')
},15000)
