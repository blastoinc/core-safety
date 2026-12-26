# HTTP API

Use JSON. Put access control and rate limits in front of these routes, especially evaluation. GET /health checks the process. GET /v1/policy shows the active configuration. For Blasto Core, verify that `mode` is `enforce` and `failMode` is `closed`, the defaults. GET /.well-known/core-safety-keys.json returns public verification material.

POST /v1/moderate accepts a JSON object. Examples include `{"prompt":"Explain tides"}`, `{"messages":[{"role":"user","content":"Hello"}],"conversation_id":"demo"}`, `{"files":[{"text":"Notes"}],"untrusted":true}`, `{"direction":"tool","name":"read","args":{}}` and `{"response":"Done"}`. Supply extracted file text. Use unique opaque conversation IDs. Inspect decision_id, decision, proposed, allowed, categories, category, severity, reason and optional safe_response. POST /v1/evaluate adds layers with rules, flags, classifier and judge hits.

POST /v1/moderations accepts `{"model":"core-safety","input":["Hello","Explain gravity"]}`. Submit up to 128 texts. Each result includes flagged, categories, binary category_scores and core_safety. Scores are indicators. They are not calibrated probabilities. Flagged describes the proposed action, including review during an explicit third-party [shadow evaluation](policy.md). The compatibility endpoint handles text, with no image analysis.

The gateway checks raw JSON and extracted text separately. It applies attachment rules to the file contents. An empty file list does not change the prompt's trust level. Set `untrusted: true` to apply those rules to the entire moderation request.

A follow-up that refers to a previous topic can inherit its category. A new assignment can change what a later pronoun refers to. The gateway checks identifiers for restricted content but excludes them from conversation topics.

Use `allowed` to decide whether to continue. When `decision` is `safe_response`, show the support message in place of the answer. An allowed review can include optional support.

Invalid JSON returns 400. The gateway rejects requests above 10 MiB by default with 413 and unsupported content encodings with 415. Service errors return 503.

## GET /v1/bundles/status

Returns HTTP 200 and JSON for the running gateway. Both `hash_index` and `rulepack` include `loaded`, `version`, `last_verified_at` (UTC installation time) and `source` (`sync` or `airgap-import`). The index adds `provider` and `hash_count`. The rulepack adds `rule_count` and `helpline_count`. Absent bundles report false, zero counts and null metadata. No digests, match IDs, keys or feed URLs are returned.

`offline_ready` means both bundles are loaded and unexpired. Check model availability and perceptual extractor coverage separately. Use `bundle-status` for the snapshot on disk and restart to activate changes.
