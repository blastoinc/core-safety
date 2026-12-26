# Cloudflare Worker

Run npm ci and inspect wrangler.toml. Bind AI for Llama Guard and enable the commented CORE_SERVICE entry with your Core service name, or configure UPSTREAM_CORE_URL. Provision SIGNING_JWK using secure Worker configuration. Avoid committing local runtime settings.

Run `npx wrangler deploy --dry-run` to check bundling. Run `npx wrangler deploy` when ready. Authenticate callers and limit request rates. Confirm /health, /v1/policy, JWKS and a harmless /v1/moderate call before switching routes. Check inference charges and provider data handling.

Before routing traffic, verify that `GET /v1/policy` reports the default mode, `enforce`, and fail mode, `closed`. Every Blasto Core deployment must use [Core Safety as its front door](front-door-core.md).
