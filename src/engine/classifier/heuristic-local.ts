import { runBlasto } from "../../blasto-runtime.js";
import { items, windows } from "../../host.js";
import type { SafetyClassifierBackend } from "../types.js";
export const local: SafetyClassifierBackend = {
  name: "heuristic-local",
  async classify({ text }) {
    const found = new Set<string>();
    for (const { chunk, edge } of windows(text, 65536, 512))
      found.add(runBlasto("classify", "", String(edge), chunk));
    return items(runBlasto("heuristic", JSON.stringify([...found])));
  },
};
