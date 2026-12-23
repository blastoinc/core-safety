# Changes

## Unreleased (0.1.1)

Core Safety is always on as the front door for every Blasto Core deployment. Third-party AI applications can choose whether to adopt it. The default mode changed from `shadow` to `enforce`. Remove any existing shadow override from Blasto Core. Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. S1 always blocks. Content requests still fail closed by default, and borderline cases pass with a logged decision.

## v0.1.0

Initial release with the Fetch gateway, provider proxies, moderation API, inference adapters, Ed25519 verification, SDKs, MCP hooks, deployment templates and offline regression checks.
