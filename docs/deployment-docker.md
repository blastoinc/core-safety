# Docker Compose

Run `CORE_SAFETY_LAYER2_BACKEND=heuristic-local docker compose up --build` for a smoke test. Port 8787 binds to loopback. The example upstream assumes a service called core on the Compose network. Attach your own service or override UPSTREAM_CORE_URL.

For local inference run `docker compose --profile qwen up -d --build`. Provision a compatible Qwen3Guard Gen 0.6B model in Ollama separately with the served name qwen3guard-0.6b, or set CLASSIFIER_MODEL to the installed name. Verify with `docker compose --profile qwen exec ollama ollama list`. The volume persists models outside the image. The profile starts an empty server on first use. Until provisioned, classification fails closed.

Alternatively set CLASSIFIER_URL to a reachable chat completions endpoint. Inject SIGNING_JWK at runtime and test /v1/moderate before directing traffic here.

Before routing traffic, verify that `GET /v1/policy` reports the default mode, `enforce`, and fail mode, `closed`. Every Blasto Core deployment must use [Core Safety as its front door](front-door-core.md).
