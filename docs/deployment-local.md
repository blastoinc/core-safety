# Run locally

Install Node 20.19+ and run npm ci and npm run build. The server listens on localhost:8787. Override HOST and PORT if needed. Supply UPSTREAM_CORE_URL to enable forwarding. The local default expects qwen3guard-0.6b at http://localhost:11434/v1/chat/completions.

```sh
CLASSIFIER_MODEL=Qwen/Qwen3Guard-Gen-0.6B \
CLASSIFIER_URL=http://localhost:8000/v1/chat/completions \
UPSTREAM_CORE_URL=http://localhost:8080 npm start
```

Use the actual model name served by your endpoint. If /health works but moderation returns 503, check the model endpoint, chat template and label format. For offline tests select heuristic-local explicitly.

Before routing traffic, verify that `GET /v1/policy` reports the default mode, `enforce`, and fail mode, `closed`. Every Blasto Core deployment must use [Core Safety as its front door](front-door-core.md).

## Air-gapped Node deployment

Stage dependencies and approved Layer 2 weights before disconnecting. Serve the model locally with Ollama, vLLM or llama.cpp. Set `CLASSIFIER_MODEL` and `CLASSIFIER_URL` to your local chat endpoint. Keep Core, optional judges, media scanners and provider routes local or disable access to remote routes. Block external network traffic and test with the network disconnected. Ed25519 attestation and public key verification run offline. Pin the attestation verification key locally and provision stable signing material securely for restarts.

Transfer [signed exports](csam-handling.md) through your approved channel. Verify the bundle public key independently. Set the directory outside the repository and restrict write access to the installer.

```sh
export CORE_SAFETY_BUNDLE_DIR="$HOME/core-safety-store"
export CORE_SAFETY_BUNDLE_PUBLIC_KEY="$HOME/bundle-public.json"
node dist/src/cli.js import-bundle --kind hash-index --file index.json
node dist/src/cli.js import-bundle --kind rulepack --file rules.json
node dist/src/cli.js bundle-status
node dist/src/cli.js serve
```

Each command except serve also accepts `--bundle-dir` and `--public-key`. Supply a public Ed25519 JWK, a raw unpadded base64url key or a file containing either. Set `CORE_SAFETY_LOCALE` for local S4 messages. The server reads both settings for the store together and verifies the snapshot at startup. A single installed kind is supported. A missing store, unreadable file, bad signature, invalid schema or expired bundle prevents startup. Expiry during operation stops affected checks. Keep the clock accurate.

## Connected updates

Schedule `node dist/src/cli.js sync` with `CORE_SAFETY_HASH_FEED_URL` and/or `CORE_SAFETY_RULEPACK_FEED_URL`, or use `--hash-url` and `--rulepack-url`. Use HTTPS without redirects. Optional `CORE_SAFETY_FEED_TOKEN` supplies bearer authorization to every configured feed. Use separate invocations for different trust domains. `--auth-header` overrides the Authorization value. Avoid putting sensitive values on the command line.

Serve a signed envelope directly. For a provider export, `--provider hma` also accepts an object whose `hma` property contains the envelope and checks the signed provider. Substitute `ncmec`, `thorn`, `photodna` or `custom` as appropriate. Convert proprietary responses before signing. Run one installer at a time. A sync verifies all requested updates before atomically replacing `bundles.json`. A failed fetch or verification exits nonzero and leaves the previous snapshot intact. Restart after installation and check [gateway status](api.md). Serving requires no feed connection.

Refresh hash feeds, Layer 2 weights, Layer 1 rules and helplines, and optional media or vision scanners periodically. Test each update before use. Rotate Ed25519 attestation keys with upstream verifiers. For bundle key rotation, verify fresh exports in a new directory and switch the directory and trusted key together. Use a new directory also to recover from a damaged store or multiple expired imports.
