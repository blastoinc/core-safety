import { runBlasto } from "../../blasto-runtime.js";
import { items, limits } from "../../host.js";
import { deadline, type Hit, type SafetyClassifierBackend } from "../types.js";
export function ensemble(...models: SafetyClassifierBackend[]): SafetyClassifierBackend {
  if (models.length < 2) throw Error("Expected multiple classifiers");
  return {
    name: models.map((m) => m.name).join("+"),
    async classify(i) {
      // A slow peer must never suppress a known S1 result, even in fail-open mode.
      let resolveMatch: (v: Hit[]) => void = () => {};
      const match = new Promise<Hit[]>((resolve) => {
        resolveMatch = resolve;
      });
      const all = Promise.allSettled(
        models.map(async (m) => {
          const hits = await deadline(m.classify(i), limits.classifier);
          if (hits.some((h) => h.category === "S1")) resolveMatch([{ category: "S1" }]);
          return hits;
        }),
      ).then((votes) => {
        const groups = votes.map((v) => (v.status === "fulfilled" ? v.value : []));
        const input = votes.map((v, n) => ({
          failed: v.status === "rejected",
          hits: groups[n].map((h) => ({ category: h.category, review: Boolean(h.review) })),
        }));
        const reviews = runBlasto("ensemble", "", "", JSON.stringify(input));
        if (!reviews) throw Error("Incomplete votes");
        const review = items<boolean>(reviews);
        return groups.flat().map((h, n) => {
          if (typeof review[n] !== "boolean") throw Error("Incomplete votes");
          return { ...h, review: review[n] };
        });
      });
      return Promise.race([match, all]);
    },
  };
}
