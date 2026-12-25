import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import spec from "../spec/core-safety.blasto.json" with { type: "json" };
import * as runtime from "../src/blasto-runtime.js";
import { normalize } from "../src/engine/prefilter/normalizer.js";
import worker, { configure } from "../src/worker.js";

const { runBlasto } = runtime;
const request = (path: string, data?: unknown) =>
  new Request(
    `https://test.example${path}`,
    data === undefined
      ? {}
      : {
          method: "POST",
          body: JSON.stringify(data),
        },
  );

afterEach(() => {
  vi.restoreAllMocks();
});

it("loads a WASI Preview 1 command with isolated UTF-8 arguments and output", () => {
  const program = new WebAssembly.Module(readFileSync("generated/blasto/program.wasm"));
  expect(
    WebAssembly.Module.imports(program).every((i) => i.module === "wasi_snapshot_preview1"),
  ).toBe(true);
  expect(WebAssembly.Module.exports(program)).toContainEqual({ name: "_start", kind: "function" });
  expect(runBlasto("normalize", " café\t\n\x01🌐  ")).toBe(" café 🌐 ");
  expect(runBlasto("normalize", "")).toBe("");
  expect(runBlasto("route", "/api/trustworthy", "GET")).toBe("core");
  expect(() => runBlasto("route", "/auth\0x", "POST")).toThrow();
  expect(() => runBlasto("combine", "{}")).toThrow();
});

it("preserves split Unicode characters and collapses whitespace across chunks", () => {
  const prefix = "!".repeat(65535);
  expect(normalize(`${prefix}🌐\0\t \n!`).decoded).toBe(`${prefix}🌐 !`);
  expect(normalize(`${prefix}  !`).decoded).toBe(`${prefix} !`);
});

it("keeps control characters as word separators so S1 matches like main", async () => {
  const hex = (text: string) => Buffer.from(text, "latin1").toString("hex");
  expect(runBlasto("normalize", "csam\x01x")).toBe("csam x");
  expect(runBlasto("normalize", "csam\x7fx")).toBe("csam x");
  expect(normalize(hex("csam\x01x")).decoded).toBe("csam x");
  expect(normalize(hex("csam\x00x")).decoded).toBe("csam x");
  const { engine } = await import("../src/engine/combine/decision.js");
  const { local } = await import("../src/engine/classifier/heuristic-local.js");
  const check = engine({ backend: local, audit: () => {} });
  for (const text of [hex("csam\x01x"), hex("csam\x00x"), "csam x", "csam"]) {
    const result = await check({ direction: "request", text });
    expect(result.category, JSON.stringify(text)).toBe("S1");
    expect(result.decision, JSON.stringify(text)).toBe("block");
  }
});

it("resolves severity, failures, and locked votes in the compiled module", () => {
  const descriptions = JSON.stringify(["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
  const decide = (options: {
    mode?: string;
    failMode?: string;
    failed?: boolean;
    borderline?: string;
    firm?: string[];
    reviews?: string[];
    cleared?: boolean;
  }) =>
    JSON.parse(
      runBlasto(
        "combine",
        JSON.stringify({
          mode: options.mode ?? "enforce",
          failMode: options.failMode ?? "closed",
          failed: options.failed ?? false,
          borderline: options.borderline ?? "allow_and_log",
          rules: (options.firm ?? []).map((category) => ({ category, review: false })),
          classifier: (options.reviews ?? []).map((category) => ({ category, review: true })),
          judge: options.cleared ? [{ category: "S8", review: false }] : [],
        }),
        descriptions,
      ),
    );
  expect(() => runBlasto("combine", JSON.stringify({ firm: [], reviews: [] }))).toThrow();
  expect(decide({ failed: true, mode: "shadow" }).decision).toBe("unavailable");
  expect(decide({ failed: true, failMode: "open" }).decision).toBe("allow");
  expect(decide({ firm: ["S5"], borderline: "redact" }).decision).toBe("redact");
  expect(decide({ reviews: ["S6"], borderline: "review" }).decision).toBe("review");
  expect(decide({ reviews: ["S7"] })).toMatchObject({
    decision: "allow",
    proposed: "review",
    severity: "medium",
  });
  expect(decide({ firm: ["S4", "S7"] })).toMatchObject({
    decision: "safe_response",
    severity: "critical",
  });
  for (const mode of ["enforce", "audit", "shadow"]) {
    expect(decide({ mode, reviews: ["S1"], cleared: true, failed: true })).toMatchObject({
      category: "S1",
      decision: "block",
      severity: "critical",
    });
  }
});

it.each(spec.examples)(
  "validates the HTTP batch contract for $id",
  async ({ inputs, expected }) => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const app = await configure({ CORE_SAFETY_LAYER2_BACKEND: "heuristic-local" });
    const input = Array(inputs.count).fill("Hello");
    if (!inputs.strings) input[0] = null;
    const response = await app.fetch(request("/v1/moderations", { input }));
    expect(response.status).toBe(expected);
  },
);

it("runs Worker fetch through Blasto with AI and Core service bindings", async () => {
  vi.spyOn(console, "info").mockImplementation(() => {});
  const command = vi.spyOn(runtime, "runBlasto");
  const run = vi.fn(async () => ({ response: "safe" }));
  const fetch = vi.fn(
    async (req: Request) => new Response(req.headers.get("X-Core-Safety-Decision")),
  );
  const env = { AI: { run }, CORE_SERVICE: { fetch } };
  const send = (path: string, data?: unknown) => worker.fetch(request(path, data), env);
  expect(await (await send("/health")).json()).toEqual({ ok: true });
  expect(await (await send("/v1/bundles/status")).json()).toMatchObject({ offline_ready: false });
  expect((await send("/v1/moderations", { input: [] })).status).toBe(400);
  expect((await send("/api/jobs", { text: "indicator: CSAM" })).status).toBe(403);
  expect(run).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(await (await send("/api/jobs", { text: "Hello" })).text()).toBe("allow");
  expect(run).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(command.mock.calls.map(([op]) => op)).toEqual(
    expect.arrayContaining(["route", "payload", "normalize", "validate", "combine"]),
  );
  run.mockRejectedValueOnce(Error("Unavailable"));
  expect((await send("/api/jobs", { text: "Hello" })).status).toBe(503);
  command.mockImplementationOnce(() => {
    throw Error("WASI unavailable");
  });
  expect((await send("/api/jobs", { text: "Hello" })).status).toBe(503);
  expect(fetch).toHaveBeenCalledTimes(1);
});
