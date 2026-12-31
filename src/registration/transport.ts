import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import type { Ack, Face, Failure, HistoryItem, MyView, Reply, Sides, TeamPlay, TVScene, TVView, Writes } from '../contracts'
import type { Database } from '../database.generated'
import { RejectedRead, type PlayerApi, type TvApi, type Watch } from './api'

const failures: ReadonlySet<unknown> = new Set<Failure>([
  'access_denied', 'invalid_input', 'name_taken', 'avatar_taken', 'stale_state', 'wrong_phase',
  'not_eligible', 'bets_closed', 'insufficient_balance', 'attempt_expired', 'counts_incomplete',
  'undo_closed', 'operation_conflict',
])
const reasons: ReadonlySet<unknown> = new Set<HistoryItem['reason']>([
  'entry', 'stake', 'stake_edit', 'refund', 'return', 'team_award',
  'duel_award', 'casino_credit', 'casino_close', 'reversal',
])
const phases: ReadonlySet<unknown> = new Set<MyView['phase']>(['lobby', 'running', 'awards', 'finished'])
const statuses: ReadonlySet<unknown> = new Set(['pending', 'active', 'withdrawn'])
const games = new Set<unknown>(['rum_pong','internal_timer','card_roulette','minesweeper','air_hockey',
  'blackjack','bounce_pong','memory','holdem'])

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function textList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

function face(value: unknown): value is Face & Record<string, unknown> {
  return record(value) && typeof value.id === 'string' && typeof value.nickname === 'string'
    && typeof value.avatar_key === 'string'
}

function nonnegative(value: unknown): value is number {
  return integer(value) && value>=0
}

function numericSides(value: unknown): value is Sides<number> {
  return record(value) && integer(value.A) && integer(value.B)
}

function teamPlay(value: unknown): value is TeamPlay & Record<string, unknown> {
  return record(value) && record(value.teams) && textList(value.teams.A) && textList(value.teams.B)
    && (value.starts==='A'||value.starts==='B') && (value.active==='A'||value.active==='B')
    && numericSides(value.scores) && numericSides(value.turns) && nonnegative(value.turns.A) && nonnegative(value.turns.B)
}

function bounceState(value: unknown) {
  if (!teamPlay(value) || value.round!=='regular' || !record(value.remaining)) return false
  const {remaining}=value
  return nonnegative(value.scores.A) && nonnegative(value.scores.B)
    && ['1','2','3','5'].every(points=>{
      const count=remaining[points]
      return nonnegative(count) && count<=5
    })
}

function minesState(value: unknown) {
  if (!teamPlay(value) || !['regular','extra','mini'].includes(String(value.mode))
      || typeof value.scouted!=='boolean'
      || !numericSides(value.scouts_left) || !numericSides(value.cups_left) || !numericSides(value.mines_left)) return false
  const {scouts_left,cups_left,mines_left}=value
  const mini=value.mode==='mini'
  return (['A','B'] as const).every(side=>
    scouts_left[side]>=0 && scouts_left[side]<=3 && cups_left[side]>=0 && cups_left[side]<=(mini?4:16)
    && mines_left[side]>=0 && mines_left[side]<=(mini?1:4) && mines_left[side]<=cups_left[side])
}

function phoneView(value: unknown): value is MyView {
  if (!record(value) || typeof value.tournament_id !== 'string' || !phases.has(value.phase)
      || !record(value.personal)) return false
  if (value.reset_generation !== undefined && !nonnegative(value.reset_generation)) return false
  const { personal, control } = value
  if (value.recovery !== undefined && (!record(value.recovery) || !Array.isArray(value.recovery.players)
      || !value.recovery.players.every(face) || typeof value.recovery.organizer_registered !== 'boolean'
      || (value.recovery.pending_player_id !== null && typeof value.recovery.pending_player_id !== 'string'))) return false
  if (control !== null && (!record(control) || !integer(control.control_version) || !Array.isArray(control.roster)
      || (control.reset_kind !== undefined && control.reset_kind !== 'test' && control.reset_kind !== 'live')
      || !control.roster.every(member => face(member) && statuses.has(member.status)
        && (member.visible_balance === null || integer(member.visible_balance)))
      || (control.scoring!==null && ((value.game==='bounce_pong' && !bounceState(control.scoring))
        || (value.game==='minesweeper' && !minesState(control.scoring)))))) return false
  switch (personal.screen) {
    case 'awards': return true
    case 'join': return textList(personal.taken_avatars)
    case 'lobby': return face(personal.me) && integer(personal.balance) && integer(personal.profile_version)
      && textList(personal.taken_avatars)
    case 'pending':
    case 'withdrawn': return face(personal.me)
    case 'playing': return face(personal.me) && integer(personal.balance)
      && playerTask(personal.task)
    case 'finished': return face(personal.me) && integer(personal.balance) && integer(personal.rank)
    default: return false
  }
}

function playerTask(task: unknown): boolean {
  if (!record(task)) return false
  if (task.kind === 'wait') return true
  if (task.kind === 'duel') return Array.isArray(task.opponents) && task.opponents.every(face)
  if (task.kind === 'count') return typeof task.game_id === 'string' && integer(task.version)
    && (task.value === null || integer(task.value)) && typeof task.editable === 'boolean'
  if (task.kind === 'timer') return typeof task.duel_id === 'string' && integer(task.attempt_no) && integer(task.target_s)
    && typeof task.can_start === 'boolean' && typeof task.mine_submitted === 'boolean'
  if (task.kind === 'bet') return typeof task.duel_id === 'string' && integer(task.window_no) && integer(task.version)
    && typeof task.editable === 'boolean' && Array.isArray(task.choices) && task.choices.every(face)
    && Array.isArray(task.stakes) && task.stakes.every(integer) && (task.ticket === null || (
      record(task.ticket) && typeof task.ticket.pick_id === 'string' && integer(task.ticket.version)
      && integer(task.ticket.stake) && [2,3].includes(Number(task.ticket.multiplier))
      && ['open','locked'].includes(String(task.ticket.status))
    ))
  return false
}

function publicBet(value: unknown) {
  return record(value) && face(value.bettor) && typeof value.pick_id === 'string' && integer(value.stake)
}

function hockeyMatch(value: unknown) {
  return record(value) && textList(value.seats) && value.seats.length===2 && value.seats[0]!==value.seats[1]
    && typeof value.winner==='string' && value.seats.includes(value.winner)
}

function tvScene(scene: unknown): scene is TVScene {
  if (!record(scene)) return false
  switch (scene.scene) {
    case 'opening': return integer(scene.count)
    case 'lobby': return Array.isArray(scene.players) && scene.players.every(face) && typeof scene.registration_url === 'string'
    case 'intro':
    case 'rules': return games.has(scene.game)
    case 'teams': return record(scene.teams) && Array.isArray(scene.teams.A) && scene.teams.A.every(face)
      && Array.isArray(scene.teams.B) && scene.teams.B.every(face) && ['A','B'].includes(String(scene.starts))
      && integer(scene.award) && (scene.scores === null || bounceState(scene.scores) || minesState(scene.scores))
    case 'schedule': return Array.isArray(scene.groups) && scene.groups.every(group=>Array.isArray(group) && group.every(face))
    case 'betting': return Array.isArray(scene.choices) && scene.choices.every(choice=>face(choice) && integer(choice.balance))
      && integer(scene.confirmed) && integer(scene.award) && (scene.multiplier===2 || scene.multiplier===3)
    case 'locked': return Array.isArray(scene.choices) && scene.choices.every(face) && Array.isArray(scene.bets) && scene.bets.every(publicBet)
      && (scene.multiplier===2 || scene.multiplier===3 || scene.multiplier===null)
    case 'timer': return Array.isArray(scene.contestants) && scene.contestants.every(face) && integer(scene.target_s)
    case 'timer_results': return Array.isArray(scene.readings) && scene.readings.every(row=>record(row)&&face(row.player)
      && integer(row.elapsed_cs) && integer(row.error_cs))
    case 'duel': return Array.isArray(scene.contestants) && scene.contestants.every(face)
      && Array.isArray(scene.matches) && (scene.starts===null
        ? scene.matches.length<=3 && scene.matches.every(hockeyMatch)
        : typeof scene.starts==='string' && scene.matches.length===0)
      && Array.isArray(scene.bets) && scene.bets.every(publicBet)
    case 'casino': return scene.game==='holdem'
      ? scene.first_actor===null||face(scene.first_actor)
      : (scene.game==='card_roulette'||scene.game==='blackjack') && scene.first_actor===null
    case 'result': return ['team','played','forfeit','absent','casino'].includes(String(scene.outcome))
      && (scene.winning_team === null || ['A','B'].includes(String(scene.winning_team)))
      && Array.isArray(scene.awards) && scene.awards.every(a => record(a) && face(a.player) && integer(a.delta))
      && Array.isArray(scene.bets) && scene.bets.every(b=>publicBet(b) && integer(b.net))
      && (scene.winner === null || face(scene.winner))
    case 'standings': return Array.isArray(scene.rows) && scene.rows.every(row => face(row)
      && typeof row.player_id === 'string' && integer(row.rank) && integer(row.balance)
      && integer(row.delta) && (row.rank_gain === null || integer(row.rank_gain)))
    case 'awards': return ['ties','ready','third','second','first','podium'].includes(String(scene.step))
      && Array.isArray(scene.revealed) && scene.revealed.every(row=>record(row)&&face(row.player)&&[1,2,3].includes(Number(row.place)))
    default: return false
  }
}

function televisionView(value: unknown): value is TVView {
  return record(value) && typeof value.at === 'string' && Number.isFinite(Date.parse(value.at))
    && (value.rules_until === null || (typeof value.rules_until === 'string' && Number.isFinite(Date.parse(value.rules_until))))
    && tvScene(value.current) && (value.next === null || tvScene(value.next))
}

function history(value: unknown): value is HistoryItem[] {
  return Array.isArray(value) && value.every(entry => record(entry) && integer(entry.seq)
    && reasons.has(entry.reason) && integer(entry.delta) && integer(entry.balance_after)
    && typeof entry.created_at === 'string')
}

function acknowledgement(value: unknown): value is Ack {
  return record(value) && typeof value.operation_id === 'string' && typeof value.duplicate === 'boolean'
}

function reply<T>(value: unknown, valid: (data: unknown) => data is T): Reply<T> {
  if (record(value)) {
    if (value.ok === true && valid(value.data)) return { ok: true, data: value.data }
    if (value.ok === false && failures.has(value.error)) return { ok: false, error: value.error as Failure }
  }
  throw new Error('Invalid RPC response')
}

async function read<T>(
  request: PromiseLike<{ data: unknown; error: unknown }>,
  valid: (value: unknown) => value is T,
) {
  const { data, error } = await request
  if (error) throw new Error('Read failed')
  const result = reply(data, valid)
  if (!result.ok) throw new RejectedRead(result.error)
  return result.data
}

function listen(client: SupabaseClient<Database>, topic: string, refresh: () => void, connection?: Parameters<Watch>[1]) {
  let current = true
  const channel = client.channel(topic, { config: { private: true } })
    .on('broadcast', { event: 'refresh' }, () => { if (current) refresh() })
    .subscribe(status => {
      if (!current) return
      if (status === 'SUBSCRIBED') connection?.('ready')
      else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        connection?.('interrupted')
      }
    })
  return () => {
    current = false
    void client.removeChannel(channel)
  }
}

function authorizedChannel(client: SupabaseClient<Database>) {
  let topic: string | undefined
  const subscribers = new Set<(topic: string) => void>()
  const watch: Watch = (refresh, connection) => {
    let close: (() => void) | undefined
    const open = (name: string) => {
      close?.()
      close = listen(client, name, refresh, connection)
    }
    subscribers.add(open)
    if (topic) open(topic)
    return () => {
      subscribers.delete(open)
      close?.()
    }
  }
  return {
    watch,
    authorize(name: string) {
      if (topic === name) return
      topic = name
      for (const open of subscribers) open(name)
    },
  }
}

export function playerApi(url: string, key: string, tournament: string): PlayerApi {
  const client = createClient<Database>(url, key, { auth: { detectSessionInUrl: false } })
  const channel = authorizedChannel(client)
  let preparing: Promise<Session> | undefined

  async function restoreSession(): Promise<Session> {
    const existing = await client.auth.getSession()
    if (existing.error) throw new Error('Session unavailable')
    if (existing.data.session) return existing.data.session
    const fresh = await client.auth.signInAnonymously()
    if (fresh.error || !fresh.data.session) throw new Error('Session unavailable')
    return fresh.data.session
  }

  function session() {
    preparing ??= restoreSession().finally(() => { preparing = undefined })
    return preparing
  }

  async function write<K extends 'join_tournament' | 'edit_profile' | 'manage_player' |
    'tournament_step' | 'score_team' | 'confirm_result' | 'duel_step' | 'write_bet' | 'submit_timer' |
    'submit_count' | 'casino_step' | 'award_step' | 'recover_access'>(name: K, p_request: Writes[K]) {
    await session()
    const { data, error } = await client.rpc(name, { p_request })
    if (error) throw new Error('Write outcome unavailable')
    return reply(data, acknowledgement)
  }

  return {
    async state() {
      const authenticated = await session()
      const view = await read(client.rpc('get_state', { p_tournament_id: tournament }), phoneView)
      if (view.tournament_id !== tournament) throw new Error('Unexpected tournament')
      channel.authorize(`jingle:player:${tournament}:${authenticated.user.id}`)
      return view
    },
    async history(playerId) {
      await session()
      return read(client.rpc('get_history', { p_tournament_id: tournament, p_player_id: playerId }), history)
    },
    join: request => write('join_tournament', request),
    edit: request => write('edit_profile', request),
    manage: request => write('manage_player', request),
    step: request => write('tournament_step', request),
    score: request => write('score_team', request),
    confirm: request => write('confirm_result', request),
    duel: request => write('duel_step', request),
    bet: request => write('write_bet', request),
    stop: request => write('submit_timer', request),
    count: request => write('submit_count', request),
    casino: request => write('casino_step', request),
    award: request => write('award_step', request),
    recover: request => write('recover_access', request),
    watch: channel.watch,
    watchAvatars: refresh => listen(client, `jingle:avatars:${tournament}`, refresh),
  }
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function tvApi(url: string, key: string, tournament: string, invite: string): TvApi {
  const client = createClient<Database>(url, key, { auth: {
    persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
  } })
  const channel = authorizedChannel(client)
  const topic = digest(invite).then(hash => digest(`jingle-tv:${hash}`)).then(hash => `jingle:tv:${hash}`)
  return {
    async state() {
      const view = await read(client.rpc('get_tv', { p_tournament_id: tournament, p_tv_invite: invite }), televisionView)
      channel.authorize(await topic)
      return view
    },
    watch: channel.watch,
  }
}
