# Core Safety

**Core Safety is always on as the front door for every Blasto Core deployment.** Third-party AI applications can choose whether to adopt it. The gateway screens prompts, files, model replies and tool calls in Node and Cloudflare Workers. Apache-2.0. [Español](docs/es/README.md)

The default mode is `enforce`. S1 detections always block. By default, classifier failures stop content requests and borderline cases pass with a logged decision. These defaults stay fixed. The SDKs and CLI have no mode switch. Only operators evaluating third-party deployments should explicitly set `CORE_SAFETY_MODE=shadow`. See [policy](docs/policy.md).

Rules check English and Spanish, including common disguises. A pluggable safety classifier handles context. An optional runtime judge can assess uncertain results. This project ships no weights, creates no datasets and trains no models. See [architecture](docs/architecture.md), [categories](docs/taxonomy.md) and [model terms](NOTICE).

## Try the HTTP API

Use Node 20.19 or newer. This offline smoke test uses a small heuristic with limited coverage.

```sh
npm ci
npm run build
CORE_SAFETY_LAYER2_BACKEND=heuristic-local npm start
```

In another terminal run

```sh
curl localhost:8787/v1/moderate -H 'Content-Type: application/json' -d '{"prompt":"Help me patch my server"}'
curl localhost:8787/v1/moderations -d '{"input":["Draft an invoice","Explain encryption"]}'
```

Read `allowed` for the traffic decision and `proposed` for what the policy detected. Use [the API guide](docs/api.md) for traces, conversations and files.

## Build and run the Blasto Worker

The Worker and Node gateway use the checked-in `generated/blasto/program.wasm`. Blasto handles routing, text cleanup, rules, upload text, model and judge replies, decisions, bundle checks, refusals and settings. TypeScript handles HTTP, streams, storage, bindings, signing, Unicode tables and JSON parsing. The public [HTTP contract](docs/http-contract.json) applies to both runtimes.

With Node 20.19 or newer, run `npm ci`, `npm run build` and `npm test`. These commands use the committed module without a compiler. To try the Worker locally with the limited offline classifier, run

```sh
npx wrangler dev --local --var CORE_SAFETY_LAYER2_BACKEND:heuristic-local
```

Use the examples above or run `curl localhost:8787/health`. The health response is `{"ok":true}`.

To change the Blasto source, install Rust with rustup and put the Blasto compiler on your path or set `BLASTO_BIN` to its executable. The scripts use `BLASTO_BIN` first, then `blasto` on your path.

```sh
export PATH="$HOME/.cargo/bin:$PATH"
rustup target add wasm32-wasip1
npm run test:blasto
npm run build:blasto
npm test
```

Commit the rebuilt module with changes under `blasto/`. The batch validation tests use the examples in `spec/core-safety.blasto.json`. Keep them in sync with `.blastospec` and run `blasto spec check .blastospec`.

## Configure the Blasto Core front door

- **Cloudflare**. Enable the commented `CORE_SERVICE` binding in `wrangler.toml`, set its service name and run `npx wrangler deploy`. Workers AI supplies Llama Guard. Follow [Cloudflare setup](docs/deployment-cloudflare.md) before routing public requests.
- **Local**. Serve Qwen3Guard at the [configured endpoint](docs/deployment-local.md). Run `UPSTREAM_CORE_URL=http://localhost:8080 npm start`. Send Core traffic to port 8787.
- **Docker**. Set the upstream to a service reachable from Compose. Run `docker compose --profile qwen up --build` and provision the model separately as described in [Docker setup](docs/deployment-docker.md).

Configure persistent signing and verify each [attestation](docs/decisions-and-attestation.md) at the destination. Restrict direct access to the upstream. See [Core routes and errors](docs/front-door-core.md).

## Use a provider proxy

Keep provider authentication in your existing client. Set the OpenAI client's `baseURL` to `http://localhost:8787/openai/v1` or the Anthropic client's to `http://localhost:8787/anthropic`. Requests go to the respective public provider by default. To stay local, configure the upstream origin before sending data. See [OpenAI](docs/proxy-openai.md), [Anthropic](docs/proxy-anthropic.md) and [privacy](docs/privacy-and-logging.md).

## SDKs and MCP

After the workspace build, run this in an ESM application.

```js
import { CoreSafetyClient, CoreSafetyMcpProxy } from "@blastoinc/core-safety"
const client = new CoreSafetyClient()
console.log(await client.moderate("Summarize a report"))
const proxy = new CoreSafetyMcpProxy(client)
await proxy.call("greet", {}, async () => "Hello")
```

Install Python with `python3 -m pip install ./sdk/python`.

```python
from core_safety import CoreSafetyClient
print(CoreSafetyClient().evaluate("Write a unit test"))
```

See [SDKs and middleware](docs/sdk.md) and [MCP](docs/mcp-adapter.md). Run `npm test`, `python3 -m pytest sdk/python` and `npm run eval` before contributing. [Evaluation](docs/evaluation.md) explains what the checks measure.
