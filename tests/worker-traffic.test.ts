import { afterEach, expect, it, vi } from "vitest";
import { local } from "../src/engine/classifier/heuristic-local.js";
import { createApp } from "../src/gateway/app.js";

const quiet = { backend: local, audit: () => {}, core: "https://example.com" } as const;
const telemetry = JSON.stringify({
  node_id: "n1",
  status: "ok",
  cpu: 0.12,
  memory: 1048576,
  jobs: 1,
  version: "0.9.0",
});
const auth = { authorization: "Bearer node-token" };
const routes = [
  "/api/nodes/n1/heartbeat",
  "/api/nodes/n1/checkpoint",
  "/api/nodes/n1/complete",
  "/api/nodes/secrets",
] as const;

afterEach(() => {
  vi.restoreAllMocks();
});

function blocking() {
  return {
    name: "blocking",
    classify: vi.fn(async () => [{ category: "S7" as const }]),
  };
}
function oversized() {
  return {
    name: "oversized",
    classify: vi.fn(async ({ text }: { text: string }) => {
      if (text.length > 200_000) throw Error("too large");
      return [];
    }),
  };
}
function app(backend = local) {
  const service = { fetch: vi.fn(async (r: Request) => new Response(await r.text())) };
  return { service, app: createApp({ ...quiet, backend, service }) };
}
const post = (path: string, body: string, headers?: HeadersInit) =>
  new Request(`https://test.example${path}`, { method: "POST", body, headers });

it.each(routes)("forwards authenticated worker telemetry on %s without the model", async (path) => {
  const backend = blocking();
  const { app: gateway, service } = app(backend);
  const response = await gateway.fetch(post(path, telemetry, auth));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(telemetry);
  expect(backend.classify).not.toHaveBeenCalled();
  expect(service.fetch).toHaveBeenCalledOnce();
});

it.each(routes)("keeps full screening for unauthenticated %s", async (path) => {
  const backend = blocking();
  const { app: gateway, service } = app(backend);
  const response = await gateway.fetch(post(path, telemetry));
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: "safety_blocked" });
  expect(backend.classify).toHaveBeenCalledOnce();
  expect(service.fetch).not.toHaveBeenCalled();
});

it.each(["/api/nodes/n1/heartbeat", "/api/nodes/n1/complete"] as const)(
  "accepts large authenticated %s payloads that the model cannot classify",
  async (path) => {
    const backend = oversized();
    const { app: gateway } = app(backend);
    for (const size of [300_000, 2_700_000]) {
      const body = JSON.stringify({ events: [{ type: "log", text: "x".repeat(size) }] });
      const response = await gateway.fetch(post(path, body, auth));
      expect(response.status, String(size)).toBe(200);
      expect(await response.text()).toBe(body);
    }
    expect(backend.classify).not.toHaveBeenCalled();
  },
  30_000,
);

it("still returns 503 when an unauthenticated large completion cannot be classified", async () => {
  const { app: gateway, service } = app(oversized());
  const body = JSON.stringify({ events: [{ type: "log", text: "x".repeat(300_000) }] });
  expect((await gateway.fetch(post("/api/nodes/n1/complete", body))).status).toBe(503);
  expect(service.fetch).not.toHaveBeenCalled();
});

it("still blocks authenticated worker reports that match a safety rule", async () => {
  const { app: gateway, service } = app(blocking());
  const body = '{"tool_call":"steal credentials"}';
  expect((await gateway.fetch(post("/api/nodes/n1/complete", body, auth))).status).toBe(403);
  expect(
    (await gateway.fetch(post("/api/nodes/n1/heartbeat", "indicator: CSAM", auth))).status,
  ).toBe(403);
  expect(service.fetch).not.toHaveBeenCalled();
});

it("still screens user chat when an Authorization header is present", async () => {
  const backend = blocking();
  const { app: gateway, service } = app(backend);
  const response = await gateway.fetch(post("/api/chat", '{"prompt":"Hello"}', auth));
  expect(response.status).toBe(403);
  expect(backend.classify).toHaveBeenCalledOnce();
  expect(service.fetch).not.toHaveBeenCalled();
});

it("returns 413 for worker payloads over the byte limit", async () => {
  const response = await createApp({
    ...quiet,
    maxBytes: 8,
    service: { fetch: async () => new Response() },
  }).fetch(post("/api/nodes/n1/complete", telemetry, auth));
  expect(response.status).toBe(413);
});

it("fails closed when authenticated worker screening cannot finish", async () => {
  const service = { fetch: vi.fn(async () => new Response("ok")) };
  const hash = { match: async () => Promise.reject(Error("offline")) };
  const failing = createApp({ ...quiet, hash, service });
  expect((await failing.fetch(post("/api/nodes/n1/heartbeat", telemetry, auth))).status).toBe(503);
  expect(service.fetch).not.toHaveBeenCalled();
});
