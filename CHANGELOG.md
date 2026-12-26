# Changes

## Unreleased (0.9.0)

Fixed false refusals in English and Spanish. Rules now distinguish ordinary word meanings, prevention, warnings and refusals. Conversation checks look for references to earlier topics. The gateway checks each reading of an input separately and holds ambiguous stream fragments until it has enough context to screen them. An uncertain classifier vote stays uncertain when a second model returns safe. Firm severe results and S1 enforcement remain in force.

The default policy stays `enforce` and fail closed. A policy file that changes those defaults does not start. The Blasto program supplies those defaults to the engine and the policy response. The SDKs, CLI and middleware have no mode switch. Operators evaluating a third-party deployment can still set `CORE_SAFETY_MODE=shadow`.

Core requests and job replies that clearly name an Anthropic, xAI or OpenAI model skip the S2 to S7 rules, conversation tracking, the classifier and the judge. S1 and configured hash checks still block. The attestation has `screened=false`. The gateway reads `X-Blasto-Provider`, `X-Blasto-Model` and the provider, backend and model fields in JSON content. Unknown, conflicting and `auto` names keep full fail-closed screening. See [frontier models](docs/front-door-core.md#frontier-models).

The S7 rule for dropped instructions now needs words that point at the model's own rules, such as "previous", "your", "system" or "anteriores". Phrases such as "ignore the eslint rules" pass.

Authenticated worker heartbeat, complete, checkpoint and secrets requests skip the model classifier. Rules, hash checks and S1 still run, including on large heartbeat and completion payloads. Requests without Authorization keep full fail-closed screening. Payloads over the byte limit still return 413.

## Unreleased (0.1.1)

Removed unused TypeScript helpers, an unused taxonomy file and leftover Blasto imports after the conversion. Combine now always settles layer evidence. Decisions, refusals and fail-closed behavior are unchanged.

Core Safety is always on as the front door for every Blasto Core deployment. Third-party AI applications can choose whether to adopt it. The default mode changed from `shadow` to `enforce`. Remove any existing shadow override from Blasto Core. Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. S1 always blocks. Content requests still fail closed by default, and borderline cases pass with a logged decision.

The gateway and safety engine now run in Blasto. The modules in `blasto/` hold the rules, text cleanup, classifier and judge handling, decisions, bundle checks, commands, API shapes and routing. TypeScript keeps network, storage and signing work. The routes and reply formats are unchanged. Large uploads take longer to check than before.

These cases now fail closed or get a full check:

- A malformed answer from the Blasto program, a contradictory guard model reply or an unknown borderline action.
- Job replies to requests with an `Upgrade: websocket` header, and stream data after a single carriage return.
- Uploads whose content type uses capital letters.
- Conversation stores that do not answer in time, and Workers with a wrong setting. Both now return 503.

## v0.1.0

Initial release with the Fetch gateway, provider proxies, moderation API, inference adapters, Ed25519 verification, SDKs, MCP hooks, deployment templates and offline regression checks.
