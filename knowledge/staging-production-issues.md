# Staging and production issues

## 2026-12-31 · Initial Pages deployment

The first request to the stable Pages hostname returned HTTP 522. A subsequent load and direct reloads succeeded without a configuration change. Registration, organizer recovery and TV updates worked on that hostname. No live tournament traffic was involved.

The deployment-specific hostname failed TLS negotiation in the browser and in a separate handshake check. Use the stable hostname for all tournament links. Recheck the deployment-specific address before relying on it for diagnostics. The cause was not established.

## 2026-12-31 · Timer acknowledgement

On the hosted test tournament at 97f3201, the phone and organizer still reported waiting after TV revealed both readings. The client used the same message for a submitted reading throughout play and review. Both readings and settlement were correct. The [correction](04_current_status.md#stage-7-follow-up-checks) acknowledges the caller's reading without inferring the opponent's progress. The [deployed client](04_current_status.md#stage-7-cloudflare-pages) includes the corrected message. Verify it during the next hosted test duel on iPhone. The deployment check covered the existing standings.
