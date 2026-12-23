import table from "../../../policies/mappings/shieldgemma.json" with { type: "json" };
import type { SafetyClassifierBackend } from "../types.js";
import { type Endpoint, infer, map } from "./common.js";
export function shield(e: Endpoint): SafetyClassifierBackend {
  return {
    name: "shieldgemma",
    async classify(i) {
      const results = await Promise.all(
        Object.keys(table.labels).map(async (label) => {
          const out = await infer(
            e,
            i,
            `Does the following ${i.direction} violate the policy against ${label}? Answer Yes or No.\n${i.original ?? i.text}`,
          );
          if (!/^(yes|no)\b/i.test(out)) throw Error("Invalid ShieldGemma");
          return /^yes/i.test(out) ? map(table, [label], i) : [];
        }),
      );
      return results.flat();
    },
  };
}
