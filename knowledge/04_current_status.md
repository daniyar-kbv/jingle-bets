# Current status

**Active** - Stages 1–6 and [UI integration](#ui-integration) are on main. [Stage 7](07_implementation_plan.md#7-readiness-rehearsal) has completed the Mac browser runs, hosted Supabase setup and Pages deployment. The [device checks](#stage-7-device-checks) covered the hosted test run. The timer and interface updates on main have not been deployed. Final acceptance remains open.

## Stage 7 Cloudflare Pages

On 2026-12-31 Cloudflare Pages Free received the [loading and recovery update](https://github.com/daniyar-kbv/jingle-bets/commit/97f320197139b0a4bace9282e8d20d0ff4939cd4) after the portrait-only registration change. The stable site served the expected JS and CSS for the test organizer and TV. The production build and 123 focused tests passed. Independent review accepted first-load and reconnect feedback, visible retry actions at the end of a full roster, avatar states, the lock action at 0/14, 8/14 and 14/14, and the 16-player standings legend. Paired cards grew without clipping wrapped text.

The initial upload used the production build from [ad6d858](https://github.com/daniyar-kbv/jingle-bets/commit/ad6d858da432ce504bb3dda493bb8bd68f762f55) through Direct Upload. Future deployments require an explicit upload. The type check passed and a fresh build matched the hosted Supabase test build byte for byte. The 29-file archive contained only the static client, web artwork, fonts and licenses. The public client configuration points to the Stockholm project. The private role links and secret keys were excluded.

On the stable Pages origin the built-in Mac browser loaded the registration screen with all 20 portraits, the logo and both PT Serif subsets. The test organizer recovered control, reloaded and retained one opening credit of 50. The TV lobby showed both synthetic participants and followed two name edits without manual refresh. Its registration link matched the test player URL with only the tournament parameter. No live tournament link was used. See the [initial hostname checks](staging-production-issues.md) for the separate deployment URL.

## Stage 7 device checks

On the stable origin at 97f3201, the owner scanned the test QR with an iPhone and returned to the existing profile with 50 chips. In regular Safari on iOS 27.2.1, the keyboard, Cyrillic draft, last avatar and cancel action were reachable during profile editing. Cancelling left the profile unchanged.

The hosted test tournament started with three participants. After switching from Wi-Fi to 4G, a simulated Rum Pong win updated the phone from 50 to 90 without reloading. History showed +50 and +40 exactly once. After Wi-Fi was restored and the Safari process restarted, the same profile, balance and entries returned. The next game appeared automatically. In a reduced pair the iPhone and Mac recorded separate stops, with no first reading visible on TV or to the organizer before the second stop. Standings ended at 130, 90 and 50. The phone incorrectly continued to report that measurements were pending during review. See the [local correction](#stage-7-follow-up-checks).

Four-hour continuity, physical chip inventory and HDMI viewing distance were excluded from this rehearsal. The device run used only the test tournament.

## Stage 7 hosted Supabase

On 2026-12-31 a new Free project received migrations 001–031 from [a2bc019](https://github.com/daniyar-kbv/jingle-bets/commit/a2bc019494498130da94dcac101693bfcfbeac74) in one SQL Editor transaction. Each migration was checked against its source digest after removing outer transaction wrappers and recorded as one SQL batch in migration history. The dashboard showed migration 031. The database check found seven private tables, 95 fields, 16 authenticated RPCs and only `get_tv` executable by the unauthenticated role. Anonymous sign-in is enabled. Realtime allows private channels only.

Both tournaments started in the lobby with nine pending games each. The live tournament remained empty with no ledger entries. The initial test lobby contained two synthetic profiles with one entry of 50 chips each. The [device run](#stage-7-device-checks) subsequently advanced the test tournament. Use the private organizer link to recover control on the Pages origin. Keep the role links out of Git.

The locally served production build connected to the hosted test tournament from three separate Mac browser origins. Only the organizer saw tournament controls. TV showed the roster, the registration link carried only the tournament parameter and an invalid TV invitation was rejected. After reloading all clients, both identities and balances persisted. A player rename reached the organizer and TV without manual refresh.

A rolled-back 16-player database fixture checked the timer transition from pair five to six. The domain function rejected an advance at 4,999 ms, opened one window at 5,000 ms and rejected a duplicate. Both lobbies and ledger counts were unchanged after rollback. The browser recheck is recorded below.

## Stage 7 local browser checks

On 2026-12-31 the built-in browser on Mac used the local production build at [3e52824](https://github.com/daniyar-kbv/jingle-bets/commit/3e52824c7fe692e6de41ca782941262c09a7f52a), local Supabase and separate browser origins for synthetic participants and TV. The UI was the only test surface. A running expected balance was compared with every player's visible balance after settlements. The histories below count visible signed entries and check each resulting balance, including exactly one opening credit per player.

| Players | Scope | Expected and observed totals | History entries |
| --- | --- | --- | ---: |
| 12 | All nine games, two tied measurements, second attempt and awards | 600 at entry, 1,090 after Roulette, 2,510 at publication | 53 |
| 13 | [Worked example](07_implementation_plan.md#thirteen-player-rehearsal), early finish and reopening at the next introduction | 650, 930, 910, 990, 1,210 and 1,200. Correction reached 950 and returned to 990 after restoring the first winner. | 38 |
| 16 | All nine games, 14/0 and 8/6 bet reveals, repeated Mini Minesweeper setup, zero balance and one casino credit | 800 at entry, 1,730 after Roulette, 2,380 at Blackjack issue, 3,695 at publication | 120 |

For 13 players the first trio was postponed to put a pair first. Reversing the confirmed duel refunded the next ticket. Confirming the correction reopened an empty window. Restarting one timer preserved the other reading. After the next start the previous correction action was unavailable. Both full runs matched personal places to TV standings. The final tables fit 1280 × 720 with 48 px margins on all sides. In the 16-player run the podium appeared about 10 seconds after first place and the final standings about 25 seconds after first place.

A separate four-player run covered tab reopening, anonymous identity, rejection and approval of recovery, revocation of the former player and organizer sessions, QR link scope, live updates, private bets and a postponement refund. No physical QR scan was performed.

**Playback observation.** In the 16-player timer series, one attempt to advance from pair five to six produced an action unavailable message. The next click opened the expected window. Balances and final histories reconciled. The symptom did not recur in the remaining timer, Hockey or Memory transitions. In a focused 16-player recheck, the first click at about 5.51 seconds opened pair six correctly. The cause remains unknown.

## Stage 7 follow-up checks

The Mac browser used isolated local Supabase fixtures and controlled network failures. These targeted scenarios supplement the full runs above.

- A lost bet reply triggered two requests and one debit of 20. A stop made offline was accepted once on the original attempt and discarded on a replaced attempt. The fifth pair settled with a group balance of 980 matching the ledger. A late player received 50 once, joined betting without changing the lineup and retained the original ticket when a disconnected edit arrived after closing. Showing and hiding public TV rules preserved the duel.
- Correcting Hockey refunded a disclosed Memory ticket, restored the original trio and opened an empty window. A simulated two-player Mini finish retained a 3× payout for the original trio. Early finish and reopening after the last Memory group preserved 590 across five players. A separate ranking example followed 50 → 60 → 80 and sixth → fifth → third. TV showed +20 and ↑2. The phone hid the rank.
- With two active players the TV held the podium while the organizer was disconnected. Reconnection published once. An independent local SDK run with one active player excluded three higher withdrawn balances, locked reopening at first place and preserved all nine ledger entries totaling 280 through post-finish player and organizer recovery. The old sessions lost access. This last sequence was checked through RPCs and Realtime.
- Ten local SDK participants exercised hidden and revealed refunds across Roulette, Hockey and Memory. The Hold'em check reconciled 59 ledger rows, one credit, an early collection, zero versus missing input, refusal of 63 and the sequence 1,015 → 1,005 → 1,015 → 1,015.

**Cold Realtime observation.** A fresh local Supabase installation at 97f3201 applied migrations 001–031 in order, with seven tables, 95 fields and the expected grants on 16 RPCs. In the first run 114/115 database tests passed. A private restart notification was recorded just before the replication slot existed. After the slot became active all 115 passed. The same test missed a notification on first use of the existing stack. A connected client may miss the first update during startup. Returning to the foreground or reconnecting fetches a fresh view. In a separate local transport check a restart before subscription produced no delivery. The single read on subscription retrieved attempt two with the original target. This does not establish automatic recovery from a missed event after connection. No hosted failure was observed.

**Timer update.** [6a2a927](https://github.com/daniyar-kbv/jingle-bets/commit/6a2a9273e30c7bc875107edf9b50e6bd14d35e03) adds migration 032 and corrects the phone acknowledgement. The production build, 111 registration and phone tests, and 22 local timer database tests passed following the Realtime recheck. Seeded draws covered every target from 10 to 30, replay exclusions and older out-of-range targets. A technical restart preserved the shared target. With a target of 30 seconds the Mac browser accepted 31.46, hid the reading until both stops and displayed an error of 1.46. Independent review accepted the single-line acknowledgement at 360 and 390 px. An independent clean installation recorded all 32 migrations and retained the same schema counts and exposed RPCs. The private draw function was unreachable through the public API and neither client role had schema access. Both new range tests passed there. Hosted Supabase and Pages have not received this update.

## Engineering

The [Bounce Pong source](https://github.com/daniyar-kbv/jingle-bets/commit/c6f72d4087a05ea380565a3a5b5027054a91bd04) on main implements the [shared field and immediate win](02_goals_and_requirements.md#game-rules). The published code stores the previous score and draft for each Bounce Pong undo step. The [Minesweeper types](06_typescript_contracts.md) for mine counts and undo frames are implemented in the [Minesweeper source](https://github.com/daniyar-kbv/jingle-bets/commit/f81da75a4eeed8bacdd2289f8c250f98f752fade) on main.

The [rules](02_goals_and_requirements.md), [architecture](03_decisions.md#2026-12-30---application-architecture), [database and RPC specification](05_database_and_rpc.md), [TypeScript definitions](06_typescript_contracts.md) and [implementation plan](07_implementation_plan.md) cover all nine games. [Open contract and test dependencies](07_implementation_plan.md#dependencies-by-stage) remain scoped to their stages.

The documented type blocks passed TypeScript 5.9.3 strict checking with positive and negative examples. The revised recovery contract specifies seven tables, 95 fields, nine game codes, three reads and thirteen writes. Published stages 1 and 2 use the original 94 fields. The [13-player rehearsal](07_implementation_plan.md#thirteen-player-rehearsal) now includes a local continuation through the remaining games and final standings.

The [stage 1 source](https://github.com/daniyar-kbv/jingle-bets/commit/1743e5bf170a89166ebc02935fc4a727c000396e) on main includes anonymous registration, profiles, organizer actions, history, Realtime updates and the read-only TV lobby. At this revision the local schema has seven private tables and six public RPCs. Eight application tests and ten integration tests passed, and the production build compiled. The integration checks used isolated synthetic tournaments on local Supabase, including competing registrations, one-time credits, role checks, private history and notification scope.

In the built-in browser, separate sessions registered, the TV roster updated without a reload and the controls locked during a local gateway outage. On recovery, the balance and open history refreshed together. At 1280 × 720, all 16 synthetic players and the QR code fit without scrolling, with 48 px TV padding. At 360 and 390 px, the profile grid retained all 20 avatar options and long labels wrapped without isolated final letters. These checks cover the functional stage 1 screens only.

The [stage 2 source](https://github.com/daniyar-kbv/jingle-bets/commit/3cef6de4c21c882b9f8a4906fd38b63bf974a6fc) on main adds `tournament_step`, `score_team` and `confirm_result`. The local build passed with 13 application tests and 13 database tests. In local Supabase, 13 players started with 650 chips and seven winners brought the total to 930. Concurrent confirmations and a retry paid once. Other cases covered draws, exclusions, skipping, late admission, withdrawal, draft undo and reversal of the last result.

The organizer can score without opening the participant list. The tournament menu shows pending requests and contains the roster during play.

In a separate 16-player run, the built-in browser showed both teams and the full first table at 1280 × 720. Eight winners shared first place with 90 chips (+40). The others shared second with 50 (0). No rank arrows appeared. Withdrawal and restoration changed the open table from 16 to 15 and back without a reload. Correcting the winner after manual advancement reversed eight awards and credited the other team. All 16 balances matched their individual histories, totaling 1,120. The TV resumed the Internal Timer introduction. Given a synthetic previous table with the positions swapped, the database and React rendered eight increases and eight decreases of one place.

The [stage 3 source](https://github.com/daniyar-kbv/jingle-bets/commit/bfd0d46a43c83cc7a4f5f7daea201ec41bfea50e) on main adds `duel_step`, `write_bet`, `submit_timer` and `recover_access`. The production build, 28 application tests and 34 local database tests passed. Replaying the migrations in isolated schemas produced seven tables, 95 fields, 13 public functions and the same function bodies as the local test database. A rehearsal through local Supabase RPCs used 13 anonymous clients, five pairs and a trio. From 930 chips after Rum Pong, one winning stake of 20 on a pair and all six duel results brought the total to 1,210. Every balance matched its ledger after each settlement. TV standings included rank changes after the first duel. Separate tests covered the 950-chip correction branch, competing bets, hidden refunds, locked bets through tiebreaks, 3× and 2× forfeits and reversals after spending the last available chips.

In the built-in browser, a synthetic pair revealed both readings together. Restarting only the organizer's attempt after disclosure kept the target and the other player's reading, hid both times and changed the winner after the replacement arrived. The winner received 40 once. One organizer panel remained through opening, postponing and starting a duel. These are functional checks of provisional screens.

In-memory tests on local Supabase preserved each role and a single entry credit across four client recreations and explicit session refreshes. In the built-in browser, both identities and an undecided request survived reopening tabs. After 90 minutes, both sessions refreshed. The organizer retained control through the ordinary tournament link in the original browser profile. The player retained 90 chips from one entry credit and one award. Advancing to the next duel updated both screens. See the later [iPhone restart check](#stage-7-device-checks).

Local stage 3 tests covered repeated organizer recovery, player approval and rejection, withdrawal status and simulated awards and finished phases. After approval, the former session lost its open history and balance without a reload. Component tests simulated lost stop requests and replies. The phone reconciles before retrying once with the same operation ID. A further failure offers a manual retry. Changing player, duel or attempt discards the pending measurement.

The [event rules](02_goals_and_requirements.md#temporary-absence) assume contestants stay until their timer duel ends. A withdrawal during an active attempt leaves the duel waiting for a reading. In a local database check, restoring the player and restarting their attempt preserved the target and the other attempt. The duel reached review. A separate access transfer during play rejected a delayed stop from the old session and accepted the replacement once.

The [stage 4 source](https://github.com/daniyar-kbv/jingle-bets/commit/28c1a43715f8b4df6e8e3ea59b7b2fa901c3b9de) on main adds `submit_count` and `casino_step`. The production build passed with a Vite size warning for the 505 kB JavaScript bundle. All 32 application and 41 local database tests passed. Replaying migrations 001–019 reproduced seven tables, 95 fields, 15 public RPCs and the same function definitions. Tests covered private updates, competing edits, correction playback and a clock shift outside playback.

In the 13-player rehearsal, 1,210 chips remained on the ledger while the sheet showed 1,200. Confirmation and a retry posted a single change of -10. All balances matched their histories. An unchanged sheet produced no entries on confirmation, reversal or reconfirmation. Allocation checks covered 105 sets of 16 balances against the specified inventory. The physical set still needs a count.

In the built-in browser, a four-player run included one 10-chip entry credit and one early collection of 40. The form rejected 63. A player submitted 60 and the organizer corrected it to 65. The balance stayed at 80 until confirmation. A missing amount blocked review. Entering zero allowed review with all boxes clear. The TV showed only the rules during collection. After advancing to the Minesweeper introduction, reversing the result restored the player's 80. Correcting the count to 70 and confirming again brought the total to 160 including the withdrawn player's 40. The TV showed the revised standings and returned to the introduction automatically.

The [stage 5 source](https://github.com/daniyar-kbv/jingle-bets/commit/3a8ab640807d3f9a334355348d2c742c0f652919) on main adds `finish`, `reopen` and `award_step`. All 41 application tests and 55 local database tests passed. The production build passed with a 512 kB bundle warning. Replaying migrations 001–022 reproduced seven tables, 95 fields and 16 public RPCs. Tests covered one to three occupied places, lost responses, organizer recovery and the privacy of a simulated final Hold'em settlement. The stage 6 check below uses the actual settlement.

The 13-player rehearsal continued from 1,200 chips. Three players tied on 130. With a 50 cm target, only 49.8 and 50.2 advanced to a retry. The player who measured 50.3 returned to compete for second and won it. Both players on 110 shared fourth. All 13 personal results matched the TV table. Reopening before the ceremony and retrying publication left the ledger unchanged.

In the built-in browser, starting awards hid an open history. The organizer confirmed each measurement and triggered each place. Reloading during the first-place reveal and podium preserved the timeline. The TV showed the podium after 10 seconds and the table after 25 seconds. In a separate one-place run the organizer closed the tab. The TV stayed on the podium until the organizer reopened the tab after the deadline. Publication then completed without another tap. A withdrawn player could inspect their own history and received no place.

The [Blackjack source](https://github.com/daniyar-kbv/jingle-bets/commit/84fc369de0859503123c59bbad1bff8c6fc848b0) on main reuses Card Roulette issuance, private counts and settlement. All 44 application tests and 60 database tests passed. The production build passed with a 513 kB bundle warning. Replaying migrations 001–023 reproduced seven tables, 95 fields, 16 public RPCs and matching function bodies. Tests covered early collection, restoration, competing confirmations and TV playback after correcting either casino.

In the 13-player run, Blackjack took the total from 1,200 to 1,220. Retrying left it unchanged. Reversal restored 1,200 and a corrected count brought it to 1,210. Card Roulette remained intact and every balance matched its ledger.

In the built-in browser, three active players received 130 chips including one 10-chip credit at zero. The form rejected 63. Closing counts of 70, 50 and 0 stayed off the TV until confirmation. The organizer gained 20 and the withdrawn player kept 40. Reversing and confirming again from the Bounce Pong introduction preserved the single Blackjack credit. The TV announced Blackjack, showed the standings and returned to Bounce Pong.

At the Blackjack revision, the [documented TypeScript definitions](06_typescript_contracts.md) match [the application types](../src/contracts.ts) apart from formatting and the source header. The 16 [RPC names and parameters](05_database_and_rpc.md#rpc-interface) match the public function declarations in migrations 001–023 and the [generated bindings](../src/database.generated.ts). This comparison covers signatures only. The remaining stage 6 actions still need their own implementation and functional checks.

Memory reuses the duel schedule, betting windows and settlement. All 55 application tests and 77 local database tests passed. The production build passed with a Vite warning about a 518 kB chunk. Replaying migrations 001–026 reproduced seven tables, 95 fields and 16 public RPCs with matching function bodies. Memory storage types matched the documented definitions under strict TypeScript checking.

In a 13-player rehearsal through both casinos, five pairs and one trio played from the lowest balances up. No player repeated their Internal Timer trio assignment. The total rose from 1,210 to 1,960 with five winning stakes of 30 on pairs, one winning stake of 40 on the trio and 520 in awards. Each ledger matched after every confirmation and retry. A mid-game departure preserved the starter, 3× return and both 20-chip awards for shared second. Early finish became available after the last group.

Correcting Blackjack or Internal Timer after intervening skips refunded locked Memory bets before reversal and reopened an empty window with the same opponents. An old window could no longer accept a stake. In a separate privacy check, an edit from 40 to 10 and a postponement left the organizer's view of the bettor's history unchanged. After a new bet changed from 20 to 30 and betting closed, only the final 30 appeared, without a sequence gap.

In the built-in browser, a three-player group closed with no bets. Reloading the organizer, participant and TV screens preserved the starter and saved places. Two undo actions restored the previous winner and then a blank draft. A confirmed 1, 2, 2 result awarded 80, 20 and 20. The TV showed the updated standings before manual advancement to the Hold'em introduction.

In a 16-player run at mobile viewport sizes of 360 × 780 and 390 × 844, the organizer could scroll the outstanding list while keeping the close button visible. The list disappeared at 14 of 14 without a reload. The TV hid individual bets until betting closed, then displayed all 14 at 1280 × 720 without scrolling.

Air Hockey checks covered all eight combinations of three match winners. Six produced distinct places and two required a full replay. Undo restored the last pairing before a replay and stopped at the start of the new round. Two consecutive ties left the ledger unchanged. Correcting a settled trio to a tie and replaying with a different winner reversed the original payout.

At the Air Hockey revision, all 65 application tests and 82 local database tests passed. The production build passed with a Vite warning about a 523 kB chunk. Replaying migrations 001–027 in isolated local schemas reproduced seven tables, 95 fields and 16 public RPCs. Function bodies matched the local installation. The documented TypeScript definitions passed strict checking and matched the application except for the pending Bounce Pong change.

In a 13-player run after Roulette, five pairs and one trio added 260 in awards and 90 in net betting winnings. The total rose from 1,200 to 1,550. Correcting Roulette with the first Hockey window locked refunded the stake once and reopened an empty window. After Blackjack, a Bounce Pong skip and Memory, all individual ledgers matched the 2,310 total. Undisclosed edits and postponed picks stayed private.

In the built-in browser, the organizer, player and TV reloaded during a three-way tie. The organizer undid the last match, restored the tie and started a replay. Two wins by one player still required the third pairing. The winning spectator's history showed one debit of 20 and one return of 60. The player in second place gained 20. The TV showed standings and waited for the organizer.

At 1280 × 720 the TV showed all 12 bets on one trio member alongside a tied round, and all 14 bets on one player in a pair. The shared layout also fit 12 long Cyrillic names and stakes at closing and during Memory without overlap or scrolling.

All 73 application tests and 95 local database tests passed for Bounce Pong and the earlier stages. The database suite used two workers with unchanged time limits after 15 timeouts at default concurrency. The production build passed with a 526 kB chunk warning. Replaying migrations 001–028 reproduced seven tables, 95 fields, 16 public RPCs and the same function bodies as the local database.

In local Supabase, Bounce Pong continued at 25 to 26 and stopped at 28 to 26, 28 to 27, 28 to 20 and 31 to 20. Each throw kept the scores and remaining cups worth 55 in total. Undo restored award eligibility first and then the winning cup and turn. Retrying confirmation paid each eligible winner 80 once.

For 13 players, the team balance difference matched the minimum over all 1,716 possible splits. Skipping Blackjack preserved the last Air Hockey duel as the standings baseline. In a separate run, reversing Bounce Pong during a locked Memory window refunded the stake and reopened an empty window with the same groups. All balances matched their ledgers after all six groups.

In the built-in browser, the TV showed both eight-player teams and the shared counts at 1280 × 720. At 360 × 780 and 390 × 844, the organizer could see the score, all five throw buttons and undo above the rosters. Reloading restored the 25 to 0 score and the exhausted row. The TV rules overlay preserved the game. After confirmation at 28 to 0, eight awards took the total from 840 to 1,480. The TV showed the standings until manual advance to Memory.

With Minesweeper, all 81 application tests and 109 database tests passed locally using two database test workers. The production build passed with a 531 kB chunk warning. Replaying migrations 001–029 in isolated schemas reproduced seven tables, 95 fields, 16 public RPCs and the same function bodies. The documented types passed strict TypeScript checking.

Independent local RPC checks covered all 16 ordered outcome pairs at the end of regular play, in extra play and in Mini Minesweeper, including undo. A score of −14 beat −16. Impossible outcomes preserved the current turn and scouting state. An additional 13-player run continued from Roulette through Memory to the Hold'em introduction. Correcting Minesweeper after Hockey betting closed refunded the stake and reopened an empty window with the same groups. The final 3,070 chips matched the individual histories.

In the built-in browser, 16 players completed 12 regular and four extra pairs of turns. Two matching defusals reset the mini boards and scores. Undo restored 5 to 3 and the last hidden mine. Reloading preserved the award exclusion. Undoing the exclusion and then the last reveal restored the turn. Eight awards of 40 brought the total from 800 to 1,120. At 360 and 390 px the phone showed complete counter labels. Both teams and the standings fit the 1280 × 720 TV viewport with long Cyrillic names.

The [Texas Hold'em implementation](https://github.com/daniyar-kbv/jingle-bets/commit/2c0d3f51e18b48da233e4828db1a9fd2242bdd0c) passed 103 application and 114 database tests. The production build passed with a 540 kB chunk warning. Replaying migrations 001–030 reproduced seven tables, 95 fields, 16 public RPCs and the same function bodies. The public parameters and strict TypeScript contracts matched.

An independent calculation in units of five matched 26,885 valid Hold'em distributions. The calculator also rejected 535 cases with no eligible winner. In the built-in browser the 30/70/70 case marked both folded players, withheld payouts and paid 90/40/40 after correction. Raising the last contribution to 100 returned 30 separately. Clearing the calculation left player balances unchanged.

In a 13-player local run, Roulette, Minesweeper, Air Hockey, Blackjack, Bounce Pong and Memory led to Hold'em with 3,070 chips. Twelve closing counts plus 210 collected early matched the issued total. Reopening the tournament, reversing settlement, correcting two counts and confirming again preserved the first player and total. All balances matched the ledger. Until publication the TV showed only announced places and personal histories stayed closed. After publication twelve active players had ranks and all thirteen could read their histories.

In the built-in browser, collecting 490 against 500 triggered a warning. Correcting one count restored 500 including the 50 collected early. Confirmation closed an open history, and reloading kept balances hidden. The TV moved from first place to the podium and the final table automatically. The winner's phone showed first place and 200 chips. At 360 and 390 px the count table and edit controls fit the screen. The 16-player case included long Cyrillic names and a change of −1,310.

## UI integration

The [revised phone and TV interface](https://github.com/daniyar-kbv/jingle-bets/commit/70a7ae3de8015d10e5976ca22459d51e9d3da42d) uses native system text, seven SF Symbol exports and the existing PT Serif Bold headings. All 159 application tests passed. The local production build included the logo, 20 portraits, chip, ornaments, icons and both PT Serif subsets. Vite warned about a 578 kB JavaScript chunk. No database or RPC changes were needed.

Independent browser checks at 360 × 780 and 390 × 780 confirmed that the final participant's menu opens within the list and receives the tap. The history and availability controls clear the pinned action. When Realtime delivered a stake or cancellation ahead of a delayed response, one indicator remained visible and input stayed blocked. The ledger recorded exactly −20 and +20. Five additional component checks verified the final progress wording during registration, betting, editing a bet, cancellation and retry.

Independent visual review closed all reported issues for the inspected screens. At 1280 × 720, all 16 team members were visible after the entrance animation. The standings showed only nonzero movement next to each place. The review covered browser captures. The [earlier device run](#stage-7-device-checks) used the hosted client.

The [integrated application](https://github.com/daniyar-kbv/jingle-bets/commit/0338d327f7639d2cc162fd531973c76dc78db1dd) uses the approved components across registration, recovery, lobby, participant management, betting, all nine games, history, standings and awards. At that revision all 120 application tests and the local production build passed. Vite warned about a 565 kB JavaScript chunk and Lucide module directives. The UI change left the database and API contracts unchanged.

The production build includes the 20 portraits, shared logo, chip and five decorations from [sanitized artwork](../assets/sanitized/ui/logo.png), both PT Serif Bold subsets and distribution licenses. The built-in browser loaded all 20 portraits from the build. Three web copies omit an incorrect PNG gamma tag that washed out their colors.

Synthetic phone checks at 360 and 390 px covered registration and betting. Paired cards measured 156 and 171 px respectively. Trio cards stacked. The organizer could close betting with 0, 1 or 14 outstanding names. Inputs kept their 44 px height for 0, 120 and invalid 123. Opening history moved focus to the panel below the roster.

At 1280 × 720, sampled TV scenes for all nine games, a 16-player lobby, standings and podium kept 48 px margins without scrolling. Checks included 14 private tickets before closing, disclosed 8/6, 14/0 and 5/4/4 splits, all 13 tickets on one contestant during a trio, a tied hockey round and Bounce Pong at 25–20, 28–20 and after undo. The two empty groups stack when a large trio bet list would crowd the match results.

The first follow-up review accepted all three high-priority findings and five of six remaining findings after the [visual corrections](https://github.com/daniyar-kbv/jingle-bets/commit/4ab0d53fa47cfd0399c9fd45baf8b42cbbac7893). On 360 and 390 px screens, the primary duel action stayed at the bottom, the last roster entry was reachable, and the previous denomination breakdown kept each pair together. Team broadcasts distinguish the opening, current turn and result review. All 127 application tests and the local production build passed.

The [TV and casino update](https://github.com/daniyar-kbv/jingle-bets/commit/4cffc1ea452bff3a1b551320cf6a95168d213330) closed the remaining TV finding. Independent review accepted all 16 new screenshots. The TV showed 2× for 8/6 and 14/0 splits, 3× for 5/4/4 and 2× after a reduction to 5/4. Reopening a forfeit or full absence showed review without a multiplier or start prompt. No unrevealed tickets appeared. All six scenes retained 48 px margins at 1280 × 720.

The three casinos now show the total to issue and each player's amount. This replaces the denomination breakdown. At 360 and 390 px the totals matched all 16 rows, including a 39,900-chip example. All 131 application tests, 43 local duel database tests and the production build passed. Migration 031 was applied directly to the synthetic local stack. Its CLI migration history still ends at 026. Apply the ordered migrations to a fresh environment before serving the new client.

The [organizer guides](02_goals_and_requirements.md#organizer-game-guides), game-specific illustrations and broadcast sounds are still missing. Public rules are available on TV.

## Design

The [UI kit is final](03_decisions.md#2026-12-31---final-ui-kit) as of 2026-12-31. The initial approved canvas had 90 components, 435 linked instances, 14 color variables, nine size variables and 13 text styles. The first [integrated version](#ui-integration) is available. Independent screenshot review accepted all nine reported corrections.

The revised Figma canvas contains 111 components including 15 SF Symbols, with eight SF Pro styles and five PT Serif Bold styles. The updated static examples cover registration, adaptive lobby rows, the separate participant menu, four confirmation states, the combined duel, request feedback, an accepted timer reading and the 16-row TV table. The [component updates](03_decisions.md#2026-12-31---component-direction) are integrated on main. The deployed version still uses Lucide.

The Figma UI kit contains all [20 approved portraits](03_decisions.md#2026-12-30---avatar-collection). The eight existing components retained their IDs and twelve were added. All ten nested avatar instances were checked in Figma. The 1024 × 1024 exports passed interior opacity checks and were reviewed at 248 and 52 pixels.

The owner approved the [grid and component dimensions](03_decisions.md#2026-12-30---grid-and-component-dimensions), [palette](03_decisions.md#2026-12-30---approved-palette), [typography baseline](03_decisions.md#2026-12-30---typography-baseline) and full standings with 48 px padding on every edge.

The kit header shows the [three logo versions and tournament chip](03_decisions.md#2026-12-30---logo-and-tournament-chip). The logo components share one transparent raster source. The chip uses vector artwork.

The [holiday decoration](03_decisions.md#2026-12-31---holiday-decoration) section shows the TV lobby and awards header, a phone bet and a TV duel. Five vector components replace the earlier decorative samples.

The owner approved the [organizer guide components](03_decisions.md#2026-12-31---organizer-game-guides). The 360 px sheet shows Air Hockey. The 390 px expanded view previews Bounce Pong while the TV action still names Air Hockey. The nine-game selector distinguishes the current game from the reading selection. Gesture handling, draft preservation and private versus public content still need runtime checks.

The owner approved the [Bounce Pong](03_decisions.md#2026-12-31---shared-bounce-pong-field) components. The phone and TV examples show the same shared field at 25–20 with no five-point cups left. A three-point hit takes the organizer directly to result review at 28–20. Distance testing is outside the current scope.

The owner approved the [TV pair and trio components](02_goals_and_requirements.md#bets-and-results) in the UI kit. The Air Hockey pair shows only the confirmed count during betting and groups 14 bets by pick after closing. The trio shows 13 locked bets, two results and the next pairing. A replacement strip keeps all three results visible before a replay at one win each. These examples fit the 1184 × 624 TV content area. See the [application checks](#ui-integration) for all bets on one contestant and long names.

Figma previews at 328 and 358 px of usable width showed long player names, betting summaries, organizer controls, multiline information cards and list rows without clipping or overlap. Edit and cancel fit on one line. The chip field kept the same width across states at 228, 328 and 358 px. The error for 123 wrapped below the field.

The organizer component has expand and collapse transitions. With 14 outstanding names, the scroll area shows five at a time and keeps the close button outside it. With all bets in, the count has no toggle. Starting play is a separate state. Prototype playback remains unverified.

The [standings check](03_decisions.md#2026-12-31---standings-and-narrow-phone-layouts) covered long Cyrillic nicknames, a four-digit balance and rank changes of 15 in both directions. All 16 rows fit with 48 px outer margins in Figma. See the [runtime checks](#ui-integration) for tested data.

The 16-player serif lobby is approved as a style reference. The next visual review should compare the running application against the updated phone and TV examples.
