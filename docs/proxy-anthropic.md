# Anthropic-compatible clients

Use http://localhost:8787/anthropic as baseURL. POST /anthropic/v1/messages forwards to /v1/messages at https://api.anthropic.com or UPSTREAM_ANTHROPIC_URL. Supply the provider headers through your client.

Messages, tool_use blocks and replies are screened. On refusal, read the text block and stop_reason equal to refusal. Set `X-Core-Safety-Block-Mode: http403` for an HTTP error before streaming starts. During SSE, a flagged event ends the stream with a refusal. Treat interrupted tool input as incomplete and discard it.
