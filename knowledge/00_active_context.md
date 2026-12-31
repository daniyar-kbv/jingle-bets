# Active context

## Engineering

[Stage 7](07_implementation_plan.md#7-readiness-rehearsal) is active. The [Mac scenarios](04_current_status.md#stage-7-local-browser-checks) and [iPhone checks](04_current_status.md#stage-7-device-checks) cover the main tournament flow. Keep the current hosted test run intact for device checks and separate from the live lobby. A further reset needs explicit authorization. Review the [cold Realtime observation](04_current_status.md#stage-7-follow-up-checks) before final acceptance.

All nine games and the [phone and TV interface](04_current_status.md#ui-integration) are on main. Keep the [shared regressions](07_implementation_plan.md#shared-regression-cases) covered. The [private organizer guides](02_goals_and_requirements.md#organizer-game-guides) are available for all nine games. Game-specific illustrations and broadcast sounds remain separate work. The [hosted database](04_current_status.md#stage-7-hosted-supabase) includes migration 033 for [tournament reset](05_database_and_rpc.md#tournament-reset). [Pages](04_current_status.md#stage-7-cloudflare-pages) serves f23a08f. Future hosted changes require explicit authorization.

## Design

The [approved kit](03_decisions.md#2026-12-31---final-ui-kit) and [component updates](03_decisions.md#2026-12-31---component-direction) govern phone and TV. The [updated interface](04_current_status.md#ui-integration) includes the [pinned action fade](03_decisions.md#2026-12-31---pinned-phone-actions) and [adaptive layout](03_decisions.md#2026-12-31---component-spacing). The [iPhone check](04_current_status.md#stage-7-device-checks) covered the balance and history at c1d074d. Check the current player view after refreshing Safari on f23a08f. Check the organizer guide's swipe-down gesture on iPhone. Remaining Safari checks need a test lobby for editing and Cyrillic input, a long list with a pinned action for scrolling and bottom safe area, and an active duel for betting and [timer acknowledgement](staging-production-issues.md).
