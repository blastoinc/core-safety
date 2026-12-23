import table from "../../../policies/mappings/llm-guard.json" with { type: "json" };
import type { SafetyClassifierBackend } from "../types.js";
import { type Endpoint, map, post } from "./common.js";
export function scanners(e: Endpoint): SafetyClassifierBackend {
  return {
    name: "llm-guard",
    async classify(i) {
      const { scores } = await post(e, { text: i.original ?? i.text, direction: i.direction });
      if (!scores || !Object.keys(scores).length) throw Error("Missing scores");
      return Object.entries(scores).flatMap(([label, n]) => {
        if (typeof n !== "number" || n < 0 || n > 1) throw Error("Invalid score");
        return n ? map(table, [label], i, n) : [];
      });
    },
  };
}
