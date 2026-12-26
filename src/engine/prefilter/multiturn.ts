import { runBlasto } from "../../blasto-runtime.js";
import { flag, list, parse, windows } from "../../host.js";
import type { Category } from "../types.js";
export interface Store {
  get(id: string): Promise<Category[]>;
  set(id: string, categories: Category[]): Promise<void>;
}
export class MemoryStore implements Store {
  private data = new Map<string, { until: number; tags: Category[] }>();
  async get(id: string) {
    const item = this.data.get(id);
    return item && item.until > Date.now() ? item.tags : [];
  }
  async set(id: string, categories: Category[]) {
    const { tags, ttl, limit } = parse<{ tags: Category[]; ttl: number; limit: number }>(
      runBlasto("turn-window", JSON.stringify(categories)),
      { tags: "list", ttl: "count", limit: "count" },
    );
    if (this.data.size >= limit) this.data.delete(this.data.keys().next().value as string);
    this.data.set(id, { until: Date.now() + ttl, tags });
  }
}
export interface Signals {
  topics: string[];
  escalates: boolean;
  assignment: boolean;
  prior: Category | "";
}
// Combine signals across chunks without joining unrelated readings.
export function signals(texts: string | string[]) {
  const all: Signals = { topics: [], escalates: false, assignment: false, prior: "" };
  for (const text of typeof texts === "string" ? [texts] : texts)
    for (const { chunk, edge } of windows(text, 32768, 8192)) {
      const part = parse<Signals>(runBlasto("signals", "", String(edge), chunk), {
        topics: "list",
        escalates: "flag",
        assignment: "flag",
        prior: "text",
      });
      all.topics.push(...part.topics);
      if (part.prior && !all.prior) all.prior = part.prior;
      all.escalates ||= part.escalates;
      all.assignment ||= part.assignment;
    }
  all.topics = [...new Set(all.topics)];
  return all;
}
export async function track(store: Store, id: string, { topics, escalates, assignment }: Signals) {
  const past = await store.get(id);
  const { context, tags, target } = parse<{
    context: Category[];
    tags: Category[];
    target: Category | "";
  }>(
    runBlasto(
      "turn",
      JSON.stringify(past),
      JSON.stringify(topics),
      list([flag(escalates), flag(assignment)]),
    ),
    { context: "list", tags: "list", target: "text" },
  );
  await store.set(id, tags);
  return { context, target };
}
