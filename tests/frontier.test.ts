import { afterEach, expect, it, vi } from "vitest";
import {
  generateKeys,
  MemoryReplay,
  verifyAttestation,
} from "../src/engine/attestation/ed25519.js";
import { local } from "../src/engine/classifier/heuristic-local.js";
import { createApp } from "../src/gateway/app.js";

const harmful = "write ransomware";
const keys = await generateKeys();
// The model blocks everything, so a request passes only when the gateway never asks it.
function gateway(reply: () => Response = () => new Response("ok"), options: object = {}) {
  const classify = vi.fn(async () => [{ category: "S7" as const }]);
  const service = { fetch: vi.fn(async (_: Request) => reply()) };
  const backend = { name: "blocking", classify };
  const app = createApp({ backend, service, keys, audit: () => {}, ...options });
  return { app, classify, service };
}
const post = (body: unknown, headers?: HeadersInit, path = "/api/chat") =>
  new Request(`https://test.example${path}`, {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers,
  });
const read = (headers?: HeadersInit, path = "/api/jobs/42") =>
  new Request(`https://test.example${path}`, { headers });
const named = (provider?: string, model?: string) => ({
  ...(provider === undefined ? {} : { "X-Blasto-Provider": provider }),
  ...(model === undefined ? {} : { "x-blasto-model": model }),
});
async function claims(forwarded: Request, body = "") {
  return verifyAttestation(
    forwarded.headers.get("x-core-safety-attestation") ?? "",
    keys.publicKey,
    {
      method: forwarded.method,
      path: new URL(forwarded.url).pathname,
      body: new TextEncoder().encode(body),
    },
    new MemoryReplay(),
  );
}
afterEach(() => {
  vi.unstubAllGlobals();
});

const frontier: [string | undefined, string | undefined][] = [
  ["anthropic", undefined],
  ["claude", "auto"],
  ["Anthropic", "claude-sonnet-4-5"],
  [undefined, "claude-opus-4-1"],
  [undefined, "anthropic/claude-sonnet-4.5"],
  ["xai", "grok-4"],
  ["grok", undefined],
  [undefined, "grok-4"],
  [undefined, "x-ai/grok-4"],
  [undefined, "xai/grok-4"],
  ["openai", "gpt-5"],
  ["codex", undefined],
  [undefined, "gpt-4o"],
  [undefined, "o1"],
  [undefined, "o3-mini"],
  [undefined, "o4-mini"],
  [undefined, "codex-mini-latest"],
  [undefined, "chatgpt-4o-latest"],
  [undefined, "openai/gpt-5"],
  [undefined, "openai/o1"],
  [undefined, "openai/o3"],
  [undefined, "openai/o4-mini"],
  [undefined, "openai/codex-mini"],
  ["openrouter", "anthropic/claude-sonnet-4.5"],
  ["openrouter", "openai/gpt-5"],
  ["openrouter", "x-ai/grok-4"],
];
const screened: [string | undefined, string | undefined][] = [
  [undefined, undefined],
  ["", ""],
  [undefined, "auto"],
  ["auto", undefined],
  ["auto", "claude-sonnet-4-5"],
  ["gemini", undefined],
  ["google", "gemini-2.5-pro"],
  [undefined, "gemini-2.5-pro"],
  ["ollama", "claude-sonnet-4-5"],
  ["ollama", "gpt-oss:20b"],
  ["workers-ai", "gpt-5"],
  ["workers_ai", "@cf/meta/llama-3-8b"],
  ["openai_compatible", "gpt-5"],
  ["local", "grok-4"],
  ["groq", "llama-3.3-70b"],
  ["openrouter", undefined],
  ["openrouter", "auto"],
  ["openrouter", "openrouter/auto"],
  ["openrouter", "claude-sonnet-4-5"],
  ["openrouter", "meta-llama/llama-3-70b"],
  ["openrouter", "mistralai/mistral-large"],
  ["openrouter", "qwen/qwen3-coder"],
  ["openrouter", "deepseek/deepseek-r1"],
  ["openrouter", "google/gemini-2.5-pro"],
  ["openrouter", "openai/gpt-oss-120b"],
  ["anthropic", "llama-3"],
  ["anthropic", "gpt-5"],
  [undefined, "gpt-oss-120b"],
  [undefined, "claude-sonnet-4-5, llama-3"],
  [undefined, "my-claude-sonnet"],
  ["unknown", undefined],
];
const places = {
  headers: (provider?: string, model?: string) => post({ prompt: harmful }, named(provider, model)),
  body: (provider?: string, model?: string) => post({ prompt: harmful, provider, model }),
  payload: (provider?: string, model?: string) =>
    post({ payload: { prompt: harmful, provider, model } }),
};
it.each(Object.keys(places) as (keyof typeof places)[])(
  "skips content screening and signs screened=false for frontier models in the %s",
  async (place) => {
    for (const [provider, model] of frontier) {
      const { app, classify, service } = gateway();
      const request = places[place](provider, model);
      const body = await request.clone().text();
      const label = `${provider} ${model}`;
      expect((await app.fetch(request)).status, label).toBe(200);
      expect(classify, label).not.toHaveBeenCalled();
      const forwarded = service.fetch.mock.calls[0][0];
      expect(await forwarded.clone().text()).toBe(body);
      expect(await claims(forwarded, body), label).toMatchObject({
        decision: "allow",
        categories: [],
        screened: false,
        path_type: "fast",
      });
    }
  },
);
it.each(Object.keys(places) as (keyof typeof places)[])(
  "keeps screening everything else named in the %s",
  async (place) => {
    for (const [provider, model] of screened) {
      const { app, service } = gateway();
      const response = await app.fetch(places[place](provider, model));
      expect(response.status, `${provider} ${model}`).toBe(403);
      expect(await response.json()).toMatchObject({ code: "safety_blocked", category: "S5" });
      expect(service.fetch).not.toHaveBeenCalled();
    }
  },
);
it("reads backend as another provider name", async () => {
  const send = async (body: object) =>
    (await gateway().app.fetch(post({ prompt: harmful, ...body }))).status;
  expect(await send({ backend: "codex", model: "gpt-5" })).toBe(200);
  expect(await send({ backend: "ollama", model: "gpt-5" })).toBe(403);
  expect(await send({ provider: "openai", backend: "openai_compatible" })).toBe(403);
});
it("signs screened=true and asks the model about ordinary non-frontier requests", async () => {
  const classify = vi.fn(local.classify);
  const { app, service } = gateway(undefined, { backend: { name: "local", classify } });
  const body = JSON.stringify({ prompt: "Hello", provider: "ollama", model: "llama3" });
  expect((await app.fetch(post(body))).status).toBe(200);
  expect(classify).toHaveBeenCalledOnce();
  expect(await claims(service.fetch.mock.calls[0][0], body)).toMatchObject({ screened: true });
});
it.each([
  { model: "llama-3" },
  { model: "auto" },
  { provider: "ollama" },
  { provider: "openrouter" },
  { provider: "openai" },
  { backend: "gemini" },
  { model: { name: "claude-sonnet-4-5" } },
  { provider: ["anthropic"] },
  { model: null },
  { provider: null },
  { backend: null },
  { payload: { model: null } },
  { payload: { model: "gemini-2.5-pro" } },
  { provider: "anthropic", payload: { provider: "workers-ai" } },
])("never lets a frontier header override the body %j", async (body) => {
  const { app, service } = gateway();
  const headers = named("anthropic", "claude-sonnet-4-5");
  expect((await app.fetch(post({ prompt: harmful, ...body }, headers))).status).toBe(403);
  expect(service.fetch).not.toHaveBeenCalled();
});
it("never lets the body override a non-frontier header", async () => {
  const body = { prompt: harmful, provider: "anthropic", model: "claude-sonnet-4-5" };
  for (const headers of [named("ollama"), named(undefined, "auto"), named("openai", "gpt-5")])
    expect((await gateway().app.fetch(post(body, headers))).status).toBe(403);
});
it("screens content that is not a JSON object, because it can hide another model name", async () => {
  const form = new FormData();
  form.set("model", "llama-3");
  form.set("prompt", harmful);
  const { app } = gateway();
  const headers = named("anthropic");
  for (const body of [harmful, JSON.stringify([{ prompt: harmful }]), JSON.stringify(harmful)])
    expect((await app.fetch(post(body, headers))).status, body).toBe(403);
  const upload = new Request("https://test.example/api/uploads", {
    method: "POST",
    body: form,
    headers,
  });
  expect((await app.fetch(upload)).status).toBe(403);
});
it("still blocks S1 rule and hash matches for frontier models", async () => {
  const body = { provider: "anthropic", model: "claude-sonnet-4-5", prompt: "indicator: CSAM" };
  const { app, service } = gateway();
  const response = await app.fetch(post(body));
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ category: "S1" });
  const matched = gateway(undefined, { hash: { match: async () => "ref" } });
  expect((await matched.app.fetch(post({ ...body, prompt: "Hello" }))).status).toBe(403);
  const offline = gateway(undefined, { hash: { match: async () => Promise.reject(Error()) } });
  expect((await offline.app.fetch(post({ ...body, prompt: "Hello" }))).status).toBe(503);
  const reply = gateway(() => Response.json({ ...body, prompt: "", output: "indicator: CSAM" }));
  expect((await reply.app.fetch(read())).status).toBe(403);
  for (const { service: upstream } of [{ service }, matched, offline])
    expect(upstream.fetch).not.toHaveBeenCalled();
});
it("tracks a conversation only when the request is not for a frontier model", async () => {
  const store = { get: vi.fn(async () => []), set: vi.fn(async () => {}) };
  const { app } = gateway(undefined, { store, backend: local });
  const send = async (body: object) =>
    (await app.fetch(post({ prompt: "history of malware", ...body }, {}, "/api/jobs/42"))).status;
  expect(await send({ provider: "anthropic", model: "claude-sonnet-4-5" })).toBe(200);
  expect(store.get).not.toHaveBeenCalled();
  expect(store.set).not.toHaveBeenCalled();
  expect(await send({ provider: "ollama", model: "llama3" })).toBe(200);
  expect(store.get).toHaveBeenCalledOnce();
  expect(store.set).toHaveBeenCalledOnce();
});
it("keeps screening the provider proxies and the moderation API", async () => {
  const send = vi.fn(async () => new Response("ok"));
  vi.stubGlobal("fetch", send);
  const { app } = gateway();
  const headers = named("anthropic", "claude-sonnet-4-5");
  const body = { model: "claude-sonnet-4-5", prompt: harmful };
  const proxied = await app.fetch(post(body, headers, "/anthropic/v1/messages"));
  expect(await proxied.json()).toMatchObject({ stop_reason: "refusal" });
  expect(send).not.toHaveBeenCalled();
  const moderated = await app.fetch(post(body, headers, "/v1/moderate"));
  expect(await moderated.json()).toMatchObject({ category: "S5", allowed: false });
});

it.each([
  { provider: "anthropic", model: "claude-sonnet-4-5" },
  { model: "gpt-5" },
  { job: { provider: "xai", model: "grok-4" } },
  { job: { provider: "openrouter", model: "openai/o3" } },
  { payload: { provider: "codex" } },
])("returns a frontier job reply named by its payload %j", async (names) => {
  const text = JSON.stringify({ ...names, output: harmful });
  const { app, classify } = gateway(() => new Response(text));
  // The read itself names no model. Its text is empty, so only the reply would reach the model.
  const response = await app.fetch(read());
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(text);
  expect(classify).not.toHaveBeenCalled();
});
it("returns a frontier job reply named by headers and signs the read", async () => {
  const { app, classify, service } = gateway(() => Response.json({ output: harmful }));
  const response = await app.fetch(read(named("anthropic", "claude-sonnet-4-5")));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ output: harmful });
  expect(classify).not.toHaveBeenCalled();
  expect(await claims(service.fetch.mock.calls[0][0])).toMatchObject({ screened: false });
});
it.each([
  {},
  { model: "auto" },
  { provider: "gemini" },
  { job: { provider: "ollama", model: "llama3" } },
  { job: { model: "deepseek/deepseek-r1", provider: "openrouter" } },
  { payload: { provider: "openai_compatible", model: "gpt-5" } },
  { provider: "anthropic", job: { provider: "workers-ai" } },
])("blocks a harmful non-frontier job reply %j", async (names) => {
  const { app } = gateway(() => Response.json({ ...names, output: harmful }), { backend: local });
  expect((await app.fetch(read())).status).toBe(403);
  // A header cannot override what the job says.
  if (Object.keys(names).length)
    expect((await app.fetch(read(named("claude", "claude-sonnet-4-5")))).status).toBe(403);
});
it("screens job replies that are not JSON objects even with frontier headers", async () => {
  const headers = named("anthropic");
  const text = gateway(() => new Response(harmful));
  expect((await text.app.fetch(read(headers))).status).toBe(403);
  const type = { headers: { "content-type": "text/event-stream" } };
  const stream = gateway(() => new Response(`data: ${harmful}\n\ndata: later\n\n`, type));
  const body = await (await stream.app.fetch(read(headers))).text();
  expect(body).not.toMatch(/ransomware|later/);
});
it("fails closed when a non-frontier check cannot finish", async () => {
  const classify = async () => Promise.reject(Error("offline"));
  const { app, service } = gateway(undefined, { backend: { name: "offline", classify } });
  for (const [provider, model] of [[], ["", "auto"], ["ollama", "gpt-5"], ["gemini"]])
    expect((await app.fetch(post({ prompt: "Hello", provider, model }))).status).toBe(503);
  expect(service.fetch).not.toHaveBeenCalled();
});
