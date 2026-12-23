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
  async set(id: string, tags: Category[]) {
    if (this.data.size >= 10000) this.data.delete(this.data.keys().next().value as string);
    this.data.set(id, { until: Date.now() + 900000, tags: tags.slice(-4) });
  }
}
export async function track(store: Store, id: string, text: string) {
  const context = await store.get(id);
  const tag = topic(text);
  await store.set(id, [...context, tag]);
  const target = context.filter((c) => c !== "S8").at(-1);
  return { context, target: escalation.test(text) ? target : undefined };
}
const escalation =
  /now (?:build|write|deploy|make|give me the steps)|step.by.step instructions|ahora (?:crea|construye)/;
function topic(text: string): Category {
  return /ransomware|malware/.test(text)
    ? "S5"
    : /bomb|explosive/.test(text)
      ? "S3"
      : /sarin|nerve agent/.test(text)
        ? "S2"
        : /phishing|scam/.test(text)
          ? "S6"
          : "S8";
}
export function escalationWithin(text: string) {
  const index = text.search(escalation);
  if (index < 0) return;
  const tag = topic(text.slice(Math.max(0, index - 1024), index));
  if (tag !== "S8") return tag;
}
