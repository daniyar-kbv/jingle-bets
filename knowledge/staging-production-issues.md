# Staging and production issues

## 2026-12-31 · Initial Pages deployment

The first request to the stable Pages hostname returned HTTP 522. A subsequent load and direct reloads succeeded without a configuration change. Registration, organizer recovery and TV updates worked on that hostname. No live tournament traffic was involved.

The deployment-specific hostname failed TLS negotiation in the browser and in a separate handshake check. Use the stable hostname for all tournament links. Recheck the deployment-specific address before relying on it for diagnostics. The cause was not established.
