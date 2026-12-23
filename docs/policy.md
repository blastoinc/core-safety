# Rollout

Start with CORE_SAFETY_MODE=shadow. Review redacted would-be blocks and run the regression suite. Set CORE_SAFETY_MODE=enforce to withhold blocked traffic and return supportive S4 messages. S1 detections always block, even during testing. No judge can override them.

CORE_SAFETY_FAIL_MODE=closed rejects classifier failures. Only use open in a private single-owner installation that accepts missed model detections. Deterministic rules still run and hash service failures remain closed. Configure createApp with borderlineAction set to review to hold uncertain traffic in enforce mode. The default allow_and_log records reviews and continues.

The policy JSON describes defaults. Edit classification thresholds in the mappings and rebuild. Test each change against both harmful and harmless cases. Never weaken S1.

With the Node or Worker entry point, set CORE_SAFETY_BORDERLINE_ACTION to review or allow_and_log. Set CORE_SAFETY_MAX_BYTES to a positive integer to change the body limit. Set CORE_SAFETY_EGRESS to false to disable Core job reply checks. Provider replies remain screened. To enable a judge, configure JUDGE_PROVIDER, JUDGE_MODEL and, for HTTP providers, JUDGE_URL. Use createApp for custom headers and two-judge voting.
