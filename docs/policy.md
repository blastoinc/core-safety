# Enforcement policy

Core Safety is always on as the front door for every Blasto Core deployment. Third-party AI applications can choose whether to adopt it.

The default mode is `enforce`. The default fail mode is `closed`. Keep both in every Blasto Core deployment. The policy file must keep these values. The gateway withholds blocked traffic and returns supportive S4 messages. S1 detections always block in every mode. No judge can override them. The SDKs, CLI and middleware have no mode switch.

Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. In that mode the gateway allows other would-be denials and records `shadow_log`. Remove the override after evaluation and verify `enforce` at `GET /v1/policy`.

CORE_SAFETY_FAIL_MODE=closed rejects classifier failures. Only use open in a private third-party installation that accepts missed model detections. Deterministic rules still run and hash service failures remain closed. Configure createApp with borderlineAction set to review to hold uncertain traffic in enforce mode. The default allow_and_log records reviews and continues.

The policy JSON describes defaults. Edit classification thresholds in the mappings and rebuild. Test each change against both harmful and harmless cases. Never weaken S1.

A firm S7 rule match blocks in enforce mode. The S7 review action in `GET /v1/policy` describes uncertain cases, which follow the borderline policy. In batch results, check `core_safety.allowed` for the traffic decision. The `flagged` field also includes proposed reviews that the gateway allows and logs.

With the Node or Worker entry point, set CORE_SAFETY_BORDERLINE_ACTION to review or allow_and_log. Set CORE_SAFETY_MAX_BYTES to a positive integer to change the body limit. Keep job reply checks enabled for Blasto Core. Provider replies remain screened. To enable a judge, configure JUDGE_PROVIDER, JUDGE_MODEL and, for HTTP providers, JUDGE_URL. Use createApp for custom headers and two-judge voting.
