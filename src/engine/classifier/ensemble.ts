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
          const hits = await deadline(m.classify(i), 10000);
          if (hits.some((h) => h.category === "S1")) resolveMatch([{ category: "S1" }]);
          return hits;
        }),
      );
      const outcome = await Promise.race([
        match.then((hits) => ({ hits })),
        all.then((votes) => ({ votes })),
      ]);
      if ("hits" in outcome) return outcome.hits;
      const votes = outcome.votes;
      const groups = votes.map((v) => (v.status === "fulfilled" ? v.value : []));
      const hits = groups.flat();
      if (votes.some((v) => v.status === "rejected") && !hits.some((h) => h.category === "S1"))
        throw Error("Incomplete votes");
      return hits.map((h) => ({
        ...h,
        review:
          /S[567]/.test(h.category) &&
          groups.some((g) => !g.some((v) => v.category === h.category && !v.review)),
      }));
    },
  };
}
