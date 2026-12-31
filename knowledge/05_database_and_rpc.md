# Database and RPC contract

Approved 2026-12-30. The [decisions](03_decisions.md#2026-12-30---application-architecture) set the infrastructure boundary. Use the [TypeScript definitions](06_typescript_contracts.md) for exact payload shapes, the [rules](02_goals_and_requirements.md) for calculations and the [plan](07_implementation_plan.md) for acceptance cases and remaining gaps. See [current status](04_current_status.md#engineering) for migration and test coverage.

## State transitions

| Scope | Normal sequence | Boundaries |
| --- | --- | --- |
| Tournament | lobby → running → awards → finished | Allow finish after at least one complete game and before the next actual start, including introductions, schedules and skips. Reopen from awards to running only before the first occupied reveal. An explicit [reset](#tournament-reset) starts a new run in the lobby from any phase. |
| Player | pending → active → withdrawn → active | Join directly as active in the lobby. Late entrants need approval. Disconnecting leaves status unchanged. |
| Game | pending → intro → playing → review → completed | Allow skipped from pending or intro until the first effective action. A completed duel series has no separate settlement. |
| Duel | queued → betting_open → locked → playing → review → settled | Postpone to queued with refunds. A replay retains the window and locked bets. A decisive no-play confirmation settles immediately. |
| Casino within a game | issued → playing → collecting → review | Issue starts the game. Reopen collection for corrections. Confirmation completes the game. |

### Progression and correction

The program cursor, game start and cutoff for correcting the preceding result are distinct. During the opening use `stage_at` to synchronize the 5–7 second playback. Introduce games in [program order](02_goals_and_requirements.md#program). Persist random decisions once before displaying them. The database owns the final draw and validation. TypeScript may preview from fixed inputs. Use active players at assignment. Never redraw a published assignment after a roster change or correction.

| Action | May still skip this game? | May still correct the previous result? |
| --- | --- | --- |
| Introduce an unstarted game or show its schedule | Yes | Yes, if previously eligible |
| Skip that game | Already skipped, no settlement | Yes, if previously eligible |
| Start a team game or issue casino chips | No | No |
| Open, close or reveal bets for the first group | No, even after postponement | Yes, if previously eligible |
| Start the duel | No | No |
| Confirm a decisive forfeit or full absence | No | No, this becomes the latest result |

Before confirmation, push small scoring states onto the current game or duel's undo stack. For Rum Pong, push the previous `draft` instead of the immutable team setup before each outcome or exclusion edit. For Minesweeper and Bounce Pong, push the previous `state` and `draft` together before each scout, reveal, throw or exclusion edit. For Memory, push the previous placement draft, including null, onto `duels.undo_stack` before accepting a new `memory_result`. Pop one entry per undo. Restore a null draft to playing and a populated draft to review. Other games retain their scoring state snapshots. Excluding a teammate changes award eligibility only. For a played event, settle the reviewed draft without caller-supplied amounts. Record the result ID, outcome, awards and before/after standings. Compute live ranks by descending balance with no gaps between tied groups. For the first result return `rank_gain: null` and `delta` relative to 50. On subsequent results compare against the preceding confirmed result. Never use a reversed result as the comparison baseline. Play the result and allowed standings, then wait for manual advance.

After confirmation, require the exact latest result ID and an open correction window. Keep the upcoming cursor in `resume_after_correction`. Retire the upcoming window and refund all its outstanding bets first, including revealed ones. Compensate only the targeted settlement's ledger entries by `result_id`. Reinstate its won and lost bets as locked with no returns. For a fully absent group, also restore tickets refunded by that exact result to locked and clear their returns. Use the refund posting's result and bet IDs to exclude earlier independent refunds. Restore the prior event for review without rolling back other admissions, withdrawals, restorations or draws. For a no-play outcome return to frozen availability review. Reconfirm with a fresh result ID and resume the saved program position. If upcoming betting had opened, start an empty new window. Never restore a whole tournament snapshot.

### Game-specific state

- Team play records assignments and the starting team. Rum Pong needs only the selected winner or draw. Minesweeper requires equal turns. Bounce Pong ends immediately when a team reaches or exceeds 28. Persist scores, active side, turns and the game-specific counters in `GameStates`. Keep mine locations physical.
- Play fixed duel groups from the lowest ranked up. Advancing opens betting unless the outcome is known. Deduct a confirmed stake, apply only the difference on edits and refund once on cancellation. Closing locks and reveals even an empty window. Start separately. For a postponement require another unfinished group and no play yet. Refund the window, keep opponents and append the group to the queue.
- For a trio reduced to two before play, refund picks on the absentee and pay retained winning bets at 2×. One available contestant wins by forfeit. Settle remaining picks using the effective size immediately before the forfeit, including 3× for a direct drop from three contestants to one. Preserve it across corrections. With none, refund everyone and award nothing. Use `availability` with `confirm_no_play: true` for a decisive closure and settlement in one transaction.
- Draw a whole-second target uniformly from 10 through 30. On a tied replay exclude the previous target if it falls in that range. Preserve existing attempts, including older targets above 30. A timer starts privately on each phone. The upper bound applies only to target selection. Round elapsed time once to centiseconds. Release readings together. Retry tied contenders only with a new target. A technical restart invalidates only the affected contestant's attempt. Preserve the shared target, other valid readings and ongoing timers. Accept `restart_timer` with `player_id` during play or review for a current contender before confirmation. Return to playing, invalidate the current proposal and hide all readings until the replacement completes the round. In a tied review, `duel_step` with `start` begins the next round on organizer action. Fix uncontested places at that transition. Preserve fixed places and locked bets in both cases. Tiebreaks retain the original effective multiplier.
- In Air Hockey, freeze `available_ids` and the multiplier at start. For a pair accept A–B only. For a trio accept A–B, B–C, C–A in that order. Derive the next pair from the current round's match count. Accept `hockey_win` only for a member of that pair. Save the previous match list before each entry. In review, a 1–1–1 tie allows undo or `start`, never confirmation. Keep the results on TV until a correction or replay. Starting a replay clears matches and undo history while preserving locked bets. A decisive review allows undo or confirmation.
- In Memory, draw and persist `state.starts` from the available contestants at start. Freeze those IDs and the multiplier through play, review and correction. Accept one final place per contestant in `memory_result`. Valid sorted places are 1, 2 for a pair and 1, 2, 3 or 1, 2, 2 for a trio. Resolve ties for first at the table before submitting. No turn or pair counts are stored.
- At casino issue credit each zero balance 10 once. Record post-credit opening balances and allocation or shortage. Include early collections once. Freeze a complete sheet for review. Reopen collection before corrections and require fresh review. A poker mismatch warns only. Post closing minus opening. Reversing settlement preserves the entry credit. Keep hand and draw logs out of storage and the poker calculator transient.
- For Hold'em, draw one active recipient in the same transaction as `issue_chips`. Store the ID in `games.state.first_actor`. Return the ID in organizer controls and a public face on TV during issue and play. Preserve the draw across retries, reloads and closing count corrections. Subsequent hands rotate at the table.
- Preserve the program position during awards. Compare absolute errors exactly in tenths of a centimeter. Retry only the tied best contenders with a new target. For the next contested place, include everyone remaining in that balance group. Trigger each occupied place separately in descending numerical order. Reopening clears finish state without changing the ledger. After first place, play the podium automatically. The organizer client sends `publish` automatically after playback, including on recovery if due. TV never writes.

### Game contracts

Use [program order](02_goals_and_requirements.md#program) for `games.ordinal`. The [development order](07_implementation_plan.md#6-remaining-games-in-development-order) differs. Each row below maps a game to its existing [state and action types](06_typescript_contracts.md). It specifies the target behavior across all nine games. Check [delivery status](04_current_status.md#engineering) separately.

| Slot and code | State that survives a reload | Input and settlement boundary |
| --- | --- | --- |
| 1 · `rum_pong` | Team draw, starting side and reversible outcome drafts | `score_team.rum_result` accepts a side or draw. Apply exclusions before confirmation. |
| 2 · `internal_timer` | Fixed groups, target, contenders, individual attempt numbers and settled places | `submit_timer` records one private stop. A restart replaces one attempt. A tied round changes neither tickets nor the effective multiplier. |
| 3 · `card_roulette` | Post-credit opening stacks, allocation and count sheet | Use the shared casino flow. The house can change the total. |
| 4 · `minesweeper` | Scores, active side, turn counts, scouting, remaining cups and mini-game state | `score_team.scout` consumes a request without passing play. `score_team.mine` records the outcome. Decide only after equal turns. |
| 5 · `air_hockey` | Fixed groups and current match winners | `duel_step.hockey_win` records one match. After a cycle the organizer starts a fresh round. Settle the entire group once. |
| 6 · `blackjack` | Shared casino state and early collections | Use the same counts as roulette. Include a departing player's chips once. |
| 7 · `bounce_pong` | Scores, turns, active side and shared counts by value | `score_team.throw` accepts 0 for a miss or 1, 2, 3 or 5 for an available cup. At 28 or more, go straight to review without a reply. |
| 8 · `memory` | First player, fixed contestants, placement drafts and reviewed places | `duel_step.memory_result` records final places after any Mini Memory. Only second may be shared. |
| 9 · `holdem` | Casino state, first actor and early collections | Show the pot calculator without posting chips. Reconcile the closing total and protect final standings through awards. |

For Minesweeper, index `scores`, `turns` and `scouts_left` by acting team. Index `cups_left` and `mines_left` by board owner. Each board starts with 16 cups and four mines. A reveal removes one opposing cup. An explosion or successful defusal also removes one opposing mine. Reject a mine outcome at zero mines or a safe outcome when every remaining cup hides a mine. A scout leaves play with the same team. Allow at most one before each reveal and three per team across regular and extra play.

Resolve the first 12 pairs before declaring a winner. If tied, continue one pair at a time until a winner emerges or both boards run out. At equal turns, check for a winner before resetting any board. A fresh mini layout starts with four cups and one mine per team, zero scores and zero turns. Preserve the starting order. Scouting is unavailable in mini play. On a tied mini pair, keep the current layout and scores while both mines remain hidden. Start a fresh layout when both mines have been revealed. The reveal and any resulting mode change or reset form one undo step.

For Bounce Pong initialize `remaining` with five cups of each value. A valid throw increments the active team's turn count. A hit transfers the cup's full value from the shared field to that team's score. Reject an exhausted value without mutation. Both scores plus the value of all remaining cups must always equal 55. When either score reaches or exceeds 28, reject further throws even if cups remain or turn counts differ. Before confirmation, undoing the winning hit reopens play and restores the previous counts, scores, turns and active side together. Undoing an exclusion edit restores the previous draft and leaves the winning score in review.

Here `function.action` identifies the `action` value in that function's `p_request`. For team games use `score_team` with `set_exclusions` for nonparticipants. All casino games use `submit_count` and `casino_step`. Use `confirm_result` for reviewed outcomes, with a duel ID for one group or an explicit null for team and casino results. A decisive absence uses the single confirmation described above.

## Storage

Seven tables, 96 columns including shared fields. In order below the counts are 18, 10, 13, 17, 11, 13 and 14.

All columns are NOT NULL unless marked ?. All tables have `id uuid primary key default gen_random_uuid()` and `created_at timestamptz default now()`. All except tournaments have `tournament_id uuid` referencing tournaments. Enforce same-tournament references with composite foreign keys to (tournament_id, id). Validate JSON references and arrays in the writing RPC. Match text codes to the corresponding TypeScript unions using CHECK constraints. Array defaults are empty unless a populated list is required. Versions and counters start at zero unless specified otherwise. All chip values use integers. Balances, stakes, returns and counts cannot be negative. Signed changes and game scores may be negative.

### tournaments

- `kind text` (test or live), `phase text = lobby`, `current_game_id uuid?`, `current_duel_id uuid?`.
- `reset_generation integer = 0`, `control_version integer = 0`, `last_result jsonb?` (Pointer), `undo_open boolean = false`, `resume_after_correction jsonb?` (upcoming game, duel and reopening flag).
- `finish_state jsonb?` (Finish), `tv_rules_until timestamptz?`, `stage_at timestamptz = now()`.
- `host_invite_hash text?`, `tv_invite_hash text`, `receipts jsonb = {}`, `recovery_requests jsonb = {}` keyed by player ID with request ID and requesting auth user ID.
- One persistent row per tournament. The current duel must belong to the current game. Provision the two tournaments, secret links and nine pending game rows privately before use. Only a reset may reuse a provisioned tournament for a new run. Store no raw invite in the roster, URL logs, or returned state.

### players

- `auth_user_id uuid` references auth.users, `nickname text`, `avatar_key text`, `role text = player`, `status text`, `balance integer = 0`, `profile_version integer = 0`.
- Per tournament, make auth_user_id, lower(trim(nickname)) and avatar_key separately unique. Require a nonempty name and a known avatar. One partial unique index permits at most one organizer. Pending and withdrawn members retain their reservations.
- Pending starts at zero. First activation adds 50 and posts one entry. Restoration never repeats this credit. Decline removes a pending request. Pre-start removal releases the name and avatar and removes only that lobby registration and its initial credit in the same transaction. No removal of an active competitor once play starts. Protect the organizer role.

### games

- `ordinal smallint` (1..9), `code text`, `status text = pending`, `roster uuid[]`.
- `state jsonb?`, `undo_stack jsonb = []`, `draft jsonb?`, `result jsonb?`, `started_at timestamptz?`, `completed_at timestamptz?`.
- Unique ordinal and code per tournament. The code must match the ordinal in the fixed program. Freeze assignments once published. Keep subsequent admissions out of this game's draw.
- `GameStates` in the [type definitions](06_typescript_contracts.md) defines the JSON for each code. A duel series stores its schedule visibility here. Its ordered groups live in duels. Completing a series creates no second award.

### duels

- `game_id uuid`, `code text` matching the parent duel game, `queue_position integer` (>0), `assigned_ids uuid[]` (2 or 3 distinct players), `available_ids uuid[]` (subset).
- `status text = queued`, `window_no integer = 0`, `attempt_no integer = 0`, `started_at timestamptz?`.
- `before_betting jsonb = {}` (contestant balances at opening), `state jsonb?`, `undo_stack jsonb = []`, `draft jsonb?`, `result jsonb?`. When a trio becomes a pair before play, remove the absentee from `before_betting`. Preserve the remaining keys through a forfeit and its correction to retain the effective multiplier.
- Unique (game_id, queue_position). Append postponed groups to max + 1. Exactly one appearance per assigned player across that game's initial draw. One active group per tournament via a partial unique index on betting_open, locked, playing or review.
- The first opening increments window_no to 1. Use `duels.attempt_no` as the last number issued. Start at 1 for every contender in `state.attempts`. Increment the counter once per technical restart and replace only the affected player's number. On a tiebreak increment once and assign the new number to every remaining contender. Neither action changes the betting window. Use the original effective group size for payouts through tiebreaks. A trio reduced by absence to two before play pays as a pair.

### bets

- `duel_id uuid`, `window_no integer` (>0), `bettor_id uuid`, `pick_id uuid`, `stake integer` (10, 20, 30 or 40), `status text`, `version integer`, `return_amount integer?`.
- Unique (duel_id, window_no, bettor_id). Version 0 means no row yet. Cancellation keeps the row and advances its version. A new selection in the same window reuses that cancelled row. Enforce block limits, eligibility, active window, valid contestant and balance. Originating player identity comes from the session.
- For every duel game, record only disclosed ticket IDs in `games.state.revealed_bet_ids`. Each ID identifies its original window. Preserve that set across postponements and corrections. A ticket cancelled or refunded before disclosure stays private. Others see only the final disclosed stake and subsequent public settlement or refund, with no earlier edits or cancelled selections. Recompute visible sequence numbers and balances from that projection. Never return the ID list to the client.
- Return amount is null before settlement, gross return for won, zero for lost and the returned stake for refunded or cancelled. Mark settled rows explicitly, even when a loss creates no ledger entry.

### submissions

- `game_id uuid`, `player_id uuid`, `kind text` (timer or count), `duel_id uuid?`, `attempt_no integer?`, `value integer?`, `version integer = 0`, `checked boolean = false`, `early boolean = false`, `corrected boolean = false`.
- Timer requires duel, attempt and nonnegative elapsed centiseconds. Unique (duel_id, attempt_no, player_id) where kind = timer. Flags remain false. Never overwrite a stop. Ignore superseded attempts in scoring.
- Count requires null duel and attempt. Unique (game_id, player_id) where kind = count. Create a row per issued stack. Null means missing. For `submit_count`, `correct` and `collect_early`, accept integer multiples of five including zero. Reject negative, fractional and off-denomination amounts with `invalid_input` before any changes. Early or corrected counts are protected from subsequent player edits. Checked is informational.

### transactions

- `seq integer generated always as identity` (unique), `player_id uuid`, `game_id uuid?`, `duel_id uuid?`, `bet_id uuid?`, `operation_id uuid`, `result_id uuid?`, `reason text`, `delta integer` (nonzero), `balance_after integer`, `reverses_id uuid?` references the original entry.
- Unique non-null reverses_id. Index by (tournament_id, player_id, seq) and by (tournament_id, result_id). A result ID identifies a particular version of a game or duel settlement. A request ID identifies a command that can write many entries. Do not make either column individually unique.
- Update balance and append the signed entry together. Every player balance must equal the sum of their deltas. No manual balance edit RPC. A losing ticket is already paid for.

## RPC interface

Read models never contain invite hashes or receipts. The app calls a typed RPC by name. Each read uses the exact named arguments below. Every write takes one named argument `p_request jsonb`. All 16 functions return jsonb in the Reply shape. Success returns data. A domain rejection returns a stable error code without any partial writes. A transport failure is separate and can leave the client unsure of the outcome.

| Read | SQL arguments | Allowed result |
| --- | --- | --- |
| get_state | p_tournament_id uuid | MyView for the current authenticated session. An unregistered session sees a limited recovery list and its own pending selection. Only show avatar availability for registration or lobby edits. Include reset_generation for every caller. Only the organizer has a Control block with reset_kind (test or live). |
| get_history | p_tournament_id uuid, p_player_id uuid | HistoryItem[] newest first for self or authorized organizer. Mask open stakes and all related edits, cancellations and derived balances for others. Reject during awards. |
| get_tv | p_tournament_id uuid, p_tv_invite text | TVView for a valid read-only link. No organizer or player privileges. |

Every write includes tournament_id and a fresh operation_id (UUIDs). Include reset_generation in join_tournament, edit_profile and all recover_access actions. Host commands also take control_version. InGame adds game_id and InDuel adds duel_id. Only the explicitly named actions are valid. Use the TypeScript Writes map for required arguments per action.

| Write | Caller and additional arguments | Effect |
| --- | --- | --- |
| join_tournament | Authenticated session, nickname, avatar_key, optional host_invite | Register or apply late. A valid organizer link creates the sole organizer in the lobby. Retain its hash for recovery. Reconnecting uses get_state. |
| recover_access | Unregistered caller with request and player_id, or host and host_invite. Organizer with approve or decline, request_id and control_version. | Request or decide player recovery, or reclaim the existing organizer profile. Never create a player or credit chips. |
| edit_profile | Self, profile_version, nickname, avatar_key | Edit only in the lobby. |
| manage_player | Host, player_id, action | Approve, decline, remove, withdraw or restore. Preserve existing assignments. Refund an open spectator ticket on withdrawal. A locked ticket stands. |
| tournament_step | Host, action, relevant game_id or result_id | Start, introduce, skip, start team, show schedule, issue chips, show or hide rules, undo latest result, finish, reopen or reset. |
| score_team | InGame, TeamInput | Record one legal action, exclusion list or undo. The server validates the action and derives the next persisted score and turn. |
| duel_step | InDuel, DuelInput | Advance, close, start, postpone, record availability or confirm a no-play settlement, hockey or memory result, undo a step or restart one player's timer. |
| write_bet | Self, duel_id, window_no, bet_version, set with pick_id and stake or cancel | Replace the current choice, debit only the difference or refund once. |
| submit_timer | Self, duel_id, attempt_no, elapsed_cs | Check the caller's own `state.attempts` number. Return `attempt_expired` for a superseded stop. Accept once. Release the group together. |
| submit_count | Self, game_id, count_version, total | Set a valid physical count during collection. No balance effect. |
| casino_step | InGame, action and row arguments where applicable | Start play, collect, correct, mark, record early exit, freeze for review or resume collection. Edit rows directly during collection. There is no `undo_step` action for casino counts. |
| confirm_result | InGame, duel_id explicitly null for team or casino | Settle exactly the reviewed draft, including awards, payouts or verified counts. No amounts supplied by caller. |
| award_step | Host, action with target_cm, player_id and length_cm, or place as applicable | Resolve ties, trigger each occupied place in order and publish automatically after the podium. |

After a successful write, use the acknowledgement and read the current view. Translate stable failure codes into Russian. Never return SQL errors. On stale input, refresh and have the user review the current action.

## Atomic writes

1. Resolve the authenticated actor and lock the target tournament row with `FOR UPDATE` for one short transaction. Check its successful receipts before phase and version guards. An exact retry by the same actor of the same RPC and canonical payload returns `duplicate: true` even after advancement. Reject conflicting reuse with `operation_conflict`.
2. Validate the actor, scope, phase, target, eligibility, inputs, available funds and applicable versions inside the lock. Use `control_version` for organizer actions. Advance it on changes that invalidate such actions, including group timer completion and invalidated reviews. Private individual stops, ordinary bets and provisional totals do not invalidate unrelated commands.
3. Check the current `window_no` and ticket version for a bet, the contestant's `attempt_no` for a timer, and individual versions for counts and profile edits. Never reject a different spectator's valid bet just because the first bet committed.
4. Commit state, balance changes, ledger postings and the receipt together. Key receipts by operation ID and retain only actor and function/payload fingerprint for this run, with the reset exception below. Roll back the entire command on failure. Leave no receipt for a rejection.

### Tournament reset

Use `tournament_step` with action `reset`, tournament ID, operation ID and the control version captured when the organizer opened the confirmation. Under the tournament lock, recognize an exact retry by its original actor and payload even after removal of the organizer profile. It acknowledges the previous success without repeating the reset. Reject conflicting reuse. A new reset requires the current organizer and the matching control version. Both tournament kinds and all phases are eligible.

In one transaction, detach the cursors and remove only this tournament's transactions, submissions, bets, duels, games and players. Clear recovery requests, ordinary operation receipts, result and correction state, TV rules and awards. Preserve reset receipts, the tournament ID, kind, both invitation hashes and Auth accounts. Increment the control version and reset generation. Return to the lobby with a fresh stage time and nine new pending game IDs in program order. There are no opening credits until registration. Roll back the whole operation on failure.

Accept a missing generation only on generation zero for compatibility. Reject a stale generation on registration, profile edits and access recovery with `stale_state`. Monotonic control versions and fresh game and duel IDs invalidate older commands. Never attach a new generation to an old retry. Notify affected sessions and TV to reread. On generation change clear old histories, forms, confirmations, pending operations and timer readings before allowing input.

## Access and recovery

For `get_history`, apply tournament, player and visibility filters first. Derive `HistoryItem.seq` from the visible entries for that player in posting order, then return newest first. Never copy the global `transactions.seq` into the response. Hidden activity must not create visible numbering gaps.

`Finish.entered_at` is the time the current awards step began. Update it on step changes only. Allow the next occupied reveal only after 10 seconds and a new organizer command. First place starts an automatic sequence. Keep the stored step at `first` until publication. Derive `podium` and its start time in the TV view without a write. The podium starts 10 seconds later and publication becomes due 25 seconds after the first-place trigger. On reconnect, resume from that timestamp and the current step. If podium playback has already ended, the organizer client reconciles publication and sends `publish` if still due. A reload must not restart playback or trigger a second publication.

Keep base tables private. Grant only the intended RPC access, constrain privileged function search paths and validate every caller. No service key in the browser. Use anonymous authenticated sessions for players. A registration link identifies only the tournament. Only the separate reusable organizer link permits organizer recovery. A TV token only authorizes its scoped view.

Allow recovery in every phase. For an unregistered caller, return only a list of eligible faces (active or withdrawn non-organizers), their own pending player ID and whether an organizer exists. Keep this separate from the personal screen so the awards embargo still holds. The organizer sees pending request IDs and corresponding player IDs, never requester auth IDs. No recovery data goes to TV.

Serialize `recover_access` with the tournament lock and standard operation receipts. For `request`, use the operation ID as the request ID. Allow one pending request per player and requester. Never replace a pending request silently. Revalidate the exact request, target and unregistered caller on approval. Keep requests without expiry until a decision or tournament reset. Remove invalid requests when their target is removed or requester joins. Declining preserves current access. A `host` action requires the tournament's matching secret and an existing organizer. Never merge two existing tournament identities.

On approval or organizer recovery, change only the existing player's auth binding and the necessary request, receipt and version metadata. Preserve the role, status, game state, bets, submissions, history and balance. Revoke the former binding in the same transaction. Notify the old and new sessions and the organizer to reread their permitted views. A disconnected old client must reconcile before acting. No change in another tournament. A previously consumed organizer hash cannot be reconstructed and needs separate private provisioning before that run can support link recovery.

Build views from allowed fields. Give ordinary players no control block. Hide open stakes, edits, cancellations and derived balance changes from other users, including organizer reports. TV shows pre-bet balances and the confirmed count until close. Counts are private to submitter and organizer. Withdrawn players retain their own settled history outside awards. Suppress personal history and balances during awards. Keep unpublished rankings in administrative controls only. Start this restriction at Hold'em confirmation, including the interval before finish and after a reopen. If the organizer reverses settlement, restore the pre-confirmation view without exposing the reversed closing balances in history. Release the final results on publication.

In the `get_tv` scene `locked`, always include `multiplier`. Use 2 or 3 from the available contestants before play. For a reopened forfeit or full absence, return JSON `null` and the original assigned faces. Never infer the multiplier from those faces. Both cases use the existing revealed ticket filter. Apply migration 031 before serving a client that requires this field.

Use public stage time for TV playback. A temporary rules overlay does not reset it. Both current and next scenes must be safe to show now. Return an empty revealed list before the first reveal. Never preload a hidden place. During a casino or duel result scene, `TVView.game` identifies the settled game even if the organizer has advanced. After the corrected result and standings, return to the saved introduction, schedule or reopened betting window as applicable.

After commit, Realtime sends audience-specific refresh hints only. No shared private sequence, timestamps, raw rows or individual timer progress. Read the scoped view on subscription, return to foreground and reconnect. Serialize reads per view with one pending refresh flag so older responses cannot overwrite newer state. Follow the [disconnect rules](02_goals_and_requirements.md#connection-and-recovery). Retry an uncertain operation with its original ID and payload only. Reconcile before another financial action.

The timer task carries only the caller's attempt number. A reconnect can send a pending offline stop only for that exact duel, contestant and attempt. Do not expose another player's start, stop or submission status before joint disclosure.

After migration, generate database transport types and narrow JSON at the boundary. [Acceptance checks](07_implementation_plan.md) must test real permissions, data visibility and concurrency separately from TypeScript.
