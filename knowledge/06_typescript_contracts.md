# TypeScript contracts

Approved shape definitions, updated 2026-12-31. Read the TypeScript blocks in order as a single module. This is a documentation reference for the [database and RPC contract](05_database_and_rpc.md). Validate external JSON before use. Do not expose storage rows through the application API.

## Contract boundaries

| Boundary | Definitions | Consumer |
| --- | --- | --- |
| Persisted state | `Rows`, `GameStates`, `DuelStates`, `Settlement` | [Private tables and constraints](05_database_and_rpc.md#storage) |
| Read responses | `MyView`, `TVView`, `HistoryItem` | Phone, organizer controls, read-only TV and authorized history |
| Commands | `Writes`, `Reads`, `Rpc`, `Reply` | [Named functions](05_database_and_rpc.md#rpc-interface) and their JSON payloads |

Compare the blocks below with [the app types](../src/contracts.ts). Check names and named parameters against [the public bindings](../src/database.generated.ts). The generated JSON transport cannot enforce action-specific fields, visibility or phase rules. Verify those against the [game contracts](05_database_and_rpc.md#game-contracts) and actual role-specific responses.

A new bet window changes `window_no`. A timer restart changes the affected contestant's `attempt_no`. A correction targets a confirmed `result_id`. A retry keeps the original `operation_id`. These identifiers are independent. A [reset](05_database_and_rpc.md#tournament-reset) increments `reset_generation`. Capture the generation with registration, edit and recovery commands. Only a pre-reset client on the initial run may omit it. Only organizer views carry `reset_kind`.

## Domain and outcomes

Identifiers are UUID strings. Use UTC instants and integer chips and centiseconds. See the [program](02_goals_and_requirements.md#program) for game order.

```ts
export type Id = string
export type Instant = string // UTC ISO 8601
export type Chips = number
export type Seat = 'A' | 'B'
export type Pair<T> = [T, T]
export type Group = [Id, Id] | [Id, Id, Id]
export type Teams = Record<Seat, Id[]>
export type Phase = 'lobby' | 'running' | 'awards' | 'finished'
export type GameStatus = 'pending' | 'intro' | 'playing' | 'review' | 'completed' | 'skipped'
export type DuelStatus = 'queued' | 'betting_open' | 'locked' | 'playing' | 'review' | 'settled'
export type MemberStatus = 'pending' | 'active' | 'withdrawn'
export type Stake = 10 | 20 | 30 | 40
export type Cups = Record<'1' | '2' | '3' | '5', number>
export type Stack = Partial<Record<'5' | '10' | '20' | '50' | '100' | '500' | '1000', number>>
export type Reveal = 'ties' | 'ready' | 'third' | 'second' | 'first' | 'podium' | 'table'
export type Standing = { player_id: Id; rank: number; balance: Chips }
export type RankChange = Standing & { delta: number; rank_gain: number | null }
export type Tiebreak = {
  place: 1 | 2 | 3
  contenders: Id[]
  target_cm: number
  measurements_cm: Partial<Record<Id, number>>
}
export type Finish = {
  step: Reveal
  entered_at: Instant // Start of the current awards step
  ordered: Standing[]
  tie: Tiebreak | null
  fixed_places: Partial<Record<1 | 2 | 3, Id>>
}
export type TeamSetup = { teams: Teams; starts: Seat }
export type Sides<T> = Record<Seat, T>
export type TeamPlay = TeamSetup & { active: Seat; scores: Sides<number>; turns: Sides<number> }
export type CasinoState = {
  stage: 'issued' | 'playing' | 'collecting' | 'review'
  opening: Record<Id, Chips>
  stacks: Record<Id, Stack> | null
  shortage: boolean
}
export type GameStates = {
  rum_pong: TeamSetup
  internal_timer: { schedule_shown: boolean; revealed_bet_ids: Id[] }
  card_roulette: CasinoState
  minesweeper: TeamPlay & {
    mode: 'regular' | 'extra' | 'mini'
    scouts_left: Sides<number>
    scouted: boolean
    cups_left: Sides<number>
    mines_left: Sides<number>
  }
  air_hockey: { schedule_shown: boolean; revealed_bet_ids: Id[] }
  blackjack: CasinoState
  // One shared field. Each value starts at five and can fall to zero.
  bounce_pong: TeamPlay & { remaining: Cups; round: 'regular' }
  memory: { schedule_shown: boolean; revealed_bet_ids: Id[] }
  holdem: CasinoState & { first_actor: Id }
}
export type Game = keyof GameStates
export type DuelKind = 'internal_timer' | 'air_hockey' | 'memory'
export type DuelStates = {
  internal_timer: { target_s: number; contenders: Id[]; fixed: StandingPlace[]; attempts: Record<Id, number> }
  air_hockey: { matches: { seats: Pair<Id>; winner: Id }[] }
  memory: { starts: Id }
}
export type StandingPlace = { player_id: Id; place: 1 | 2 | 3 }
export type TeamOutcome = { type: 'team'; winner: Seat | 'draw'; excluded: Id[] }
export type DuelOutcome =
  | { type: 'played' | 'forfeit'; places: StandingPlace[] }
  | { type: 'absent' }
export type CasinoOutcome = { type: 'casino'; closing: Record<Id, Chips> }
export type Outcome = TeamOutcome | DuelOutcome | CasinoOutcome
export type Pointer = { game_id: Id; duel_id: Id | null; result_id: Id }
export type Settlement<T extends Outcome> = {
  id: Id
  outcome: T
  confirmed_at: Instant
  before: Standing[]
  after: Standing[]
  awards: Partial<Record<Id, Chips>>
}
export type Reason =
  | 'entry'
  | 'stake'
  | 'stake_edit'
  | 'refund'
  | 'return'
  | 'team_award'
  | 'duel_award'
  | 'casino_credit'
  | 'casino_close'
  | 'reversal'
```

## Storage

Keep these row shapes inside the database boundary. The [schema](05_database_and_rpc.md#storage) defines defaults, constraints and uniqueness.

```ts
type Base = { id: Id; created_at: Instant }
type Child = Base & { tournament_id: Id }
type GameFields = {
  [K in Game]: {
    code: K
    state: GameStates[K] | null
    undo_stack: K extends 'rum_pong' ? (TeamOutcome | null)[]
      : K extends 'bounce_pong' | 'minesweeper' ? { state: GameStates[K]; draft: TeamOutcome | null }[]
      : GameStates[K][]
    draft: K extends DuelKind
      ? null
      : K extends 'rum_pong' | 'minesweeper' | 'bounce_pong'
        ? TeamOutcome | null
        : CasinoOutcome | null
    result: K extends DuelKind
      ? null
      : K extends 'rum_pong' | 'minesweeper' | 'bounce_pong'
        ? Settlement<TeamOutcome> | null
        : Settlement<CasinoOutcome> | null
  }
}[Game]
type DuelFields = {
  [K in DuelKind]: {
    code: K
    state: DuelStates[K] | null
    undo_stack: K extends 'memory' ? (DuelOutcome | null)[] : DuelStates[K][]
  }
}[DuelKind]
export type TournamentRow = Base & {
  kind: 'test' | 'live'
  phase: Phase
  current_game_id: Id | null
  current_duel_id: Id | null
  control_version: number
  reset_generation: number
  last_result: Pointer | null
  undo_open: boolean
  resume_after_correction: { game_id: Id; duel_id: Id | null; reopen_bets: boolean } | null
  finish_state: Finish | null
  tv_rules_until: Instant | null
  stage_at: Instant
  host_invite_hash: string | null
  recovery_requests: Record<Id, { request_id: Id; auth_user_id: Id }>
  tv_invite_hash: string
  receipts: Record<Id, { actor: Id; fingerprint: string; reset?: true }>
}
export type PlayerRow = Child & {
  auth_user_id: Id
  nickname: string
  avatar_key: string
  role: 'player' | 'organizer'
  status: MemberStatus
  balance: Chips
  profile_version: number
}
export type GameRow = Child &
  GameFields & {
    ordinal: number
    status: GameStatus
    roster: Id[]
    started_at: Instant | null
    completed_at: Instant | null
  }
export type DuelRow = Child &
  DuelFields & {
    game_id: Id
    queue_position: number
    assigned_ids: Group
    available_ids: Id[]
    status: DuelStatus
    window_no: number
    attempt_no: number
    draft: DuelOutcome | null
    result: Settlement<DuelOutcome> | null
    before_betting: Record<Id, Chips>
    started_at: Instant | null
  }
export type BetRow = Child & {
  duel_id: Id
  window_no: number
  bettor_id: Id
  pick_id: Id
  stake: Stake
  status: 'open' | 'cancelled' | 'locked' | 'refunded' | 'won' | 'lost'
  version: number
  return_amount: Chips | null
}
export type SubmissionRow = Child & { game_id: Id; player_id: Id; version: number } & (
    | {
        kind: 'timer'
        duel_id: Id
        attempt_no: number
        value: number
        checked: false
        early: false
        corrected: false
      }
    | {
        kind: 'count'
        duel_id: null
        attempt_no: null
        value: Chips | null
        checked: boolean
        early: boolean
        corrected: boolean
      }
  )
export type TransactionRow = Child & {
  seq: number
  player_id: Id
  game_id: Id | null
  duel_id: Id | null
  bet_id: Id | null
  operation_id: Id
  result_id: Id | null
  reason: Reason
  delta: number
  balance_after: Chips
  reverses_id: Id | null
}
export type Rows = {
  tournaments: TournamentRow
  players: PlayerRow
  games: GameRow
  duels: DuelRow
  bets: BetRow
  submissions: SubmissionRow
  transactions: TransactionRow
}
```

## Read views

Build each view by selecting allowed fields. A shape alone cannot enforce when a field may be disclosed.

```ts
export type Face = { id: Id; nickname: string; avatar_key: string }
export type Ticket = Pick<BetRow, 'pick_id' | 'stake' | 'version'> & {
  multiplier: 2 | 3
  status: 'open' | 'locked'
}
export type MyTask =
  | { kind: 'wait' }
  | {
      kind: 'bet'
      duel_id: Id
      window_no: number
      choices: Face[]
      stakes: Stake[]
      ticket: Ticket | null
      version: number
      editable: boolean
    }
  | { kind: 'duel'; opponents: Face[] }
  | {
      kind: 'timer'
      duel_id: Id
      attempt_no: number
      target_s: number
      can_start: boolean
      mine_submitted: boolean
    }
  | { kind: 'count'; game_id: Id; value: Chips | null; version: number; editable: boolean }
export type Personal =
  | { screen: 'join'; taken_avatars: string[] }
  | { screen: 'pending' | 'withdrawn'; me: Face }
  | { screen: 'lobby'; me: Face; balance: Chips; taken_avatars: string[]; profile_version: number }
  | { screen: 'playing'; me: Face; balance: Chips; task: MyTask }
  | { screen: 'awards' }
  | { screen: 'finished'; me: Face; rank: number; balance: Chips }
export type CountLine = Pick<
  SubmissionRow,
  'player_id' | 'value' | 'checked' | 'early' | 'version' | 'corrected'
> & { opening: Chips }
type Scoring = GameStates['minesweeper' | 'bounce_pong' | 'rum_pong']
export type Control = {
  recovery_requests?: { request_id: Id; player_id: Id }[]
  reset_kind?: TournamentRow['kind']
  control_version: number
  roster: (Face & { status: MemberStatus; visible_balance: Chips | null })[]
  scoring: Scoring | null
  duel_status: DuelStatus | null
  available: Id[]
  assigned: Id[]
  response: { confirmed: number; eligible: number; outstanding: Id[] } | null
  count_sheet: CountLine[] | null
  allocation: Record<Id, Stack> | null
  shortage: boolean
  draft: Outcome | null
  undoable: Pointer | null
  finish: Finish | null
  can_undo_step: boolean
  rules_until: Instant | null
  review_ready: boolean
  active_play: DuelStates[DuelKind] | null
  next_duel_id: Id | null
  schedule: Id[][]
  casino_stage: CasinoState['stage'] | null
  first_actor: Id | null
  can_skip: boolean
  can_finish: boolean
  timer_results: { player_id: Id; elapsed_cs: number }[] | null
  next_game_id: Id | null
}
export type Context = {
  tournament_id: Id
  phase: Phase
  game_id: Id | null
  game: Game | null
  status: GameStatus | null
  duel_id: Id | null
}
export type MyView = Context & {
  reset_generation?: number
  personal: Personal
  control: Control | null
  recovery?: { players: Face[]; pending_player_id: Id | null; organizer_registered: boolean }
}
export type PublicBet = { bettor: Face; pick_id: Id; stake: Stake }
export type TVScene =
  | { scene: 'lobby'; players: Face[]; registration_url: string }
  | { scene: 'opening'; count: number }
  | { scene: 'intro' | 'rules'; game: Game }
  | { scene: 'teams'; teams: Sides<Face[]>; starts: Seat; scores: Scoring | null; award: Chips }
  | { scene: 'schedule'; groups: Face[][] }
  | {
      scene: 'betting'
      choices: (Face & { balance: Chips })[]
      confirmed: number
      award: Chips
      multiplier: 2 | 3
    }
  | { scene: 'locked'; bets: PublicBet[]; choices: Face[]; multiplier: 2 | 3 | null }
  | { scene: 'timer'; contestants: Face[]; target_s: number }
  | { scene: 'timer_results'; readings: { player: Face; elapsed_cs: number; error_cs: number }[] }
  | {
      scene: 'duel'
      contestants: Face[]
      bets: PublicBet[]
      matches: DuelStates['air_hockey']['matches']
      starts: Id | null
    }
  | { scene: 'casino'; game: 'card_roulette' | 'blackjack' | 'holdem'; first_actor: Face | null }
  | {
      scene: 'result'
      outcome: 'team' | 'played' | 'forfeit' | 'absent' | 'casino'
      winning_team: Seat | null
      awards: { player: Face; delta: number }[]
      bets: (PublicBet & { net: number })[]
      winner: Face | null
    }
  | { scene: 'standings'; rows: (RankChange & Face)[] }
  | { scene: 'awards'; step: Exclude<Reveal, 'table'>; revealed: { player: Face; place: number }[] }
export type TVView = {
  at: Instant
  game: Game | null
  current: TVScene
  next: TVScene | null
  rules_until: Instant | null
}
// Project seq per visible player history. Never return the global posting number.
export type HistoryItem = Pick<
  TransactionRow,
  'seq' | 'created_at' | 'reason' | 'delta' | 'balance_after'
>
```

## Commands and replies

The session identifies the actor. A subject ID never grants access. Each mutation receives one named JSON argument.

```ts
type Request = { tournament_id: Id; operation_id: Id }
type RunRequest = Request & { reset_generation?: number }
type Host = Request & { control_version: number }
type InGame = Host & { game_id: Id }
type InDuel = InGame & { duel_id: Id }
type Profile = { nickname: string; avatar_key: string }
export type TeamInput =
  | { action: 'rum_result'; winner: Seat | 'draw' }
  | { action: 'scout' | 'undo_step' }
  | { action: 'mine'; outcome: 'safe' | 'explosion' | 'defused' | 'false_alarm' }
  | { action: 'throw'; points: 0 | 1 | 2 | 3 | 5 }
  | { action: 'set_exclusions'; excluded: Id[] }
export type DuelInput =
  | { action: 'advance' | 'close_bets' | 'start' | 'postpone' | 'undo_step' }
  | { action: 'restart_timer'; player_id: Id }
  | { action: 'availability'; available_ids: Id[]; confirm_no_play: boolean }
  | { action: 'hockey_win'; winner: Id }
  | { action: 'memory_result'; places: StandingPlace[] }
export type Writes = {
  join_tournament: RunRequest & Profile & { host_invite?: string }
  recover_access:
    | (RunRequest & { action: 'request'; player_id: Id })
    | (RunRequest & { action: 'approve' | 'decline'; request_id: Id; control_version: number })
    | (RunRequest & { action: 'host'; host_invite: string })
  edit_profile: RunRequest & Profile & { profile_version: number }
  manage_player: Host & {
    player_id: Id
    action: 'approve' | 'decline' | 'remove' | 'withdraw' | 'restore'
  }
  tournament_step: Host &
    (
      | { action: 'start' | 'finish' | 'reopen' | 'reset' | 'show_rules' | 'hide_rules' }
      | {
          action: 'introduce' | 'skip' | 'start_team' | 'issue_chips' | 'show_schedule'
          game_id: Id
        }
      | { action: 'undo_result'; result_id: Id }
    )
  score_team: InGame & TeamInput
  duel_step: InDuel & DuelInput
  write_bet: Request & { duel_id: Id; window_no: number; bet_version: number } & (
      | { action: 'set'; pick_id: Id; stake: Stake }
      | { action: 'cancel' }
    )
  submit_timer: Request & { duel_id: Id; attempt_no: number; elapsed_cs: number }
  submit_count: Request & { game_id: Id; count_version: number; total: Chips }
  casino_step: InGame &
    (
      | { action: 'play' | 'collect' | 'review' | 'resume_collection' }
      | { action: 'correct' | 'collect_early'; player_id: Id; count_version: number; total: Chips }
      | { action: 'mark'; player_id: Id; count_version: number; checked: boolean }
    )
  confirm_result: InGame & { duel_id: Id | null }
  award_step: Host &
    (
      | { action: 'target'; target_cm: number }
      | { action: 'measure'; player_id: Id; length_cm: number }
      | { action: 'reveal'; place: 3 | 2 | 1 }
      | { action: 'publish' }
    )
}
export type Reads = {
  get_state: { args: { p_tournament_id: Id }; data: MyView }
  get_tv: { args: { p_tournament_id: Id; p_tv_invite: string }; data: TVView }
  get_history: { args: { p_tournament_id: Id; p_player_id: Id }; data: HistoryItem[] }
}
export type Failure =
  | 'access_denied'
  | 'invalid_input'
  | 'name_taken'
  | 'avatar_taken'
  | 'stale_state'
  | 'wrong_phase'
  | 'not_eligible'
  | 'bets_closed'
  | 'insufficient_balance'
  | 'attempt_expired'
  | 'counts_incomplete'
  | 'undo_closed'
  | 'operation_conflict'
export type Reply<T> = { ok: true; data: T } | { ok: false; error: Failure }
export type Ack = { operation_id: Id; duplicate: boolean }
export type Rpc = {
  [K in keyof Writes]: { Args: { p_request: Writes[K] }; Returns: Reply<Ack> }
} & {
  [K in keyof Reads]: { Args: Reads[K]['args']; Returns: Reply<Reads[K]['data']> }
}
```
