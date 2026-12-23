# Run locally

Install Node 20.19+ and run npm ci and npm run build. The server listens on localhost:8787. Override HOST and PORT if needed. Supply UPSTREAM_CORE_URL to enable forwarding. The local default expects qwen3guard-0.6b at http://localhost:11434/v1/chat/completions.

```sh
CLASSIFIER_MODEL=Qwen/Qwen3Guard-Gen-0.6B \
CLASSIFIER_URL=http://localhost:8000/v1/chat/completions \
UPSTREAM_CORE_URL=http://localhost:8080 npm start
```

Use the actual model name served by your endpoint. If /health works but moderation returns 503, check the model endpoint, chat template and label format. For offline tests select heuristic-local explicitly.

Before routing traffic, verify that `GET /v1/policy` reports the default mode, `enforce`. Every Blasto Core deployment must use [Core Safety as its front door](front-door-core.md).
