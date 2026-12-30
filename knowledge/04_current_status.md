# Current status

**Active** - [stage 1](07_implementation_plan.md#1-infrastructure-registration-and-lobby) in local development alongside visual design.

## Engineering

The [rules](02_goals_and_requirements.md), [architecture](03_decisions.md#2026-12-30---application-architecture), [database and RPC specification](05_database_and_rpc.md), [TypeScript definitions](06_typescript_contracts.md) and [implementation plan](07_implementation_plan.md) cover all nine games. [Open contract and test dependencies](07_implementation_plan.md#dependencies-by-stage) remain scoped to their stages.

The documented type blocks passed TypeScript 5.9.3 strict checking with positive and negative examples. Counts match seven tables, 94 fields, nine game codes, three reads and twelve writes. The [13-player rehearsal](07_implementation_plan.md#thirteen-player-rehearsal) is an arithmetic example only.

Application and database work is local. No deployment or release yet. Permissions, concurrency, runtime recovery, physical chip inventory, actual play times, device behavior, full rehearsal and owner acceptance remain unverified.

## Design

The Figma UI kit contains all [20 approved portraits](03_decisions.md#2026-12-30---avatar-collection). The eight existing components retained their IDs and twelve were added. All ten nested avatar instances were checked in Figma. The 1024 × 1024 exports passed interior opacity checks and were reviewed at 248 and 52 pixels.

The editable Figma UI kit is under owner review. It covers shared styles, phone controls, betting, organizer actions and TV examples on one canvas. The [festive ruby accent](03_decisions.md#2026-12-30---festive-ruby-accent) and [typography baseline](03_decisions.md#2026-12-30---typography-baseline) are approved. Other colors and layout dimensions remain provisional. Device testing is pending.

The 16-player serif lobby is approved as a style reference. Full-capacity layouts and organizer control density still need HIG review.
