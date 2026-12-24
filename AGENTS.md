# Repository rules

Keep Apache-2.0. Describe only public HTTP contracts. Exclude credentials, private infrastructure, raw logs, training pipelines, datasets, hash lists and model weights. S1 enforcement is unconditional. Use harmless metadata indicators only. Write plain language, formal usted in Spanish and no em dashes. Run all checks in CONTRIBUTING.md. Never publish or deploy without explicit authorization.

Core Safety is always on as the front door for every Blasto Core deployment. Third-party AI applications can choose whether to adopt it. Keep `enforce` as the default and require it for Blasto Core. Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. Fail closed on content requests by default and allow and log borderline cases.

## BlastoSpec

The BlastoSpec for this repository is `spec/core-safety.blastospec`. Read it before you change anything. Every code, API, policy or behavior change must keep the BlastoSpec updated in the same pull request. Keep the root `.blastospec` and `spec/core-safety.blasto.json` as identical copies of it. The `blastospec-coverage` CI workflow enforces this with `python3 scripts/blastospec_coverage.py`, and `npm test` fails when the copies differ or a safety invariant is missing.
