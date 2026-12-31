import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const endpoint = 'http://127.0.0.1:54821'
const socket = `unix://${homedir()}/.colima/jingle-bets-stage1/docker.sock`
const dockerEnv = { ...process.env, DOCKER_HOST: socket, DOCKER_CONTEXT: '' }
const run = randomUUID()
const otherRun = randomUUID()
const hostInvite = randomUUID()
const tvInvite = randomUUID()
const otherTvInvite = randomUUID()
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const tvTopic = (invite: string) => `jingle:tv:${digest(`jingle-tv:${digest(invite)}`)}`
const command = (fields: object, tournament_id = run) => ({
  tournament_id, operation_id: randomUUID(), ...fields,
})
const face = (nickname: string, avatar_key: string) => ({ nickname, avatar_key })
const clients: SupabaseClient[] = []
const avatars = [
  'penguin', 'fox', 'lion', 'cat', 'deer', 'owl', 'raccoon', 'hare', 'bear', 'panda',
  'wolf', 'squirrel', 'walrus', 'flamingo', 'bulldog', 'mouse', 'tiger', 'giraffe', 'crocodile', 'monkey',
]
let anonKey: string
let host: SupabaseClient
let player: SupabaseClient
let registeredId: string

function sql(statement: string) {
  return execFileSync('docker', [
    'exec', '-i', 'supabase_db_jingle-bets-stage1',
    'psql', '-XAt', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
  ], { env: dockerEnv, input: statement, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
}

function client(accessToken?: string) {
  const instance = createClient(endpoint, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    ...(accessToken ? { accessToken: async () => accessToken } : {}),
  })
  clients.push(instance)
  return instance
}

async function playerSession() {
  const instance = client()
  const { data, error } = await instance.auth.signInAnonymously()
  expect(error?.message).toBeUndefined()
  expect(data.user?.is_anonymous).toBe(true)
  return instance
}

async function rpc(c: SupabaseClient, name: string, args: object) {
  const { data, error } = await c.rpc(name, args)
  expect(error?.message).toBeUndefined()
  return data
}

function write(c: SupabaseClient, name: string, p_request: object) {
  return rpc(c, name, { p_request })
}

function state(c: SupabaseClient, tournament = run) {
  return rpc(c, 'get_state', { p_tournament_id: tournament })
}

function history(c: SupabaseClient, playerId: string, tournament = run) {
  return rpc(c, 'get_history', { p_tournament_id: tournament, p_player_id: playerId })
}

function tv(c: SupabaseClient, invite = tvInvite, tournament = run) {
  return rpc(c, 'get_tv', { p_tournament_id: tournament, p_tv_invite: invite })
}

beforeAll(() => {
  const output = execFileSync('./node_modules/.bin/supabase', ['status', '-o', 'json'], {
    env: dockerEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
  const { API_URL, ANON_KEY } = JSON.parse(output)
  if (API_URL !== endpoint) throw new Error('Expected the dedicated local Jingle Bets API')
  anonKey = ANON_KEY
  if (!anonKey) throw new Error('Missing the local anonymous key')
})

afterAll(async () => {
  await Promise.all(clients.map(c => c.removeAllChannels()))
})

it('exposes the scoped get_state RPC and rejects an unknown tournament', async () => {
  const user = await playerSession()
  expect(await state(user)).toEqual({ ok: false, error: 'access_denied' })
})

describe('isolated registration, ownership and history', () => {
  beforeAll(() => {
    sql(`
      INSERT INTO jingle.tournaments (id, kind, host_invite_hash, tv_invite_hash)
      VALUES ('${run}', 'test', '${digest(hostInvite)}', '${digest(tvInvite)}'),
             ('${otherRun}', 'live', NULL, '${digest(otherTvInvite)}');
      INSERT INTO jingle.games (tournament_id, ordinal, code)
      SELECT tournament_id, ordinal, code
      FROM unnest(ARRAY['${run}', '${otherRun}']::uuid[]) tournament(tournament_id)
      CROSS JOIN unnest(ARRAY[
        'rum_pong', 'internal_timer', 'card_roulette', 'minesweeper', 'air_hockey',
        'blackjack', 'bounce_pong', 'memory', 'holdem'
      ]) WITH ORDINALITY program(code, ordinal);
    `)
  })

  it('keeps seven private tables and exposes only the RPCs for the implemented stages', () => {
    expect(sql("SELECT count(*) FROM information_schema.tables WHERE table_schema = 'jingle'")).toBe('7')
    expect(sql("SELECT count(*) FROM information_schema.columns WHERE table_schema = 'jingle'")).toBe('96')
    expect(sql("SELECT string_agg(proname, ',' ORDER BY proname) FROM pg_proc WHERE pronamespace = 'public'::regnamespace"))
      .toBe('award_step,casino_step,confirm_result,duel_step,edit_profile,get_history,get_state,get_tv,join_tournament,manage_player,recover_access,score_team,submit_count,submit_timer,tournament_step,write_bet')
    expect(sql("SELECT has_function_privilege('anon','public.award_step(jsonb)','execute')")).toBe('f')
    expect(sql("SELECT has_function_privilege('anon','public.submit_count(jsonb)','execute') OR has_function_privilege('anon','public.casino_step(jsonb)','execute')"))
      .toBe('f')
  })

  it('registers one organizer, gives one opening credit and reuses the original identity', async () => {
    host = await playerSession()
    player = await playerSession()
    const guest = client()
    const inviteRequest = command({ ...face('Организатор', 'penguin'), host_invite: hostInvite })
    expect(await write(host, 'join_tournament', inviteRequest)).toMatchObject({ ok: true, data: { duplicate: false } })
    expect(await write(host, 'join_tournament', inviteRequest)).toMatchObject({ ok: true, data: { duplicate: true } })
    expect(await write(host, 'join_tournament', { ...inviteRequest, nickname: 'Другое имя' }))
      .toEqual({ ok: false, error: 'operation_conflict' })
    expect(await write(player, 'join_tournament', command({ ...face('Игрок', 'fox'), host_invite: hostInvite })))
      .toEqual({ ok: false, error: 'access_denied' })
    expect(await write(player, 'join_tournament', command({ ...face('Игрок', 'fox'), role: 'organizer' })))
      .toEqual({ ok: false, error: 'invalid_input' })
    expect(await write(player, 'join_tournament', command(face('Игрок', 'fox')))).toMatchObject({ ok: true })
    const original = await state(player)
    const { data: { session } } = await player.auth.getSession()
    expect(session?.access_token).toBeTruthy()
    expect(await state(client(session!.access_token))).toEqual(original)
    expect(original.data).toMatchObject({ personal: { screen: 'lobby', balance: 50 }, control: null })
    registeredId = original.data.personal.me.id
    expect(await history(player, registeredId)).toMatchObject({ ok: true, data: [{ seq: 1, delta: 50, balance_after: 50 }] })
    const hostState = await state(host)
    expect(hostState.data.control.roster).toHaveLength(2)
    expect(JSON.stringify(hostState)).not.toMatch(/auth_user_id|invite|receipts/i)
    expect(await tv(guest)).toMatchObject({
      ok: true, data: { current: { scene: 'lobby', players: expect.arrayContaining([
        { id: registeredId, nickname: 'Игрок', avatar_key: 'fox' },
      ]), registration_url: `/?tournament=${run}` } },
    })
  })

  it('isolates the runs, rejects TV writes and denies direct private reads', async () => {
    expect(await state(player, otherRun)).toMatchObject({
      ok: true, data: { control: null, personal: { screen: 'join', taken_avatars: [] } },
    })
    expect(await tv(client(), tvInvite, otherRun)).toEqual({ ok: false, error: 'access_denied' })
    expect(await tv(client(), otherTvInvite, otherRun)).toMatchObject({ ok: true })
    expect((await client().rpc('join_tournament', { p_request: command(face('ТВ', 'lion')) })).error).toBeTruthy()
    expect((await player.schema('jingle').from('players').select('*')).error).toBeTruthy()
    expect((await player.from('players').select('*')).error).toBeTruthy()
    expect(await history(client((await host.auth.getSession()).data.session!.access_token), registeredId, otherRun))
      .toEqual({ ok: false, error: 'access_denied' })
    const owner = (await state(host)).data.personal.me.id
    expect(await history(player, owner)).toEqual({ ok: false, error: 'access_denied' })
    expect(await write(player, 'manage_player', command({ control_version: 0, player_id: owner, action: 'remove' })))
      .toEqual({ ok: false, error: 'access_denied' })
  })

  it('publishes only an opaque refresh hint to authorized and scoped Realtime audiences', async () => {
    const unauthorized = client()
    const wrong = unauthorized.channel(tvTopic(otherTvInvite) + ':wrong', { config: { private: true } })
      .on('broadcast', { event: 'refresh' }, () => undefined)
    await expect(new Promise((resolve, reject) => wrong.subscribe(status => {
      if (status === 'SUBSCRIBED') reject(new Error('Invalid TV channel subscribed'))
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') resolve(status)
    }))).resolves.toBe('CHANNEL_ERROR')

    const television = client()
    const listener = television.channel(tvTopic(tvInvite), { config: { private: true } })
    let gotHint!: (value: unknown) => void
    const hint = new Promise(resolve => { gotHint = resolve })
    listener.on('broadcast', { event: 'refresh' }, message => gotHint(message.payload))
    await new Promise<void>((resolve, reject) => listener.subscribe(status => {
      if (status === 'SUBSCRIBED') resolve()
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(new Error(status))
    }))
    const edit = command({ ...face('Игрок после правки', 'fox'), profile_version: 0 })
    expect(await write(player, 'edit_profile', edit)).toMatchObject({ ok: true })
    expect(await Promise.race([hint, new Promise(resolve => setTimeout(() => resolve(null), 4000))]))
      .toEqual({ id: expect.stringMatching(/^[0-9a-f-]{36}$/) })
    expect(await tv(television)).toMatchObject({ data: { current: {
      players: expect.arrayContaining([expect.objectContaining({ nickname: 'Игрок после правки' })]),
    } } })
  }, 15_000)

  it('races normalized Cyrillic names and claimed avatars, with one success per conflict', async () => {
    const people = await Promise.all(Array.from({ length: 4 }, () => playerSession()))
    const sameName = await Promise.all([
      write(people[0], 'join_tournament', command(face('  Снеговик  ', 'lion'))),
      write(people[1], 'join_tournament', command(face('сНЕГОВИК', 'cat'))),
    ])
    expect(sameName.filter(reply => reply.ok)).toHaveLength(1)
    expect(sameName.find(reply => !reply.ok).error).toBe('name_taken')
    const sameAvatar = await Promise.all([
      write(people[2], 'join_tournament', command(face('Имя один', 'deer'))),
      write(people[3], 'join_tournament', command(face('Имя два', 'deer'))),
    ])
    expect(sameAvatar.filter(reply => reply.ok)).toHaveLength(1)
    expect(sameAvatar.find(reply => !reply.ok).error).toBe('avatar_taken')
  })

  it('checks profile versions, protects the organizer and releases removed entries', async () => {
    expect(await write(player, 'edit_profile', command({ ...face('Новое имя', 'fox'), profile_version: 0 })))
      .toEqual({ ok: false, error: 'stale_state' })
    const view = (await state(host)).data
    const hostRequest = (id: string) => command({
      player_id: id, control_version: view.control.control_version, action: 'remove',
    })
    expect(await write(host, 'manage_player', hostRequest(view.personal.me.id)))
      .toEqual({ ok: false, error: 'not_eligible' })
    expect(await write(host, 'manage_player', hostRequest(registeredId))).toMatchObject({ ok: true })
    expect(await state(player)).toMatchObject({ data: { personal: { screen: 'join' } } })
    expect(sql(`SELECT count(*) FROM jingle.transactions WHERE player_id = '${registeredId}'`)).toBe('0')
    expect(await write(player, 'join_tournament', command(face('Игрок после правки', 'fox'))))
      .toMatchObject({ ok: true })
    registeredId = (await state(player)).data.personal.me.id
  })

  it('shows 16 synthetic active players with their complete Cyrillic names on TV', async () => {
    const { data: { current: { players } } } = await tv(client())
    const unused = avatars.filter(key => !players.some((p: { avatar_key: string }) => p.avatar_key === key))
    const names = Array.from({ length: 16 - players.length }, (_, index) => `Длинное новогоднее имя игрока ${index + 1}`)
    const sessions = await Promise.all(names.map(() => playerSession()))
    const replies = await Promise.all(sessions.map((person, index) =>
      write(person, 'join_tournament', command(face(names[index], unused[index]))),
    ))
    expect(replies.every(reply => reply.ok)).toBe(true)
    const scene = (await tv(client())).data.current
    expect(scene.players).toHaveLength(16)
    expect(scene.players.map((person: { nickname: string }) => person.nickname)).toEqual(expect.arrayContaining(names))
  }, 15_000)

  it('approves a pending member once, declines separately and restores without a second credit', async () => {
    sql(`UPDATE jingle.tournaments SET phase = 'running' WHERE id = '${run}';`)
    const entrant = await playerSession()
    const declined = await playerSession()
    const taken = (await state(entrant)).data.personal.taken_avatars as string[]
    const [first, second] = avatars.filter(key => !taken.includes(key))
    expect(await write(entrant, 'join_tournament', command(face('Поздний гость', first)))).toMatchObject({ ok: true })
    expect(await write(declined, 'join_tournament', command(face('Ещё один гость', second)))).toMatchObject({ ok: true })
    const pending = (await state(entrant)).data.personal
    expect(pending.screen).toBe('pending')
    expect(await history(entrant, pending.me.id)).toEqual({ ok: true, data: [] })
    const manage = async (action: string, id: string) => command({
      control_version: (await state(host)).data.control.control_version, action, player_id: id,
    })
    const approve = await manage('approve', pending.me.id)
    expect(await Promise.all([write(host, 'manage_player', approve), write(host, 'manage_player', approve)]))
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ ok: true, data: { operation_id: approve.operation_id, duplicate: false } }),
        expect.objectContaining({ ok: true, data: { operation_id: approve.operation_id, duplicate: true } }),
      ]))
    expect(await state(entrant)).toMatchObject({ data: { personal: { screen: 'playing', balance: 50 } } })
    const declinedId = (await state(declined)).data.personal.me.id
    expect(await write(host, 'manage_player', await manage('decline', declinedId))).toMatchObject({ ok: true })
    expect(await state(declined)).toMatchObject({ data: { personal: { screen: 'join' } } })
    expect(await write(host, 'manage_player', await manage('withdraw', pending.me.id))).toMatchObject({ ok: true })
    expect(await state(entrant)).toMatchObject({ data: { personal: { screen: 'withdrawn' } } })
    expect(await write(host, 'manage_player', await manage('restore', pending.me.id))).toMatchObject({ ok: true })
    expect(await history(entrant, pending.me.id)).toMatchObject({ data: [{ seq: 1, delta: 50, balance_after: 50 }] })
    expect(await write(entrant, 'edit_profile', command({ ...face('Слишком поздно', first), profile_version: 0 })))
      .toEqual({ ok: false, error: 'wrong_phase' })
  })

  it('filters hidden history before numbering and masks all derived balances for other callers', async () => {
    const hostId = (await state(host)).data.personal.me.id
    const gameId = sql(`SELECT id FROM jingle.games WHERE tournament_id = '${run}' AND ordinal = 2`)
    const opponentId = sql(`SELECT id FROM jingle.players WHERE tournament_id = '${run}'
       AND id NOT IN ('${registeredId}', '${hostId}') AND status = 'active' LIMIT 1`)
    const duelId = randomUUID()
    const openId = randomUUID()
    sql(`
      INSERT INTO jingle.duels (id, tournament_id, game_id, code, status, queue_position, assigned_ids, available_ids, window_no)
      VALUES ('${duelId}', '${run}', '${gameId}', 'internal_timer', 'betting_open', 1,
        ARRAY['${hostId}', '${opponentId}']::uuid[], ARRAY['${hostId}', '${opponentId}']::uuid[], 1);
      INSERT INTO jingle.bets (id,tournament_id,duel_id,window_no,bettor_id,pick_id,stake,status,version)
      VALUES ('${openId}', '${run}', '${duelId}', 1, '${registeredId}', '${hostId}', 10, 'open', 2);
      INSERT INTO jingle.transactions (tournament_id,player_id,operation_id,reason,delta,balance_after,bet_id)
      VALUES
        ('${run}','${registeredId}',gen_random_uuid(),'stake',-20,30,'${openId}'),
        ('${run}','${hostId}',gen_random_uuid(),'team_award',40,90,NULL),
        ('${run}','${registeredId}',gen_random_uuid(),'stake_edit',10,40,'${openId}'),
        ('${run}','${registeredId}',gen_random_uuid(),'team_award',40,80,NULL);
      UPDATE jingle.players SET balance = 80 WHERE id = '${registeredId}';
    `)
    expect((await history(player, registeredId)).data).toMatchObject([
      { seq: 4, balance_after: 80 }, { seq: 3, delta: 10 }, { seq: 2, delta: -20 }, { seq: 1, delta: 50 },
    ])
    expect((await history(host, registeredId)).data).toMatchObject([
      { seq: 2, balance_after: 90, delta: 40 }, { seq: 1, balance_after: 50, delta: 50 },
    ])
    expect((await state(host)).data.control.roster.find((p: { id: string }) => p.id === registeredId).visible_balance).toBe(90)
    sql(`
      INSERT INTO jingle.transactions (tournament_id,player_id,operation_id,reason,delta,balance_after,bet_id)
      VALUES ('${run}','${registeredId}',gen_random_uuid(),'refund',10,90,'${openId}');
      UPDATE jingle.bets SET status = 'cancelled', return_amount = 10 WHERE id = '${openId}';
      UPDATE jingle.players SET balance = 90 WHERE id = '${registeredId}';
    `)
    expect((await history(host, registeredId)).data).toHaveLength(2)
    sql(`UPDATE jingle.tournaments SET phase = 'awards' WHERE id = '${run}';`)
    expect(await history(player, registeredId)).toEqual({ ok: false, error: 'wrong_phase' })
    expect((await state(player)).data.personal).toEqual({ screen: 'awards' })
  })
})
