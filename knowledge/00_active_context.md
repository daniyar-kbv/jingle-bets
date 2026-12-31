# Active context

## Engineering

[Stage 7](07_implementation_plan.md#7-readiness-rehearsal) is active. The [Mac scenarios](04_current_status.md#stage-7-local-browser-checks) and [iPhone checks](04_current_status.md#stage-7-device-checks) cover the main tournament flow. Keep the hosted test run separate from the live lobby. Review the [cold Realtime observation](04_current_status.md#stage-7-follow-up-checks) before final acceptance.

All nine games and the [phone and TV interface](04_current_status.md#ui-integration) are on main. Keep the [shared regressions](07_implementation_plan.md#shared-regression-cases) covered. The [private organizer guides](02_goals_and_requirements.md#organizer-game-guides), game-specific illustrations and broadcast sounds remain separate work. The [timer change](04_current_status.md#stage-7-follow-up-checks) on main requires migration 032 and a client update. The hosted environment still uses migration 031 and client 97f3201. Each hosted change requires explicit authorization.

## Design

The [approved kit](03_decisions.md#2026-12-31---final-ui-kit) and [component updates](03_decisions.md#2026-12-31---component-direction) govern phone and TV. The [updated interface](04_current_status.md#ui-integration) passed independent browser review at 70a7ae3. Integrate the subsequent [pinned action fade](03_decisions.md#2026-12-31---pinned-phone-actions) and [component spacing](03_decisions.md#2026-12-31---component-spacing). Verify scrolling, wrapping and tap targets at both phone widths. Verify the revised controls and Cyrillic text in iPhone Safari before device sign-off. The hosted client still uses the earlier design.
