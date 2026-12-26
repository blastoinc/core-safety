import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { policyDefaults } from "../src/host.js";
import { configure } from "../src/worker.js";

const read = (file: string) => readFileSync(file, "utf8");

it("keeps the default policy on enforce and fail closed", () => {
  expect(JSON.parse(read("policies/default-policy.json"))).toMatchObject({
    mode: "enforce",
    failMode: "closed",
  });
  expect(policyDefaults).toEqual({ mode: "enforce", failMode: "closed" });
});

it("reads engine and policy fallbacks from the Blasto program", () => {
  expect(read("src/engine/combine/decision.ts")).toContain("policyDefaults.mode");
  expect(read("src/engine/combine/decision.ts")).toContain("policyDefaults.failMode");
  expect(read("src/gateway/app.ts")).toContain("policyDefaults.mode");
  expect(read("src/gateway/app.ts")).toContain("policyDefaults.failMode");
});

it("keeps deployment defaults on enforce and fail closed", () => {
  const wrangler = read("wrangler.toml");
  expect(wrangler).toContain('CORE_SAFETY_MODE = "enforce"');
  expect(wrangler).toContain('CORE_SAFETY_FAIL_MODE = "closed"');
  const compose = read("docker-compose.yml");
  expect(compose).toContain("CORE_SAFETY_MODE: $" + "{CORE_SAFETY_MODE:-enforce}");
  expect(compose).toContain("CORE_SAFETY_FAIL_MODE: $" + "{CORE_SAFETY_FAIL_MODE:-closed}");
});

it("starts with enforce and fail closed when no override is set", async () => {
  const app = await configure({ CORE_SAFETY_LAYER2_BACKEND: "heuristic-local" });
  expect(
    await (await app.fetch(new Request("https://test.example/v1/policy"))).json(),
  ).toMatchObject({
    mode: "enforce",
    failMode: "closed",
  });
});

it("does not add a mode switch to the SDKs, CLI or middleware", () => {
  for (const file of [
    "sdk/typescript/index.ts",
    "sdk/python/core_safety/__init__.py",
    "src/cli.ts",
  ]) {
    const text = read(file);
    expect(text).not.toMatch(/\bCORE_SAFETY_MODE\b/);
    expect(text).not.toMatch(/\bCORE_SAFETY_FAIL_MODE\b/);
    expect(text).not.toMatch(/\bfailMode\b/);
    expect(text).not.toMatch(/\bfail_mode\b/);
  }
});
