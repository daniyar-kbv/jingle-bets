# Current status

**Active** - [Stage 2](07_implementation_plan.md#2-rum-pong) implemented locally through the next introduction. Publication is pending. Visual design continues.

## Engineering

The [rules](02_goals_and_requirements.md), [architecture](03_decisions.md#2026-12-30---application-architecture), [database and RPC specification](05_database_and_rpc.md), [TypeScript definitions](06_typescript_contracts.md) and [implementation plan](07_implementation_plan.md) cover all nine games. [Open contract and test dependencies](07_implementation_plan.md#dependencies-by-stage) remain scoped to their stages.

The documented type blocks passed TypeScript 5.9.3 strict checking with positive and negative examples. Counts match seven tables, 94 fields, nine game codes, three reads and twelve writes. The opening and team awards in the [13-player rehearsal](07_implementation_plan.md#thirteen-player-rehearsal) have been tested locally. The remaining steps are worked examples.

The [stage 1 source](https://github.com/daniyar-kbv/jingle-bets/commit/1743e5bf170a89166ebc02935fc4a727c000396e) on main includes anonymous registration, profiles, organizer actions, history, Realtime updates and the read-only TV lobby. At this revision the local schema has seven private tables and six public RPCs. Eight application tests and ten integration tests passed, and the production build compiled. The integration checks used isolated synthetic tournaments on local Supabase, including competing registrations, one-time credits, role checks, private history and notification scope.

In the built-in browser, separate sessions registered, the TV roster updated without a reload and the controls locked during a local gateway outage. On recovery, the balance and open history refreshed together. At 1280 × 720, all 16 synthetic players and the QR code fit without scrolling, with 48 px TV padding. At 360 and 390 px, the profile grid retained all 20 avatar options and long labels wrapped without isolated final letters. These checks cover the functional stage 1 screens only.

The local stage 2 changes add `tournament_step`, `score_team` and `confirm_result`. The local build passed with 13 application tests and 13 database tests. In local Supabase, 13 players started with 650 chips and seven winners brought the total to 930. Concurrent confirmations and a retry paid once. Other cases covered draws, exclusions, skipping, late admission, withdrawal, draft undo and reversal of the last result.

The organizer can score without opening the participant list. The tournament menu shows pending requests and contains the roster during play.

In a separate 16-player run, the built-in browser showed both teams and the full first table at 1280 × 720. Eight winners shared first place with 90 chips (+40). The others shared second with 50 (0). No rank arrows appeared. Withdrawal and restoration changed the open table from 16 to 15 and back without a reload. Correcting the winner after manual advancement reversed eight awards and credited the other team. All 16 balances matched their individual histories, totaling 1,120. The TV resumed the Internal Timer introduction. Given a synthetic previous table with the positions swapped, the database and React rendered eight increases and eight decreases of one place. A second game result still needs end-to-end verification.

The development server uses local portraits. The build excludes the original artwork. A loopback registration link cannot establish cross-device scanning. Final illustrations, motion, sound, physical QR scanning, iPhone Safari, Android Chrome, HDMI viewing distance, final visual acceptance, deployment, full rehearsal and owner acceptance remain unverified. No implementation release or hosted data changes.

## Design

The Figma UI kit contains all [20 approved portraits](03_decisions.md#2026-12-30---avatar-collection). The eight existing components retained their IDs and twelve were added. All ten nested avatar instances were checked in Figma. The 1024 × 1024 exports passed interior opacity checks and were reviewed at 248 and 52 pixels.

The owner approved the [grid and component dimensions](03_decisions.md#2026-12-30---grid-and-component-dimensions), [palette](03_decisions.md#2026-12-30---approved-palette), [typography baseline](03_decisions.md#2026-12-30---typography-baseline) and full standings with 48 px padding on every edge. All 147 instances retained their component links. All 926 solid fills and strokes checked were bound to variables. No clipping was visible at the displayed sizes.

The betting summaries, organizer controls and list rows use 464 px examples with fixed inner widths. The edit and cancel buttons alone require 334 px including their gap, exceeding the 328 px available on a 360 px phone. The organizer example groups closing bets and starting play under one heading even though only one applies at a time. TV rank and change text uses 19 / 26 without a shared text style. Narrow layouts and device readability remain unverified.

The 16-player serif lobby is approved as a style reference. Full-capacity layouts and organizer control density still need HIG review.
