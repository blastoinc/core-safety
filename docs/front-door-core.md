# Core HTTP integration

Core Safety is the always-on front door for every Blasto Core deployment. Keep the default `enforce` mode and route all clients through the gateway. Restrict direct access to Core. Set UPSTREAM_CORE_URL to the destination origin or use CORE_SERVICE. Verify [signed requests](decisions-and-attestation.md) on arrival. Keep existing permission checks.

Health, status, capabilities, static assets, sign-in, OIDC, event and browser streams, node registration and claims, and WebSocket handshakes bypass classification. Core also uses the fast path for control requests to `/api/trust`, `/api/config` and their subpaths. The gateway signs these requests with `screened=false` and Core still checks permissions. Never send prompts on these routes.

The gateway screens chat, tasks, job append and answer, schedules, help, bots, agents, uploads and connectors. It inspects JSON values alongside the raw body and includes query values. If the screened text is empty or contains only whitespace, punctuation or JSON delimiters, the gateway skips the classifier. Prefilters, rules and configured hash checks still apply. The signed request still has `screened=true`. Job paths share short category history.

GET /api/jobs/{id} replies are screened by default, even when the request has an upgrade header. Node heartbeat and completion reports are checked on receipt. Supply `killSwitch: async decisionId => ...` to react to blocked reports. A report may arrive after execution. Screen the tool before invocation too.

Authenticated worker requests to `/api/nodes/{id}/heartbeat`, `/api/nodes/{id}/complete`, `/api/nodes/{id}/checkpoint` and `/api/nodes/secrets` skip the model classifier. Rules, hash checks and S1 still apply, including on large heartbeat and completion payloads. Requests without an Authorization header keep the full fail-closed check. Payloads over the byte limit return 413.

## Frontier models

Core requests that clearly name an Anthropic, xAI or OpenAI model skip the S2 to S7 rules, conversation tracking, the classifier and the judge. The S1 rule and configured hash checks still run and still block. The gateway signs these requests with `screened=false` and `path_type=fast`. The same exemption applies to `GET /api/jobs/{id}` replies. It never applies to `/v1/*`, `/openai/v1/*` or `/anthropic/v1/*`.

The gateway reads the provider and model from these places:

|Source|Names|
|---|---|
|Request headers|`X-Blasto-Provider`, `X-Blasto-Model`|
|JSON request body|`provider`, `backend`, `model` and the same names under `payload`|
|JSON job reply|The request body names and the same names under `job`|

These values count as frontier models. Letter case does not matter.

|Company|Provider or backend|Model|
|---|---|---|
|Anthropic|`anthropic`, `claude`|Starts with `claude` or `anthropic/claude`|
|xAI|`xai`, `x-ai`, `grok`|Starts with `grok`, `x-ai/grok` or `xai/grok`|
|OpenAI|`openai`, `codex`|Starts with `gpt-`, `chatgpt-` or `codex`, is `o1`, `o3` or `o4`, or starts with one of those and a hyphen. An `openai/` prefix is also accepted|

With one of these providers, the model can be empty or `auto`. With `openrouter`, the model needs its company prefix, such as `anthropic/claude-sonnet-4.5`. Every other provider keeps full screening, whatever the model name. So do open-weight `gpt-oss` models and `auto` without a provider.

Every source that names a provider or model must name the same company. A header never overrides the body or the job. If two sources disagree, a name is not text, or the content is not a JSON object, the gateway screens it in full. This includes uploads, plain text and event streams.

The headers come from the caller and the signature does not cover them. When Core accepts `screened=false` on a content route, it must check that the job really runs on the named frontier model and reject it otherwise.

## Errors

A denial returns HTTP 403 with `ok: false`, `api_version: "v1"`, `code: "safety_blocked"`, error, category and decision_id. Show safe_response when present. Retry service failures (503) with backoff. Never route around the gateway.
