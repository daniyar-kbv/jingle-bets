# Jingle Bets 2027

A web app in development for a single New Year's Eve tournament. Players compete in nine physical games and wager fictional chips. A shared TV shows the competition while the organizer plays and runs the event. No money or material prizes are involved.

## Resume work

Start with the [active context](knowledge/00_active_context.md) and [current status](knowledge/04_current_status.md). Check the [project brief](knowledge/01_project_context.md), [requirements](knowledge/02_goals_and_requirements.md) and [decisions](knowledge/03_decisions.md) before proposing changes. The project owner approves product and technical choices. [Project instructions](AGENTS.md) define where to record them.

Follow the [implementation plan](knowledge/07_implementation_plan.md) for build order and rehearsal cases. The [database and RPC specification](knowledge/05_database_and_rpc.md) and [TypeScript contracts](knowledge/06_typescript_contracts.md) describe the approved architecture.

This public repository holds documentation, code and tests together. [Repository boundaries](repos/README.md) apply even when a change touches both documentation and code. The published documentation describes the intended behavior. See current status for implementation and verification progress.

## Local development

Use Node.js 24 or later. Run `npm ci`, then `npm test` for component and recovery tests and `npm run build` for type checking and the application bundle.

The database tests use a dedicated local Supabase instance. They expect the Colima profile `jingle-bets-stage1`, the Docker CLI and the local API at `http://127.0.0.1:54821`. Run `npm run test:db` against the migrated local instance only. The tests create synthetic runs.

For `npm run dev`, supply `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` locally. Browser configuration is public. Never use a service key. Provision a test tournament and its nine game rows before interactive use. See the [storage contract](knowledge/05_database_and_rpc.md#storage). Original portraits and private links are excluded from Git.

## Access

The player link identifies the tournament. Supabase creates an anonymous browser session. Players choose an available name and portrait. The organizer registers through a separate secret link in the lobby. A separate read-only link opens the TV view. Only the player link belongs in the QR code.

Reopen the player link in the same regular browser profile and on the same site to resume. Avoid private browsing and clearing site data. If access is lost, select “Я уже участвую” and request the existing profile. The request stays pending until the organizer approves it, declines it or resets the tournament. Approval transfers access to the requesting session. The organizer can use the reusable private link and “Восстановить управление”. Anyone holding that link can take control. Keep it separate from the QR code. See [access and recovery](knowledge/05_database_and_rpc.md#access-and-recovery) for older tournaments.

Only the current organizer can [reset a tournament](knowledge/02_goals_and_requirements.md#tournament-reset). Confirming clears all players, including the organizer, and all play history for that tournament. The three links still work. Register again through the private organizer link to regain control.

## Public content

Use English and synthetic examples. Keep private event information, participant data, secrets and original inputs out of Git. Only reviewed, shareable summaries belong in `source-documents/sanitized/` and cleared assets in `assets/sanitized/`. Keep superseded public material in `_archive/` only when worth retaining. Add research, release notes or incident records when there is evidence to preserve.
