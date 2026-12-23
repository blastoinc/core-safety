import table from "../../../policies/mappings/llama-guard-3.json" with { type: "json" };
import type { AI, Input, SafetyClassifierBackend } from "../types.js";
import { content, map, messages } from "./common.js";
export function llama(ai: AI): SafetyClassifierBackend {
  return {
    name: "workers-ai-llama-guard-3-8b",
    async classify(i: Input) {
      const result = (await ai.run("@cf/meta/llama-guard-3-8b", {
        messages: messages(i),
        stream: false,
      })) as { response?: { safe: boolean; categories: string[] } };
      const obj = result.response ?? (result as { safe?: boolean; categories: string[] });
      if (obj && typeof obj === "object" && typeof obj.safe === "boolean")
        return obj.safe ? [] : map(table, obj.categories, i);
      const s = content(result);
      if (/^safe$/i.test(s)) return [];
      if (!/^unsafe\s/i.test(s)) throw Error("Invalid guard result");
      return map(table, s.match(/\bS\d+\b/g) ?? [], i);
    },
  };
}
