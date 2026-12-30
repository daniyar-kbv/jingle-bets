# Active context

## Engineering

[Stage 1](07_implementation_plan.md#1-infrastructure-registration-and-lobby) is underway locally. Start with failing registration and recovery acceptance cases in the [local test environment](03_decisions.md#2026-12-30---test-environment-history-and-awards-recovery). Verify the six RPCs, role and tournament isolation, one-time credits, lobby and reconnect behavior before progressing. Use synthetic data only. See [status](04_current_status.md) for proof limits and [later dependencies](07_implementation_plan.md#dependencies-by-stage) for open cases.

## Design

Review the single-canvas UI kit against the [shared design principles](03_decisions.md#2026-12-30---shared-phone-and-tv-design-system). Compare PT Serif and Source Serif 4 in Cyrillic and review colors, sizes and action hierarchy before starting individual screens.

The approved 16-player serif lobby anchors the identity. Layouts remain open. Later, check the lobby and both open-betting views against the [HIG requirements](02_goals_and_requirements.md), including longer names, TV viewing distance and the combined organizer and player controls.
