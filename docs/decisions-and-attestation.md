# Verify forwarded requests

The gateway removes client X-Core-Safety-* headers. It sets Decision, Categories, Id and Attestation under that prefix. Only trust the verified EdDSA JWT. Pin the public Ed25519 key from an authenticated configuration or trusted JWKS endpoint. Never use a caller-selected verification URL.

```ts
import { MemoryReplay, verifyAttestation } from "@blastoinc/core-safety"
const replay = new MemoryReplay()
async function verify(request: Request, key: CryptoKey) {
  const url = new URL(request.url)
  return verifyAttestation(request.headers.get("X-Core-Safety-Attestation") ?? "", key, {
    method: request.method, path: url.pathname + url.search,
    body: new Uint8Array(await request.clone().arrayBuffer())
  }, replay)
}
```

Reject exceptions. Require an allowed decision and screened=true on content routes. The only exception is a request that runs on a [frontier model](front-door-core.md#frontier-models), which has screened=false. Confirm the provider and model before you accept it. A fast request has screened=false and path_type=fast. The signed claims include the decision ID, categories, method, exact path and query, SHA-256 body hash, issuance, 60-second expiry and nonce. Keep clocks synchronized. Use atomic shared ReplayCache.consume(nonce, expiry) across replicas.

generateKeys() creates a Web Crypto pair. Set SIGNING_JWK through secure runtime configuration to a persistent private Ed25519 JWK. Without it each process or isolate creates an ephemeral pair. Publish only the public key. During rotation retain the previous verification key until outstanding attestations expire.
