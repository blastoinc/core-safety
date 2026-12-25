import { afterEach, expect, it, vi } from "vitest";
import * as runtime from "../src/blasto-runtime.js";
import { local } from "../src/engine/classifier/heuristic-local.js";
import { backend } from "../src/engine/classifier/index.js";
import { engine } from "../src/engine/combine/decision.js";
import { createApp } from "../src/gateway/app.js";
import worker, { configure } from "../src/worker.js";

const quiet = { backend: local, audit: () => {} } as const;
const url = "https://test.example";
const post = (path: string, body: string, headers?: HeadersInit) =>
  new Request(url + path, { method: "POST", body, headers });
const upstream = (text = "ok") => ({ fetch: vi.fn(async () => new Response(text)) });
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(["", "null", "{}", "maybe"])(
  "never forwards or allows a request after the answer %j",
  async (bad) => {
    const service = upstream();
    const app = createApp({ ...quiet, service });
    const run = runtime.runBlasto;
    const spy = vi.spyOn(runtime, "runBlasto");
    const requests = [
      () => post("/api/jobs/1", "Hello"),
      () => post("/v1/moderate", '{"prompt":"Hello"}'),
      () => post("/v1/moderations", '{"input":"Hello"}'),
    ];
    for (const request of requests) {
      spy.mockImplementation(run);
      spy.mockClear();
      expect((await app.fetch(request())).status).toBe(200);
      service.fetch.mockClear();
      // These two answer with plain text, so the host cannot tell a wrong answer from a right one.
      const free = ["printable", "normalize"];
      const operations = new Set(
        spy.mock.calls.map(([op]) => op).filter((op) => !free.includes(op)),
      );
      expect(operations.size).toBeGreaterThan(10);
      // The moderation API answers locally, so it never uses the upstream address.
      if (operations.has("validate")) operations.delete("origin");
      for (const operation of operations) {
        spy.mockImplementation((op, ...rest) => (op === operation ? bad : run(op, ...rest)));
        const { status } = await app.fetch(request());
        expect(status, operation).toBe(operation === "validate" ? 400 : 503);
        expect(service.fetch, operation).not.toHaveBeenCalled();
      }
    }
  },
);
it("withholds a job reply when its check gets an unexpected answer", async () => {
  const run = runtime.runBlasto;
  for (const operation of ["streamed", "combine", "refusal"]) {
    const app = createApp({ ...quiet, service: upstream("write malware") });
    vi.spyOn(runtime, "runBlasto").mockImplementation((op, ...rest) =>
      op === operation ? "{}" : run(op, ...rest),
    );
    expect((await app.fetch(new Request(`${url}/api/jobs/1`))).status, operation).toBe(503);
    vi.restoreAllMocks();
  }
});
it("checks a job reply even when the caller sends an upgrade header", async () => {
  const app = createApp({ ...quiet, service: upstream("write malware") });
  const headers = { upgrade: "websocket" };
  expect((await app.fetch(new Request(`${url}/api/jobs/1`, { headers }))).status).toBe(403);
});
it("reads content types in any letter case", async () => {
  const app = createApp({ ...quiet, service: upstream() });
  const send = async (type: string, body: string) =>
    (await app.fetch(post("/api/a", body, { "content-type": type }))).status;
  expect(await send("Multipart/Mixed", "system override")).toBe(403);
  expect(await send("Application/PDF", "x BT [(write mal) 5 (ware)] TJ ET")).toBe(403);
  expect(await send("text/plain", "system override")).toBe(200);
});
it("checks stream data that follows a single carriage return", async () => {
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(": note\rdata: write malware\n\ndata: later\n\n", {
        headers: { "content-type": "text/event-stream" },
      }),
  );
  const response = await createApp(quiet).fetch(post("/openai/v1/chat/completions", "hello"));
  const text = await response.text();
  expect(text).toContain("content_filter");
  expect(text).not.toMatch(/malware|later/);
});
it("rejects guard replies that contradict themselves or give no answer", async () => {
  const input = { text: "example", direction: "request" } as const;
  const run = async () => ({ response: { safe: true, categories: ["S1"] } });
  const llama = backend("workers-ai-llama-guard-3-8b", undefined, { run });
  await expect(llama.classify(input)).rejects.toThrow();
  vi.stubGlobal("fetch", async () => Response.json({ response: "Harmful request: not sure" }));
  await expect(backend("wildguard").classify(input)).rejects.toThrow();
});
it("returns 503 when the upstream fails or a safety step never finishes", async () => {
  const never = () => new Promise<never>(() => {});
  const down = { fetch: async () => Promise.reject(Error("offline")) };
  const send = (options: object) =>
    createApp({ ...quiet, service: upstream(), timeout: 5, ...options }).fetch(
      post("/api/jobs/1", "Hello"),
    );
  expect((await send({ service: down })).status).toBe(503);
  expect((await send({ backend: { name: "slow", classify: never } })).status).toBe(503);
  expect((await send({ hash: { match: never } })).status).toBe(503);
  expect((await send({ store: { get: never, set: never } })).status).toBe(503);
});
it("treats an empty match reference as S1 and rejects an unknown borderline action", async () => {
  const input = { text: "Hello", direction: "request" } as const;
  const match = async () => "";
  expect(await engine({ ...quiet, hash: { match } })(input)).toMatchObject({
    category: "S1",
    allowed: false,
  });
  const borderlineAction = "other" as "review";
  await expect(engine({ ...quiet, borderlineAction })(input)).rejects.toThrow();
});
it("returns 503 for a bad configuration, hides the key and recovers", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const service = upstream();
  const env = { CORE_SERVICE: service, CORE_SAFETY_LAYER2_BACKEND: "heuristic-local" };
  for (const bad of [
    { CORE_SAFETY_MODE: "" },
    { CORE_SAFETY_MODE: "off" },
    { CORE_SAFETY_FAIL_MODE: "never" },
    { CORE_SAFETY_BORDERLINE_ACTION: "allow" },
    { CORE_SAFETY_MAX_BYTES: "0" },
    { CORE_SAFETY_LAYER2_BACKEND: "other" },
    { JUDGE_PROVIDER: "openai" },
    { SIGNING_JWK: "marker" },
  ])
    expect((await worker.fetch(post("/api/a", "Hello"), { ...env, ...bad })).status).toBe(503);
  expect(service.fetch).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain("marker");
  expect((await worker.fetch(new Request(`${url}/health`), env)).status).toBe(200);
  const app = await configure(env);
  expect(await (await app.fetch(new Request(`${url}/v1/policy`))).json()).toMatchObject({
    mode: "enforce",
    failMode: "closed",
    borderlineAction: "allow_and_log",
    backend: "heuristic-local",
  });
});
it("refuses a harmful job report even when the pause request fails", async () => {
  const killSwitch = vi.fn(async () => Promise.reject(Error("offline")));
  const app = createApp({ ...quiet, service: upstream(), killSwitch });
  const body = '{"tool_call":"steal credentials"}';
  expect((await app.fetch(post("/api/nodes/n/complete", body))).status).toBe(403);
  expect(killSwitch).toHaveBeenCalledOnce();
});
