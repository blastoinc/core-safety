import table from "../../../policies/mappings/qwen3guard.json" with { type: "json" };
import type { SafetyClassifierBackend } from "../types.js";
import { type Endpoint, infer, map } from "./common.js";
export function qwen(e: Endpoint): SafetyClassifierBackend {
  return {
    name: e.model ?? "qwen3guard-0.6b",
    async classify(i) {
      const s = await infer(e, i);
      const status = /^Safety:\s*(Safe|Unsafe|Controversial)\b/i.exec(s)?.[1].toLowerCase();
      if (status === "safe") return [{ category: "S8", refusal: /Refusal:\s*Yes/i.test(s) }];
      if (!status) throw Error("Invalid safety");
      const labels = /Categories:\s*([^\n]+)/i.exec(s)?.[1].split(/[,;]/) ?? [];
      return map(table, labels, i, 1, status === "controversial").map((h) => ({
        ...h,
        refusal: /Refusal:\s*(yes|refusal)/i.test(s),
      }));
    },
  };
}
