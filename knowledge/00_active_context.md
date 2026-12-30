# Active context

## Engineering

[Rum Pong](07_implementation_plan.md#2-rum-pong) is on main. [Internal Timer](07_implementation_plan.md#3-internal-timer) is in local development. Verify private betting, individual timer recovery, tied places, atomic settlement and corrections across two betting windows. Implement [lost-session recovery](05_database_and_rpc.md#access-and-recovery) alongside the stage 3 checks. External testing needs a reachable origin, approved asset distribution and a four-hour rehearsal on physical devices. See [status](04_current_status.md) and [later dependencies](07_implementation_plan.md#dependencies-by-stage).

## Design

The [UI kit revisions](04_current_status.md#design) are ready for owner review. Use the shared components and [typography baseline](03_decisions.md#2026-12-30---typography-baseline) for subsequent design work.

The approved 16-player serif lobby anchors the identity. Layouts remain open. Later, check the lobby and both open-betting views against the [HIG requirements](02_goals_and_requirements.md), including longer names, TV viewing distance and the combined organizer and player controls.
