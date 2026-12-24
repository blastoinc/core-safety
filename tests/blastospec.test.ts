import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const load = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const spec = load("spec/core-safety.blastospec");

it.each([".blastospec", "spec/core-safety.blasto.json"])(
  "keeps %s identical to the spec",
  (file) => {
    expect(load(file)).toStrictEqual(spec);
  },
);

it("keeps the safety invariants in the spec", () => {
  expect(spec.defaultMode).toBe("enforce");
  expect(spec.blastoCore).toMatchObject({ frontDoor: "always_on", mode: "enforce" });
  expect(spec.invariants.S1).toBe("always_block");
});
