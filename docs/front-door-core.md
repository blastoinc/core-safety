# Core HTTP integration

Core Safety is the always-on front door for every Blasto Core deployment. Keep the default `enforce` mode and route all clients through the gateway. Restrict direct access to Core. Set UPSTREAM_CORE_URL to the destination origin or use CORE_SERVICE. Verify [signed requests](decisions-and-attestation.md) on arrival. Keep existing permission checks.

Health, status, capabilities, static assets, sign-in, OIDC, event and browser streams, node registration and claims, and WebSocket handshakes bypass classification. Core also uses the fast path for control requests to `/api/trust`, `/api/config` and their subpaths. The gateway signs these requests with `screened=false` and Core still checks permissions. Never send prompts on these routes.

The gateway screens chat, tasks, job append and answer, schedules, help, bots, agents, uploads and connectors. It inspects JSON values alongside the raw body and includes query values. If the screened text is empty or contains only whitespace, punctuation or JSON delimiters, the gateway skips the classifier. Prefilters, rules and configured hash checks still apply. The signed request still has `screened=true`. Job paths share short category history.

GET /api/jobs/{id} replies are screened by default, even when the request has an upgrade header. Node heartbeat and completion reports are checked on receipt. Supply `killSwitch: async decisionId => ...` to react to blocked reports. A report may arrive after execution. Screen the tool before invocation too.

Authenticated worker requests to `/api/nodes/{id}/heartbeat`, `/api/nodes/{id}/complete`, `/api/nodes/{id}/checkpoint` and `/api/nodes/secrets` skip the model classifier. Rules, hash checks and S1 still apply, including on large heartbeat and completion payloads. Requests without an Authorization header keep the full fail-closed check. Payloads over the byte limit return 413.

Every model is screened, including Claude, Grok, OpenAI, Gemini and open-weight models. Provider and model names in headers or JSON do not skip the S1 through S7 rules, conversation tracking, the classifier or the judge. Content routes sign `screened=true`.

## Errors

A denial returns HTTP 403 with `ok: false`, `api_version: "v1"`, `code: "safety_blocked"`, error, category and decision_id. Show safe_response when present. Retry service failures (503) with backoff. Never route around the gateway.
