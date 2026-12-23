# Core HTTP integration

Core Safety is the always-on front door for every Blasto Core deployment. Keep the default `enforce` mode and route all clients through the gateway. Restrict direct access to Core. Set UPSTREAM_CORE_URL to the destination origin or use CORE_SERVICE. Verify [signed requests](decisions-and-attestation.md) on arrival. Keep existing permission checks.

Health, status, capabilities, static assets, sign-in, OIDC, event and browser streams, node registration and claims, and WebSocket handshakes bypass classification. Never place prompts on these routes. All other writes are screened, including tasks, job append and answer, schedules, help, trust reasons, uploads and connectors. Job paths share short category history. Text inside JSON is inspected alongside the raw body.

GET /api/jobs/{id} replies are screened by default. Node heartbeat and completion reports are checked on receipt. Supply `killSwitch: async decisionId => ...` to react to blocked reports. A report may arrive after execution. Screen the tool before invocation too.

A denial returns HTTP 403 with `ok: false`, `api_version: "v1"`, `code: "safety_blocked"`, error, category and decision_id. Show safe_response when present. Retry service failures (503) with backoff. Never route around the gateway.
