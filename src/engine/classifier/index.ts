import llmGuard from "../../../policies/mappings/llm-guard.json" with { type: "json" };
import qwen from "../../../policies/mappings/qwen3guard.json" with { type: "json" };
import shieldgemma from "../../../policies/mappings/shieldgemma.json" with { type: "json" };
import wildguard from "../../../policies/mappings/wildguard.json" with { type: "json" };
import { runBlasto } from "../../blasto-runtime.js";
import { flag } from "../../host.js";
import type { AI, SafetyClassifierBackend } from "../types.js";
import { guard, post } from "./common.js";
import { local } from "./heuristic-local.js";
import { llama } from "./workers-ai-llama-guard.js";

const tables: Record<string, object> = { qwen, wildguard, shieldgemma, "llm-guard": llmGuard };
export function backend(
  name: string,
  url = "http://localhost:11434/v1/chat/completions",
  ai?: AI,
  model = name,
): SafetyClassifierBackend {
  const e = { url, model };
  const kind = runBlasto("backend", name, flag(ai));
  if (kind === "local") return local;
  if (kind === "llama" && ai) return llama(ai);
  if (!Object.hasOwn(tables, kind)) throw Error("Unsupported backend or missing binding");
  const label = kind === "qwen" ? model : name;
  return guard(kind, label, tables[kind], (body) => post(e, body), e);
}
