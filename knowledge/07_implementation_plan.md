# Implementation plan

Build all nine games in stages. Keep [tournament order](02_goals_and_requirements.md#program) independent of development order. Design can proceed in parallel, ideally one stage ahead. Use approved assets and check each complete screen against the [visual requirements](02_goals_and_requirements.md#visual-direction).

For each behavior, start with an executable acceptance example and failure case (ATDD). Demonstrate the relevant failure before writing production behavior, implement the minimum to pass, then refactor and rerun focused checks (TDD). Apply domain-driven design to rules such as eligibility, betting windows, attempts and settlements. Use the same vocabulary across [rules](02_goals_and_requirements.md), [storage and RPCs](05_database_and_rpc.md) and [types](06_typescript_contracts.md). Keep views separate from domain calculations. Exercise database invariants against isolated synthetic data, never the live run.

## 0. Prepare the baseline

Reconcile rules, decisions, state transitions, row and request shapes, acceptance examples and dependencies. Check seven tables and 95 columns, nine game codes, three reads and thirteen writes. Trace the [worked example](#thirteen-player-rehearsal). Keep type checks separate from database and device evidence.

## 1. Infrastructure, registration and lobby

Initialize the root app, shared components, repeatable database setup and fixtures. Connect anonymous sessions, roles, Realtime and recovery through `get_state`, `get_tv`, `get_history`, `join_tournament`, `edit_profile` and `manage_player`.

- Join with an organizer phone and another phone via the TV QR code. Reload in the same browser. Expect one organizer, the same roster and one 50-chip credit per active player.
- Race duplicate names and avatars. Exercise a pending request and repeated approval. Reject role escalation, a TV mutation, cross-run references and direct private table reads.
- Disconnect and resume. Verify the latest authorized view replaces stale data before controls unlock. Check the lobby at 16 players with long Cyrillic names.

## 2. Rum Pong

Implement opening, assignment, introduction, scoring, confirmation, history, ranking and corrections with `tournament_step`, `score_team` and `confirm_result`. Check wins, draws, exclusions and skips. A repeated confirmation after a lost response pays once. Reverse and correct before the next event while preserving a late arrival's credit and any participating teammate's earned award on withdrawal. Compare each balance to the sum of signed entries. Verify result playback, standings changes and manual advancement.

## 3. Internal Timer

Add `duel_step`, `write_bet` and `submit_timer`. Complete a pair and a trio with independent timers. Compare actual player, organizer and TV responses before and after disclosure. Include the organizer as a bettor.

- Accept two eligible simultaneous bettors. Race a bet against close. Either lock it with one debit or reject it without a debit. From 50, bet 20, edit to 10 and cancel for balances 30, 40 and 50. Reusing an operation ID with changed input must fail.
- Test withdrawal, reduced groups, forfeits, complete absence and postponement. Reject writes for retired windows. Replays preserve locked stakes. Restart only the affected contestant and reject their delayed reading. Preserve another contestant's completed or running attempt. Undo a mistaken full absence and verify that only refunds for that result are reversed. Exercise an offline stop with and without a restart.
- Repeat an individual restart after disclosure but before confirmation. Keep other readings and fixed places. Reject a stale confirmation. Leave a tied round visible until the organizer starts its replay. Test that an unrevealed bet stays private across refunds and later windows.
- Open the tournament in a fresh browser profile. Verify a player cannot take over a selected account without approval. Verify the organizer can return through the private link. Keep existing stakes, history, balance, role and assignments, including when recovering the organizer during a duel. Keep a request across reloads without expiry. Race approvals and verify revocation on the old device. Include a withdrawn player and the awards and finished phases. Reject a wrong organizer link and verify that opening the right one alone cannot move access.
- Correct across two windows after the upcoming bets are revealed. Check the [worked branch](#thirteen-player-rehearsal) and the last-chip case in the [acceptance examples](02_goals_and_requirements.md#proposed-checks).

## 4. Card Roulette

Complete block one with `submit_count` and `casino_step`. Verify allocations, shortage warnings, one credit at zero, private counts, early collection and organizer corrections. Accept an explicit zero and unchecked stacks. Reject missing counts. Retry confirmation and verify one posting per changed balance.

## 5. Tournament finish

Use `award_step` for disputed places, individual reveals and automatic publication. Finish early after a completed game. Reopen before the first occupied reveal and compare program position and ledger. Reject reopening once triggered. Reconnect a phone and the TV mid-ceremony and inspect payloads. Cover one and two occupied places. Recover publication after playback without another tap. Rehearse a full tournament on a clean separate fixture.

## 6. Remaining games in development order

| Order | Game | Focus and acceptance |
| --- | --- | --- |
| 1 | Blackjack | Reuse casino settlement. Apply departure rules, credit a zero once and allow differences against the house. |
| 2 | Memory | Draw the starter and handle Mini Memory. At 4-3-3 pay 80/20/20 and return 60 on a winning 20 bet. |
| 3 | Air Hockey | A three-way cycle repeats the round with locked bets. Confirm one overall settlement. |
| 4 | Bounce Pong | Align the application type with the shared field. Start with five cups per value. Test immediate review at 28 or above with cups left and on the last cup. Reject extra throws and undo the winning hit before confirmation. |
| 5 | Minesweeper | Balance teams and exercise scouting, extra turns and mini play. Undo a reveal and a scout to restore the turn and requests. |
| 6 | Texas Hold'em | Draw first action and reconcile early exits. Contributions 30/70/70 can pay 90/40/40 with no calculator posting. Collecting 450 plus 50 early matches 500 issued. Warn at 490. |

Recheck block one after shared changes. Exercise both stake sets, balanced reassignment, standings and manual progression. Closing a duel series pays no extra award.

### Shared regression cases

Use the [game contracts](05_database_and_rpc.md#game-contracts) to exercise each new action through its real RPC and read views. Compare the organizer, player and TV payloads after a reload as well as the initial update.

- **Memory and Air Hockey.** Edit a bet, then postpone before disclosure. Check that no history entry, balance change or sequence gap reveals the old choice to another user. Reveal the replacement window and verify only its final confirmed bets. Repeat a correction after disclosure. For a trio reduced to two before play, verify 2× and refund the absent pick. Keep 3× for a played trio that needs a two-person Mini Memory tiebreak.
- **Bounce Pong and Minesweeper.** Undo the last scoring action and check the active side, score, turn counts and remaining resources together. No ledger entry may appear before confirmation. Retry confirmation and verify one award per eligible teammate.
- **Blackjack and Hold'em.** Include an early collection exactly once. Distinguish a missing total from zero and reject a count of 63. A discrepancy against the house is allowed in Blackjack. A poker discrepancy warns the organizer. After a correction, compare the ledger to opening balances including any original credit.

## UI kit integration

Use the [final UI kit](03_decisions.md#2026-12-31---final-ui-kit) and the private source index. Work against the current application and preserve concurrent game changes. Keep existing state, authorization, RPC payloads, scoring, undo, recovery and broadcast timing intact. Treat a missing feature such as the private guide as a separate behavior change. Do not simulate it with decorative controls.

| Existing application surface | Kit components and runtime checks |
| --- | --- |
| ProfileForm, AccessRecovery, Roster and the TV lobby | Brand, portrait grid, fields, actions, list rows and decorated header. Check registration, recovery, full capacity and the real QR link. |
| SpectatorBet, OutstandingBets and DuelOrganizer | Adaptive pair or trio, stake segments, bet summary and pinned organizer action. Preserve private choices, locked windows and combined roles. |
| TimerBroadcast, Stopwatch and duel controls | TV duel cards, grouped tickets, match strip, timer and result states for Internal Timer, Memory and Air Hockey. Keep attempts private until disclosure. |
| RumControls and RumBroadcast | Team scores, shared field, turn, exclusions and review for Rum Pong, Bounce Pong and Minesweeper. Preserve undo and signed scores. |
| CountInput, CasinoSheet and HoldemPot | Numeric states, chip, count rows and warnings for Card Roulette, Blackjack and Hold'em. Keep the optional calculator separate from settlement. |
| History, standings and awards | Transaction rows, two-column table, measurement controls and decorated podium. Preserve the publication deadline and hidden results. |

1. **Foundations.** Start with the shared CSS in `src/registration/views.module.css` and existing React views. Map the [palette](03_decisions.md#2026-12-30---approved-palette), [type roles](03_decisions.md#2026-12-30---typography-baseline) and [dimensions](03_decisions.md#2026-12-30---grid-and-component-dimensions) once. Verify PT Serif Bold with Cyrillic and use system UI for controls. Keep ruby for decoration, gold for selection and primary actions, and the error color for validation. Check artwork permissions and the production build separately. Development-only portraits and initials cannot prove that approved assets ship. Keep private originals and working links out of Git.
2. **Reference states.** Compare registration, the full lobby and the same open duel on phone and TV first. Reuse buttons, fields, player cards, stake segments, score cards and rows. Include pressed, focused, selected, disabled and error states. Pair a checkmark with selected styling. Distinguish net winnings from gross returns and keep the organizer's pinned action separate from personal betting.
3. **Remaining views.** Apply the same components to game controls, chip counts, history, results and awards. Reuse team scoring for Minesweeper, including negative scores, remaining resources and mini rounds without scouting. Keep chip reconciliation and any optional Hold'em payout help distinct. Use the approved guide, Bounce Pong and duel examples where applicable. Reuse the full, compact and mark-only branding at suitable sizes. Keep decorations outside data and interaction areas.
4. **Phone checks.** At 360 and 390 px verify 16 px margins, 156 and 171 px paired cards, stacked trios, long names and larger text. Test 44 px numeric fields with zero, a valid multiple of five and an invalid 123. Keep the error below the field. Check keyboard focus and at least 44 × 44 touch targets. With 0, 1 and 14 outstanding names, keep the close action accessible and choices private.
5. **TV checks.** At 1280 × 720 keep 48 px clear on every edge. Fit 16 standings rows without scrolling. Test long Cyrillic names, four-digit balances and rank changes of ±15. Before closing show only the confirmed count for spectator activity. After closing test 8/6, 14/0 and 5/4/4 distributions with every bettor, pick and stake visible. Adapt columns to density. Keep all three tied match results and locked bets until replay starts.
6. **Evidence.** For changed behavior start with failing acceptance and focused tests. Run affected tests and the production build. Compare full application captures with the corresponding Figma states using synthetic data. Report viewport, revision, discrepancies and remaining gaps for independent UX review. Check reduced motion, physical phones and a 65-inch TV beyond five metres during rehearsal.

## 7. Readiness rehearsal

Play the complete program in tournament order with 12 and 16 synthetic players and compare with manual scoring. Run the odd-count example too. Test reconnects, TV reload and organizer recovery. Check iPhone Safari, Android Chrome and a laptop driving a TV over HDMI. Verify QR scanning, long names, large text, the organizer's combined controls, timer privacy, sound, reduced motion and full standings at viewing distance. Obtain independent visual review.

Run a four-hour test with both roles on the intended site. On iPhone Safari and Android Chrome, check foreground use, backgrounding, a closed tab, a browser restart and recovery after a network interruption. Reopen the same player link in the original profile. Check identity, organizer permissions, balance, history and live updates after each return. Verify a single entry credit. Check timer recovery separately from session persistence.

Before release verify access and authorization, the intended revision, separate links and sessions, private credentials and an untouched live ledger. Never reset an active tournament. Duplicate payouts, balance loss, leaked bets, incorrect reveal order or failed recovery block readiness. Report missing evidence separately.

## Thirteen-player rehearsal

Use controlled draws in tests only. B, C and D are among the six losing teammates. B and C play first, the trio is elsewhere, and D is eligible to bet on the first two pairs. Only D bets on the main path. All groups play without absences.

| Checkpoint | Total available chips |
| --- | ---: |
| 13 opening credits of 50 | 650 |
| Seven team awards of 40 | 930 |
| D stakes 20 on B | 910 |
| B wins 40 and D receives 40 gross | 990 |
| Four further pairs at 40 and one trio at 60 | 1,210 |
| One casino closing count is 10 below opening, others unchanged | 1,200 |

Immediately after the first pair, B, C and D have 90, 50 and 70. D's own later result is separate.

**Correction branch.** From 990, D stakes 20 on the next pair. Reveal bets. Undo the first result before the next start. Refund 20 first, reverse the 40 award and 40 return, then award C 40 instead. The original stake stays spent. Expect B 50, C 90, D 30, total 950 and a fresh empty window. Repeat after the next start and expect rejection without changes.

## Dependencies by stage

Resolve these before implementing the affected paths. The [approved types](06_typescript_contracts.md) remain unchanged pending any contract decisions.

- **1.** Final visual acceptance depends on approved layouts and cleared artwork. The [history checks](03_decisions.md#2026-12-30---test-environment-history-and-awards-recovery) use synthetic postings. Repeat them with actual bet commands in stage 3, interleaving two players and checking that unrelated entries, hidden edits and cancellations leave no gaps in visible numbering.
- **3.** Verify the [individual attempt contract](05_database_and_rpc.md#duels) with delayed submissions, joint disclosure and an explicit tiebreak start.
- **5–6.** Keep the [awards recovery checks](04_current_status.md#engineering) when adding the last game. Retain the Hold'em privacy checks with actual settlement. Check both TV scenes, personal results, balance changes and history before and after the ceremony.
- **7.** External provisioning, hosting, device rehearsal, independent visual acceptance and release each need their own evidence.
