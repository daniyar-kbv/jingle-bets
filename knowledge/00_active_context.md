# Active context

## Engineering

[Stage 7](07_implementation_plan.md#7-readiness-rehearsal) is in planning. Start with a clean local migration replay and the 12-, 13- and 16-player checks. Request Supabase access after the local checks and Cloudflare access once the hosted test backend is verified. No hosted setup or deployment is authorized by the plan.

All nine games and the [phone and TV interface](04_current_status.md#ui-integration) are on main. Keep the [shared regressions](07_implementation_plan.md#shared-regression-cases) covered. The [private organizer guides](02_goals_and_requirements.md#organizer-game-guides), game-specific illustrations and broadcast sounds remain separate work. External testing needs a reachable origin and a four-hour rehearsal on physical devices.

## Design

The owner approved the [final phone and TV UI kit](03_decisions.md#2026-12-31---final-ui-kit). Independent screenshot review accepted all nine [visual corrections](04_current_status.md#ui-integration) and the simplified casino issue sheet. Apply migration 031 before serving the updated TV client. Physical device checks, viewing distance and final owner acceptance remain open.
