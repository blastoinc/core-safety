import table from "../../../policies/mappings/llama-guard-3.json" with { type: "json" };
import type { AI } from "../types.js";
import { guard } from "./common.js";
export const llama = (ai: AI) =>
  guard("llama", "workers-ai-llama-guard-3-8b", table, (body) =>
    ai.run("@cf/meta/llama-guard-3-8b", JSON.parse(body)),
  );
