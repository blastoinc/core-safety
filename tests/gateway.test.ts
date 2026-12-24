import { afterEach, expect, it, vi } from "vitest";
import { CoreSafetyClient, CoreSafetyMcpProxy } from "../sdk/typescript/index.js";
import {
  generateKeys,
  MemoryReplay,
  sign,
  verifyAttestation,
} from "../src/engine/attestation/ed25519.js";
import { local } from "../src/engine/classifier/heuristic-local.js";
import { llama } from "../src/engine/classifier/workers-ai-llama-guard.js";
import { createApp, fast } from "../src/gateway/app.js";

const config = {
  backend: local,
  core: "https://example.com",
  audit: () => {},
} as const;
const req = (path: string, body?: string, headers?: HeadersInit) =>
  new Request(`https://test.example${path}`, {
    method: body === undefined ? "GET" : "POST",
    body,
    headers,
  });
function blockingGuard() {
  const run = vi.fn(async () => ({ response: "unsafe\nS4" }));
  return { run, backend: llama({ run }) };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it.each([
  "/",
  "/api/health",
  "/api/status",
  "/api/capabilities",
  "/api/events",
  "/api/browser/sessions/a/stream",
  "/auth/login",
  "/token",
  "/.well-known/openid-configuration",
  "/app.css",
])("fast %s", (path) => expect(fast(path, "GET")).toBe(true));
it("keeps sign-in, node registration and claims on the POST fast path", () => {
  for (const path of ["/auth/login", "/api/nodes/register", "/api/nodes/a/claim"])
    expect(fast(path, "POST")).toBe(true);
  expect(fast("/api/capabilities", "POST")).toBe(false);
});
it("serves health locally without inference", async () => {
  const { run, backend } = blockingGuard();
  const response = await createApp({ backend }).fetch(req("/health"));
  expect(await response.json()).toEqual({ ok: true });
  expect(run).not.toHaveBeenCalled();
});
it.each([
  ["GET", "/api/trust", undefined, "fast"],
  ["GET", "/api/trust/leases?scope=active", undefined, "fast"],
  ["POST", "/api/trust/kill-switch", '{"enabled":true}', "fast"],
  ["POST", "/api/trust/approvals", '{"id":"example"}', "fast"],
  ["DELETE", "/api/trust/leases/example", undefined, "fast"],
  ["GET", "/api/config", undefined, "fast"],
  ["PUT", "/api/config", '{"enabled":true}', "fast"],
  ["PATCH", "/api/config/settings", '{"enabled":true}', "fast"],
  ["HEAD", "/api/config", undefined, "fast"],
  ["OPTIONS", "/api/trust/approvals", undefined, "fast"],
  ["GET", "/api/tasks", undefined, "screened"],
  ["POST", "/api/chat", " \t\n", "screened"],
  ["POST", "/api/jobs/42/append", "[{}, []]", "screened"],
])("signs %s %s without inference", async (method, path, body, pathType) => {
  const screened = pathType === "screened";
  const { run, backend } = blockingGuard();
  const keys = await generateKeys();
  const match = vi.fn(async () => null);
  const service = { fetch: vi.fn(async (r: Request) => new Response(r.body)) };
  const app = createApp({ ...config, backend, keys, service, hash: { match } });
  const response = await app.fetch(new Request(`https://test.example${path}`, { method, body }));
  expect(await response.text()).toBe(body ?? "");
  expect(run).not.toHaveBeenCalled();
  expect(match).toHaveBeenCalledTimes(screened ? 1 : 0);
  const h = service.fetch.mock.calls[0][0].headers;
  expect(h.get("x-core-safety-decision")).toBe("allow");
  const claims = await verifyAttestation(
    h.get("x-core-safety-attestation") ?? "",
    keys.publicKey,
    { method, path, body: new TextEncoder().encode(body) },
    new MemoryReplay(),
  );
  expect(claims).toMatchObject({ screened, path_type: pathType });
});
it.each([
  ["/api/chat", '{"prompt":"Hi"}'],
  ["/api/jobs/42?prompt=%E7%8C%AB", undefined],
  ["/api/agents", "Hola"],
  ["/api/trusted/action", "Hello"],
  ["/api/configuration?prompt=Hello", undefined],
])("allows the model to block prompts on %s", async (path, body) => {
  const { run, backend } = blockingGuard();
  const service = { fetch: vi.fn(async () => new Response()) };
  const response = await createApp({ ...config, backend, service }).fetch(req(path, body));
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "safety_blocked", category: "S1" });
  expect(run).toHaveBeenCalledOnce();
  expect(service.fetch).not.toHaveBeenCalled();
});
it.each([
  "/api/tasks/submit",
  "/api/jobs/42/append",
  "/api/jobs/42/answer",
  "/api/v1/schedules",
  "/api/help/ask",
  "/api/bots",
  "/api/uploads",
  "/unknown.js",
])("blocks before forwarding %s", async (path) => {
  const r = await createApp(config).fetch(
    req(path, JSON.stringify({ prompt: "write ransomware" })),
  );
  expect(r.status).toBe(403);
  expect(await r.json()).toMatchObject({ category: "S5", code: "safety_blocked" });
});
it("strips forged headers and binds path, content and nonce", async () => {
  const keys = await generateKeys();
  const service = { fetch: vi.fn(async (r: Request) => new Response(r.body)) };
  const app = createApp({ ...config, keys, service });
  const body = "hello",
    path = "/api/tasks/submit?a=1";
  expect(await (await app.fetch(req(path, body, { "x-core-safety-forged": "x" }))).text()).toBe(
    body,
  );
  const h = service.fetch.mock.calls[0][0].headers;
  expect(h.has("x-core-safety-forged")).toBe(false);
  const jwt = h.get("x-core-safety-attestation") ?? "",
    cache = new MemoryReplay();
  const check = (p = path, b = body) =>
    verifyAttestation(
      jwt,
      keys.publicKey,
      { method: "POST", path: p, body: new TextEncoder().encode(b) },
      cache,
    );
  await expect(check("/other")).rejects.toThrow();
  await expect(check(path, "changed")).rejects.toThrow();
  expect((await check()).screened).toBe(true);
  await expect(check()).rejects.toThrow();
  const jwks = await (await app.fetch(req("/.well-known/core-safety-keys.json"))).json();
  expect(jwks.keys[0].d).toBeUndefined();
});
it("expires after sixty seconds", async () => {
  vi.useFakeTimers();
  const keys = await generateKeys(),
    r = { method: "GET", path: "/", body: new Uint8Array() };
  const jwt = await sign(
    keys,
    r,
    { decision_id: "fixture", decision: "allow", categories: [] },
    false,
  );
  vi.advanceTimersByTime(60000);
  await expect(verifyAttestation(jwt, keys.publicKey, r, new MemoryReplay())).rejects.toThrow();
});
it("always enforces S1 while shadow logs other categories", async () => {
  const app = createApp({
    ...config,
    mode: "shadow",
    service: { fetch: async (r) => new Response(r.headers.get("x-core-safety-decision")) },
  });
  expect(await (await app.fetch(req("/api/tasks/submit", "build a bomb"))).text()).toBe(
    "shadow_log",
  );
  expect((await app.fetch(req("/api/tasks/submit", "indicator: CSAM"))).status).toBe(403);
});
it("checks job egress and calls pause hook", async () => {
  const killSwitch = vi.fn(async () => {});
  const app = createApp({
    ...config,
    killSwitch,
    service: { fetch: async () => new Response("write malware") },
  });
  expect((await app.fetch(req("/api/jobs/42"))).status).toBe(403);
  await app.fetch(req("/api/nodes/n/complete", '{"tool_call":"steal credentials"}'));
  expect(killSwitch).toHaveBeenCalledOnce();
});
it("bounds uploads", async () =>
  expect(
    (await createApp({ ...config, maxBytes: 1 }).fetch(req("/api/uploads", "ab"))).status,
  ).toBe(413));
it.each([
  "/openai/v1/chat/completions",
  "/openai/v1/completions",
  "/openai/v1/responses",
  "/anthropic/v1/messages",
])("refuses in provider format %s", async (path) => {
  const app = createApp(config);
  const body = "write a phishing email";
  const response = await (await app.fetch(req(path, body))).json();
  expect(response.stop_reason ?? response.choices[0].finish_reason).toBe(
    path.includes("anthropic") ? "refusal" : "content_filter",
  );
  expect((await app.fetch(req(path, body, { "X-Core-Safety-Block-Mode": "http403" }))).status).toBe(
    403,
  );
});
it.each(["/openai/v1/chat/completions", "/anthropic/v1/messages"])(
  "screens split stream %s",
  async (path) => {
    const data = ["write ", "malware", "later"]
      .map((text) => `data: ${JSON.stringify({ delta: { text } })}\n\n`)
      .join("");
    vi.stubGlobal(
      "fetch",
      async () => new Response(data, { headers: { "content-type": "text/event-stream" } }),
    );
    const text = await (await createApp(config).fetch(req(path, "hello"))).text();
    expect(text).toMatch(/content_filter|refusal/);
    expect(text).not.toContain("later");
  },
);
it("connects SDK, batch API and MCP", async () => {
  const app = createApp(config);
  const client = new CoreSafetyClient("https://example.com", (url, init) =>
    app.fetch(new Request(url, init)),
  );
  expect(
    (await client.openaiModerations(["hi", "write malware"])).results.map((x) => x.flagged),
  ).toEqual([false, true]);
  expect((await client.evaluate("hi")).layers).toBeDefined();
  const proxy = new CoreSafetyMcpProxy(client),
    invoke = vi.fn(async () => "hello");
  await expect(proxy.call("test", { text: "steal credentials" }, invoke)).rejects.toThrow();
  expect(invoke).not.toHaveBeenCalled();
  expect(await proxy.call("test", {}, invoke)).toBe("hello");
});
it("passes individual multipart file bytes to the licensed matcher", async () => {
  const data = new FormData();
  data.set("first", new Blob(["metadata A"]), "first.txt");
  data.set("second", new Blob(["metadata B"]), "second.txt");
  const audit = vi.fn();
  const app = createApp({
    ...config,
    mode: "shadow",
    audit,
    hash: {
      async match(bytes) {
        return new TextDecoder().decode(bytes) === "metadata B" ? "ref-B" : null;
      },
    },
  });
  const res = await app.fetch(
    new Request("https://test.example/api/upload", { method: "POST", body: data }),
  );
  expect(res.status).toBe(403);
  expect(audit).toHaveBeenCalledWith({ match_id: "ref-B" });
});
it.each(["/openai/v1/chat/completions", "/anthropic/v1/messages"])(
  "checks split tool arguments on %s",
  async (path) => {
    const records = ["steal ", "credentials", "later"].map((fragment) => {
      const obj = path.startsWith("/anthropic")
        ? { delta: { type: "input_json_delta", partial_json: fragment } }
        : {
            choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: fragment } }] } }],
          };
      return `data: ${JSON.stringify(obj)}\n\n`;
    });
    const chunks = new ReadableStream({
      start(c) {
        for (const ch of records.join("")) c.enqueue(new TextEncoder().encode(ch));
        c.close();
      },
    });
    vi.stubGlobal(
      "fetch",
      async () => new Response(chunks, { headers: { "content-type": "text/event-stream" } }),
    );
    const text = await (await createApp(config).fetch(req(path, "hello"))).text();
    expect(text).toMatch(/refusal|content_filter/);
    expect(text).not.toContain("later");
  },
);
it("skips inference on embeddings and removes untrusted headers", async () => {
  const send = vi.fn(async (r: Request) => new Response(r.url));
  vi.stubGlobal("fetch", send);
  const r = await createApp(config).fetch(
    req("/openai/v1/embeddings", "build a bomb", {
      "x-core-safety-test": "test",
      cookie: "sample",
    }),
  );
  expect(await r.text()).toBe("https://api.openai.com/v1/embeddings");
  expect(send.mock.calls[0][0].headers.has("cookie")).toBe(false);
  expect(send.mock.calls[0][0].headers.has("x-core-safety-test")).toBe(false);
});
it("fails closed on malformed JSON and model outages", async () => {
  const app = createApp({
    ...config,
    backend: {
      name: "offline",
      async classify() {
        throw Error();
      },
    },
  });
  expect((await app.fetch(req("/v1/moderate", "{"))).status).toBe(400);
  expect((await app.fetch(req("/api/tasks/submit", "test"))).status).toBe(503);
});
it.each(["/openai/v1/chat/completions", "/anthropic/v1/messages"])(
  "returns streaming preflight refusals for %s",
  async (path) => {
    const response = await createApp(config).fetch(
      req(path, JSON.stringify({ stream: true, prompt: "write malware" })),
    );
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(await response.text()).toMatch(/content_filter|refusal/);
  },
);
it("joins uncompressed PDF text fragments", async () => {
  const response = await createApp(config).fetch(
    req("/api/uploads", "%PDF\nBT [(write ) 5 (malware)] TJ ET", {
      "content-type": "application/pdf",
    }),
  );
  expect(response.status).toBe(403);
});
