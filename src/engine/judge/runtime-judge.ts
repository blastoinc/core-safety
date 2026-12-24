import policy from "../../../policies/default-policy.json" with { type: "json" };
import { runBlasto } from "../../blasto-runtime.js";
import { items, json, limits, yes } from "../../host.js";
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
  if (!yes(runBlasto("vote", "", "", json(v)))) throw Error("Invalid vote");
  return v as Vote;
}
export function runtimeJudge(provider: string, e: Endpoint, ai?: AI): Judge {
  if (!yes(runBlasto("judge-provider", provider))) throw Error("Unsupported judge");
  return async ({ text, direction, context }, hits) => {
    const data = { text, direction, context, hits, policy: policy.categories };
    if (provider === "custom") return post(e, JSON.stringify(data), limits.judge);
    const messages = [
      { role: "user", content: `${runBlasto("judge-prompt", "")}${JSON.stringify(data)}` },
    ];
    const reply =
      provider === "workers-ai"
        ? await ai?.run(e.model ?? "", { messages })
        : await post(
            e,
            JSON.stringify({ messages, model: e.model, max_tokens: 400 }),
            limits.judge,
          );
    return JSON.parse(content(reply));
  };
}
export async function vote(
  judges: Judge[],
  i: Input,
  hits: Hit[],
  ms = limits.judge,
): Promise<Hit[]> {
  if (hits.some((h) => h.category === "S1")) return [];
  const ballots = await Promise.all(
    judges.map(async (j) => {
      try {
        const { decision, category } = validate(await deadline(j(i, hits), ms));
        return { valid: true, decision, category };
      } catch {
        return { valid: false, decision: "", category: "" };
      }
    }),
  );
  const original = hits.map((h) => ({ category: h.category, review: Boolean(h.review) }));
  return items(runBlasto("tally", JSON.stringify(ballots), JSON.stringify(original)));
}
