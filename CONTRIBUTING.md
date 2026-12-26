# Contributing

Use Node 20.19+ and Python 3.10+. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`, `npm run eval`, `python3 -m pytest sdk/python` and both scripts in scripts/ with Node. Install pytest separately.

Run `python3 scripts/blastospec_coverage.py` and `python3 scripts/test_blastospec_coverage.py` too. When a change affects code, APIs, policy or behavior, update the BlastoSpec in `.blastospec`, copy it to `spec/core-safety.blasto.json`, and keep the route list in `spec/core-safety-routes.blastospec` current. The `blastospec-coverage` CI workflow fails when a detected route is missing from the spec.

Submit focused pull requests with harmless regression tests, policy effects, relevant English and Spanish updates and licensing notes. Never copy production traffic into tests. Report vulnerabilities privately under SECURITY.md. Contributions use Apache-2.0.
