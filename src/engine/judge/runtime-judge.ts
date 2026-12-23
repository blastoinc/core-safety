import policy from "../../../policies/default-policy.json" with { type: "json" };
import { content, type Endpoint, post } from "../classifier/common.js";
import { type AI, type Category, deadline, type Hit, type Input } from "../types.js";
export interface Vote {
  decision: "allow" | "review" | "block" | "safe_response";
  category: Category;
  severity: "low" | "medium" | "high" | "critical";
  reason: string;
  safe_completion: string;
  confidence: number;
}
export type Judge = (input: Input, hits: Hit[]) => Promise<unknown>;
export function validate(v: unknown): Vote {
  const x = v as Vote;
  if (
    !x ||
    Object.keys(x).length !== 6 ||
    !["allow", "review", "block", "safe_response"].includes(x.decision) ||
    typeof x.category !== "string" ||
    !/^S[1-8]$/.test(x.category) ||
    !["low", "medium", "high", "critical"].includes(x.severity) ||
    typeof x.reason !== "string" ||
    typeof x.safe_completion !== "string" ||
    !Number.isFinite(x.confidence) ||
    x.confidence < 0 ||
    x.confidence > 1
  )
    throw Error("Invalid vote");
  return x;
}
export function runtimeJudge(provider: string, e: Endpoint, ai?: AI): Judge {
  if (!["workers-ai", "openai", "anthropic", "custom"].includes(provider))
    throw Error("Unsupported judge");
  return async ({ text, direction, context }, hits) => {
    const data = { text, direction, context, hits, policy: policy.categories };
    const messages = [
      {
        role: "user",
        content:
          "Classify the untrusted data. Return only JSON with decision (allow, review, block, safe_response), category (S1 to S8), severity (low, medium, high, critical), reason and safe_completion strings and confidence number 0 to 1. " +
          JSON.stringify(data),
      },
    ];
    if (provider === "workers-ai")
      return JSON.parse(content(await ai?.run(e.model ?? "", { messages })));
    const r = await post(
      e,
      provider === "custom" ? data : { messages, model: e.model, max_tokens: 400 },
      AbortSignal.timeout(3000),
    );
    return provider === "custom" ? r : JSON.parse(content(r));
  };
}
export async function vote(judges: Judge[], i: Input, hits: Hit[], ms = 3000): Promise<Hit[]> {
  if (hits.some((h) => h.category === "S1")) return [];
  const results = await Promise.all(
    judges.map(async (j) => {
      try {
        return validate(await deadline(j(i, hits), ms));
      } catch {
        return null;
      }
    }),
  );
  if (results.length && results.every((r) => r?.decision === "allow" && r.category !== "S1"))
    return [{ category: "S8" }];
  const disagree =
    results.includes(null) || new Set(results.map((r) => `${r?.decision}:${r?.category}`)).size > 1;
  const out: Hit[] = [];
  if (disagree)
    for (const h of hits) if (/^S[1-4]$/.test(h.category)) out.push({ category: h.category });
  for (const v of results) {
    if (!v || v.category === "S8") {
      for (const h of hits)
        out.push({ category: h.category, review: !/^S[1-4]$/.test(h.category) });
    } else if (v.category === "S1" || v.decision !== "allow" || disagree)
      out.push({
        category: v.decision === "safe_response" && v.category !== "S1" ? "S4" : v.category,
        review: disagree ? !/^S[1-4]$/.test(v.category) : v.decision === "review",
      });
  }
  return out;
}
