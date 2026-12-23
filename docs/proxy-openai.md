# OpenAI-compatible clients

Set baseURL to http://localhost:8787/openai/v1. For a compatible origin set UPSTREAM_OPENAI_URL without the /v1 suffix. The gateway removes /openai before forwarding. The default is https://api.openai.com.

Chat completions, legacy completions and Responses pass through input and output checks, including tool arguments. Embeddings bypass screening. A filtered completion carries finish_reason equal to content_filter. Responses reports incomplete status and refusal content. Request HTTP 403 with `X-Core-Safety-Block-Mode: http403`.

SSE checks each complete event against up to 4096 previous characters. A late refusal ends the stream. Already delivered text cannot be recalled. Wait for successful completion before using tool arguments. Use non-streaming requests when a full reply must be checked before release.
