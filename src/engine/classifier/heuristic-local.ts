import { runBlasto } from "../../blasto-runtime.js";
import { phraseChunks } from "../prefilter/normalizer.js";
import type { SafetyClassifierBackend } from "../types.js";
export const local: SafetyClassifierBackend = {
  name: "heuristic-local",
  async classify({ text }) {
    let review = false;
    for (const chunk of phraseChunks(text)) {
      const category = runBlasto("classify", chunk);
      if (category === "S5") return [{ category }];
      if (category === "S7") review = true;
      else if (category !== "S8") throw Error("Unknown classification");
    }
    return review ? [{ category: "S7", review: true }] : [];
  },
};
