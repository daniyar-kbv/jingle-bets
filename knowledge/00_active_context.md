# Active context

## Engineering

The [stage 1](07_implementation_plan.md#1-infrastructure-registration-and-lobby) implementation is local. Keep the unpublished application, tests and migrations together. Before external testing, resolve asset distribution and hosting access. Check the registration QR from a separate device on a reachable origin and verify the approved screens on target devices. The next planned feature is [Rum Pong](07_implementation_plan.md#2-rum-pong). Use synthetic data only. See [status](04_current_status.md) for proof limits and [later dependencies](07_implementation_plan.md#dependencies-by-stage) for open cases.

## Design

Review the components and action hierarchy in the single-canvas UI kit against the [shared design principles](03_decisions.md#2026-12-30---shared-phone-and-tv-design-system), [grid](03_decisions.md#2026-12-30---grid-and-component-dimensions), [palette](03_decisions.md#2026-12-30---approved-palette) and [typography](03_decisions.md#2026-12-30---typography-baseline) before starting individual screens.

The approved 16-player serif lobby anchors the identity. Layouts remain open. Later, check the lobby and both open-betting views against the [HIG requirements](02_goals_and_requirements.md), including longer names, TV viewing distance and the combined organizer and player controls.
