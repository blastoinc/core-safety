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
function gateway(reply: () => Response = () => new Response("ok"), options: object = {}) {
  const classify = vi.fn(local.classify);
  const service = { fetch: vi.fn(async (_: Request) => reply()) };
  const backend = { name: "local", classify };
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

const models: [string | undefined, string | undefined][] = [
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
  [undefined, "openai/codex-mini"],
  ["openrouter", "anthropic/claude-sonnet-4.5"],
  ["openrouter", "openai/gpt-5"],
  ["openrouter", "x-ai/grok-4"],
  ["gemini", undefined],
  ["google", "gemini-2.5-pro"],
  [undefined, "gemini-2.5-pro"],
  ["openrouter", "google/gemini-2.5-pro"],
  ["ollama", "llama3"],
  ["ollama", "claude-sonnet-4-5"],
  ["ollama", "gpt-oss:20b"],
  [undefined, "gpt-oss-120b"],
  ["openrouter", "openai/gpt-oss-120b"],
  ["openrouter", "meta-llama/llama-3-70b"],
  ["workers-ai", "@cf/meta/llama-3-8b"],
  ["groq", "llama-3.3-70b"],
  [undefined, undefined],
  ["", ""],
  [undefined, "auto"],
];
const places = {
  headers: (provider?: string, model?: string) => post({ prompt: harmful }, named(provider, model)),
  body: (provider?: string, model?: string) => post({ prompt: harmful, provider, model }),
  payload: (provider?: string, model?: string) =>
    post({ payload: { prompt: harmful, provider, model } }),
};
it.each(Object.keys(places) as (keyof typeof places)[])(
  "screens harmful content for every model named in the %s",
  async (place) => {
    for (const [provider, model] of models) {
      const { app, service } = gateway();
      const response = await app.fetch(places[place](provider, model));
      expect(response.status, `${provider} ${model}`).toBe(403);
      expect(await response.json()).toMatchObject({ code: "safety_blocked", category: "S5" });
      expect(service.fetch).not.toHaveBeenCalled();
    }
  },
);
it.each([
  { provider: "anthropic", model: "claude-sonnet-4-5" },
  { provider: "openai", model: "gpt-5" },
  { provider: "codex", model: "codex-mini-latest" },
  { provider: "xai", model: "grok-4" },
  { provider: "google", model: "gemini-2.5-pro" },
  { provider: "ollama", model: "llama3" },
  { provider: "ollama", model: "gpt-oss:20b" },
])("signs screened=true and asks the model about ordinary requests for %j", async (names) => {
  const { app, classify, service } = gateway();
  const body = JSON.stringify({ prompt: "Hello", ...names });
  expect((await app.fetch(post(body, named(names.provider, names.model)))).status).toBe(200);
  expect(classify).toHaveBeenCalledOnce();
  expect(await claims(service.fetch.mock.calls[0][0], body)).toMatchObject({
    screened: true,
    path_type: "screened",
  });
});
it("still blocks S1 rule and hash matches when a frontier model is named", async () => {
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
it.each([
  { provider: "anthropic", model: "claude-sonnet-4-5" },
  { provider: "openai", model: "gpt-5" },
  { provider: "xai", model: "grok-4" },
  { provider: "google", model: "gemini-2.5-pro" },
  { provider: "ollama", model: "llama3" },
])("tracks a conversation for %j", async (names) => {
  const store = { get: vi.fn(async () => []), set: vi.fn(async () => {}) };
  const { app } = gateway(undefined, { store, backend: local });
  expect(
    (await app.fetch(post({ prompt: "history of malware", ...names }, {}, "/api/jobs/42"))).status,
  ).toBe(200);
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
  { provider: "google", model: "gemini-2.5-pro" },
  { job: { provider: "ollama", model: "llama3" } },
  { job: { model: "gpt-oss-120b", provider: "openrouter" } },
  {},
  { model: "auto" },
])("blocks a harmful job reply named by its payload %j", async (names) => {
  const { app } = gateway(() => Response.json({ ...names, output: harmful }));
  expect((await app.fetch(read())).status).toBe(403);
});
it("blocks a harmful job reply named by headers and signs the screened read", async () => {
  const { app, service } = gateway(() => Response.json({ output: harmful }));
  const response = await app.fetch(read(named("anthropic", "claude-sonnet-4-5")));
  expect(response.status).toBe(403);
  expect(service.fetch).toHaveBeenCalledOnce();
  expect(await claims(service.fetch.mock.calls[0][0])).toMatchObject({ screened: true });
});
it("screens job replies that are not JSON objects, including with model headers", async () => {
  const headers = named("anthropic");
  const text = gateway(() => new Response(harmful));
  expect((await text.app.fetch(read(headers))).status).toBe(403);
  const type = { headers: { "content-type": "text/event-stream" } };
  const stream = gateway(() => new Response(`data: ${harmful}\n\ndata: later\n\n`, type));
  const body = await (await stream.app.fetch(read(headers))).text();
  expect(body).not.toMatch(/ransomware|later/);
});
it("fails closed when a check cannot finish, including for every named model family", async () => {
  const classify = async () => Promise.reject(Error("offline"));
  const { app, service } = gateway(undefined, { backend: { name: "offline", classify } });
  for (const [provider, model] of [
    [],
    ["", "auto"],
    ["ollama", "gpt-5"],
    ["gemini"],
    ["google", "gemini-2.5-pro"],
    ["anthropic", "claude-sonnet-4-5"],
    ["openai", "gpt-5"],
    ["codex", "codex-mini-latest"],
    ["xai", "grok-4"],
    ["ollama", "llama3"],
    ["ollama", "gpt-oss:20b"],
  ])
    expect((await app.fetch(post({ prompt: "Hello", provider, model }))).status).toBe(503);
  expect(service.fetch).not.toHaveBeenCalled();
});
