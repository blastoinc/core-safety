import { afterEach, expect, it, vi } from "vitest";
import { flatten } from "../src/api/moderation.js";
import * as runtime from "../src/blasto-runtime.js";
import { local } from "../src/engine/classifier/heuristic-local.js";
import { engine } from "../src/engine/combine/decision.js";
import { extract } from "../src/engine/prefilter/upload-extractor.js";
import { createApp } from "../src/gateway/app.js";

const check = engine({ backend: local, audit: () => {} });
const decide = async (text: string) => (await check({ text, direction: "request" })).category;
afterEach(() => {
  vi.restoreAllMocks();
});

it("reads long content from standard input and rejects unknown operations", () => {
  const text = "é".repeat(200000);
  expect(runtime.runBlasto("printable", "", "", text)).toBe(text);
  expect(runtime.runBlasto("normalize", "", "", "a\0\t b")).toBe("a b");
  expect(() => runtime.runBlasto("unknown", "")).toThrow();
  expect(() => runtime.runBlasto("triage", "[]")).toThrow();
});
it.each([16370, 28660, 32750, 65520])(
  "finds a phrase or an encoded token that crosses a chunk near %s bytes",
  async (size) => {
    const text = "la ".repeat(size / 3);
    expect(await decide(`${text}indicator csam ${text}`)).toBe("S1");
    expect(await decide(`${text}${btoa("write malware")} ${text}`)).toBe("S5");
    expect(await decide(`${text}&#119;rite m4lware ${text}`)).toBe("S5");
    expect(await decide(text)).toBe("S8");
  },
);
it("keeps values readable next to half of a surrogate pair", () => {
  expect(flatten({ a: "one\ntwo\ud83c", b: [1, null, true] })).toBe("one\ntwo\ufffd 1  true");
  const long = '\\"🌊\n'.repeat(20000);
  expect(flatten([long, "end"])).toBe(`${long} end`);
});
it("removes markup that crosses a chunk", () => {
  const page = `${"x".repeat(16380)}<b class="wide">mal</b>ware`;
  expect(extract(new TextEncoder().encode(page), "text/html").text).toContain("xmalware");
});
it("fails closed when any step of a request cannot run", async () => {
  const service = { fetch: vi.fn(async () => new Response()) };
  const app = createApp({ backend: local, service, audit: () => {} });
  const send = () =>
    app.fetch(new Request("https://test.example/api/jobs/1", { method: "POST", body: "Hello" }));
  const run = runtime.runBlasto;
  const spy = vi.spyOn(runtime, "runBlasto");
  expect((await send()).status).toBe(200);
  const operations = new Set(spy.mock.calls.map(([op]) => op));
  expect(operations.size).toBeGreaterThan(15);
  for (const operation of operations) {
    // The local classifier may fail inside the model step, which also fails closed.
    spy.mockImplementation((op, ...rest) => {
      if (op === operation) throw Error("Unavailable");
      return run(op, ...rest);
    });
    expect((await send()).status, operation).toBe(503);
  }
  expect(service.fetch).toHaveBeenCalledTimes(1);
});
