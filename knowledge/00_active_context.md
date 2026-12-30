# Active context

## Engineering

[Stage 1](07_implementation_plan.md#1-infrastructure-registration-and-lobby) is on main. [Rum Pong](07_implementation_plan.md#2-rum-pong) is implemented locally through the Internal Timer introduction. Stage 2 source publication awaits owner approval. Before implementing duels, specify how to identify and restart one timer attempt without invalidating another contestant's reading. External testing still needs a reachable origin, approved asset distribution and physical devices. See [status](04_current_status.md) for proof limits and [later dependencies](07_implementation_plan.md#dependencies-by-stage) for open cases.

## Design

Resolve the [UI kit review findings](04_current_status.md#design) before starting individual screens. Check the betting summaries, organizer actions and list rows at 328 and 358 px of usable width. Make the two successive organizer actions unambiguous and check TV text style reuse against the [typography baseline](03_decisions.md#2026-12-30---typography-baseline).

The approved 16-player serif lobby anchors the identity. Layouts remain open. Later, check the lobby and both open-betting views against the [HIG requirements](02_goals_and_requirements.md), including longer names, TV viewing distance and the combined organizer and player controls.
