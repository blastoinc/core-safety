import { runBlasto } from "../../blasto-runtime.js";
import { flag, parse, windows } from "../../host.js";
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
  prior: Category | "";
}
// Combine the signals from every chunk. The first request to act sets the prior topic.
export function signals(text: string) {
  const all: Signals = { topics: [], escalates: false, prior: "" };
  for (const { chunk } of windows(text, 32768, 8192)) {
    const part = parse<Signals>(runBlasto("signals", "", "", chunk), {
      topics: "list",
      escalates: "flag",
      prior: "text",
    });
    all.topics.push(...part.topics);
    if (part.escalates && !all.escalates) all.prior = part.prior;
    all.escalates ||= part.escalates;
  }
  all.topics = [...new Set(all.topics)];
  return all;
}
export async function track(store: Store, id: string, { topics, escalates }: Signals) {
  const context = await store.get(id);
  const { tags, target } = parse<{ tags: Category[]; target: Category | "" }>(
    runBlasto("turn", JSON.stringify(context), JSON.stringify(topics), flag(escalates)),
    { tags: "list", target: "text" },
  );
  await store.set(id, tags);
  return { context, target };
}
