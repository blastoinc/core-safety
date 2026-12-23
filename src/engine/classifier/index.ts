import type { AI, SafetyClassifierBackend } from "../types.js";
import { local } from "./heuristic-local.js";
import { scanners } from "./llm-guard.js";
import { qwen } from "./qwen3guard.js";
import { shield } from "./shieldgemma.js";
import { wildguard } from "./wildguard.js";
import { llama } from "./workers-ai-llama-guard.js";
export function backend(
  name: string,
  url = "http://localhost:11434/v1/chat/completions",
  ai?: AI,
  model = name,
): SafetyClassifierBackend {
  const e = { url, model };
  if (name === "heuristic-local") return local;
  if (name === "workers-ai-llama-guard-3-8b" && ai) return llama(ai);
  if (/^qwen3guard-(0\.6|4|8)b$/.test(name)) return qwen(e);
  if (name === "wildguard") return wildguard(e);
  if (name === "shieldgemma") return shield(e);
  if (name === "llm-guard") return scanners(e);
  throw Error("Unsupported backend or missing binding");
}
