# Current status

**Active** - [Stage 2](07_implementation_plan.md#2-rum-pong) in local development. Visual design continues.

## Engineering

The [rules](02_goals_and_requirements.md), [architecture](03_decisions.md#2026-12-30---application-architecture), [database and RPC specification](05_database_and_rpc.md), [TypeScript definitions](06_typescript_contracts.md) and [implementation plan](07_implementation_plan.md) cover all nine games. [Open contract and test dependencies](07_implementation_plan.md#dependencies-by-stage) remain scoped to their stages.

The documented type blocks passed TypeScript 5.9.3 strict checking with positive and negative examples. Counts match seven tables, 94 fields, nine game codes, three reads and twelve writes. The [13-player rehearsal](07_implementation_plan.md#thirteen-player-rehearsal) is an arithmetic example only.

The [stage 1 source](https://github.com/daniyar-kbv/jingle-bets/commit/1743e5bf170a89166ebc02935fc4a727c000396e) on main includes anonymous registration, profiles, organizer actions, history, Realtime updates and the read-only TV lobby. At this revision the local schema has seven private tables and six public RPCs. Eight application tests and ten integration tests passed, and the production build compiled. The integration checks used isolated synthetic tournaments on local Supabase, including competing registrations, one-time credits, role checks, private history and notification scope.

In the built-in browser, separate sessions registered, the TV roster updated without a reload and the controls locked during a local gateway outage. On recovery, the balance and open history refreshed together. At 1280 × 720, all 16 synthetic players and the QR code fit without scrolling, with 48 px TV padding. At 360 and 390 px, the profile grid retained all 20 avatar options and long labels wrapped without isolated final letters. These checks cover the functional stage 1 screens only.

The development server uses local portraits. The build excludes the original artwork. A loopback registration link cannot establish cross-device scanning. Physical QR scanning, iPhone Safari, Android Chrome, HDMI viewing distance, final visual acceptance, deployment, full rehearsal and owner acceptance remain unverified. No implementation release or hosted data changes.

## Design

The Figma UI kit contains all [20 approved portraits](03_decisions.md#2026-12-30---avatar-collection). The eight existing components retained their IDs and twelve were added. All ten nested avatar instances were checked in Figma. The 1024 × 1024 exports passed interior opacity checks and were reviewed at 248 and 52 pixels.

The owner approved the [grid and component dimensions](03_decisions.md#2026-12-30---grid-and-component-dimensions), [palette](03_decisions.md#2026-12-30---approved-palette) and [typography baseline](03_decisions.md#2026-12-30---typography-baseline). Final component and action hierarchy review is pending in the single-canvas Figma UI kit. Device testing is pending.

The 16-player serif lobby is approved as a style reference. Full-capacity layouts and organizer control density still need HIG review.
