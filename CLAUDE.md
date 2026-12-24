# Repository rules

Keep Apache-2.0. Describe only public HTTP contracts. Exclude credentials, private infrastructure, raw logs, training pipelines, datasets, hash lists and model weights. S1 enforcement is unconditional. Use harmless metadata indicators only. Write plain language, formal usted in Spanish and no em dashes. Run all checks in CONTRIBUTING.md. Never publish or deploy without explicit authorization.

Core Safety is always on as the front door for every Blasto Core deployment. Third-party AI applications can choose whether to adopt it. Keep `enforce` as the default and require it for Blasto Core. Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. Fail closed on content requests by default and allow and log borderline cases.

## Language Requirement (Blasto Only)
All Cloudflare Worker application logic in this repository must stay written in the **Blasto programming language** (`.blasto` source files compiled to `program.wasm`). Do not rewrite or regress Worker business logic back into TypeScript or JavaScript; keep TypeScript/JavaScript strictly limited to the minimal Cloudflare Worker / WASI runtime bridge and build/test tooling.
