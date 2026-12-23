# Inference adapters

Set CORE_SAFETY_LAYER2_BACKEND and, for HTTP servers, CLASSIFIER_URL (complete endpoint) and CLASSIFIER_MODEL (served name). Validate the model chat template on your server before enabling traffic.

|Selector|Expected interface|
|---|---|
|workers-ai-llama-guard-3-8b|[Workers AI](https://developers.cloudflare.com/workers-ai/models/llama-guard-3-8b/) AI.run with @cf/meta/llama-guard-3-8b|
|qwen3guard-0.6b, qwen3guard-4b, qwen3guard-8b|[Qwen3Guard Gen](https://huggingface.co/Qwen/Qwen3Guard-Gen-0.6B) through chat completions, including compatible Ollama, vLLM or llama.cpp servers|
|wildguard|[WildGuard](https://huggingface.co/allenai/wildguard) via chat completions or TGI /generate|
|shieldgemma|[ShieldGemma](https://huggingface.co/google/shieldgemma-2b) via HTTP chat, one check per guideline|
|llm-guard|[LLM Guard](https://github.com/protectai/llm-guard) sidecar accepting text and direction, returning e.g. `{"scores":{"PromptInjection":0}}`|
|heuristic-local|Offline smoke tests only|

Use ensemble(a,b) as the backend in createApp for parallel votes. Supply up to two judges via judges, each built with runtimeJudge(provider, endpoint, ai). Provider names are workers-ai, openai, anthropic and custom. Pass url, model and any required headers securely. Custom endpoints receive text, direction, context, hits and policy. Return exactly decision, category, severity, reason, safe_completion and numeric confidence between zero and one. Malformed or late replies fall back to review or blocking for severe categories. Judges are off by default.
