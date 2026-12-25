# Repository rules

Keep Apache-2.0. Describe only public HTTP contracts. Exclude credentials, private infrastructure, raw logs, training pipelines, datasets, hash lists and model weights. S1 enforcement is unconditional. Use harmless metadata indicators only. Write plain language, formal usted in Spanish and no em dashes. Run all checks in CONTRIBUTING.md. Never publish or deploy without explicit authorization.

Core Safety is always on as the front door for every Blasto Core deployment. Third-party AI applications can choose whether to adopt it. Keep `enforce` as the default and require it for Blasto Core. Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. Fail closed on content requests by default and allow and log borderline cases.

## Language Requirement (Blasto Only)
All Cloudflare Worker, gateway and safety engine logic in this repository must stay written in the **Blasto programming language** (`blasto/*.blasto` source files compiled to `generated/blasto/program.wasm`). This includes text cleanup, rules, multi-turn tracking, upload text, classifier and judge replies, decisions, bundle checks, commands, the moderation API, proxies, routing and settings. Do not rewrite or regress this logic back into TypeScript or JavaScript.

Keep TypeScript and JavaScript strictly limited to:

- The WASI runtime bridge in `src/blasto-*` and `src/host.ts`.
- Host input and output: HTTP and `fetch`, streams, timers, Cloudflare bindings, Node servers and files, memory stores, WebCrypto signing, verification and hashing.
- JavaScript's own Unicode tables and parsing of JSON with an unknown shape.
- The SDKs in `sdk/` and the signature check they ship in `src/engine/attestation/verify.ts`, because client packages do not include the WASM module.
- Build, test and evaluation tooling.

When you need a new rule, limit, label, message or status, add it to a `.blasto` file with a test in `blasto/main.blasto`. Every error in the Blasto program must fail closed. After each change under `blasto/`, run `npm run test:blasto` and `npm run build:blasto`, then commit `generated/blasto/program.wasm` and `generated/blasto/SHA256SUMS` with the source.

Keep [`.blastospec`](.blastospec) and `spec/core-safety.blasto.json` in sync with the moderation contract. Run `blasto spec check .blastospec` after a change.

## BlastoSpec

The BlastoSpec for this repository is the version 2 moderation contract in [`.blastospec`](.blastospec), with `spec/core-safety.blasto.json` kept as an identical copy. `spec/core-safety-routes.blastospec` lists every HTTP route the service serves so the coverage check can confirm none is missing. Read them before you change anything. Every code, API, policy or behavior change must keep the BlastoSpec updated in the same pull request. The `blastospec-coverage` CI workflow enforces this with `python3 scripts/blastospec_coverage.py`, and `npm test` fails when the two copies of the moderation contract differ.
