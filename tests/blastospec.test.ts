import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const load = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const spec = load(".blastospec");

it("keeps spec/core-safety.blasto.json identical to the root .blastospec", () => {
  expect(load("spec/core-safety.blasto.json")).toStrictEqual(spec);
});

it("keeps the version 2 moderation contract in the spec", () => {
  expect(spec.version).toBe(2);
  expect(spec.operation).toBe("safety.moderations.v1");
  expect(spec.revision).toBe(6);
  expect(spec.purpose).toContain("Check each batch item regardless of model.");
  expect(spec.purpose).toContain("Policy stays enforce and fail closed.");
  expect(spec.purpose).toContain("S1 detections always block.");
  expect(spec.examples.length).toBeGreaterThan(0);
});

it("lists every HTTP route in the route spec", () => {
  const routes = readFileSync("spec/core-safety-routes.blastospec", "utf8");
  for (const route of ["/v1/moderate", "/v1/moderations", "/v1/evaluate", "/v1/bundles/status"]) {
    expect(routes).toContain(route);
  }
});
