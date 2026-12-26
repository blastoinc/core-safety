import { runBlasto } from "../../blasto-runtime.js";
import { flag, items, list, parse, windows } from "../../host.js";
import type { Category } from "../types.js";

type Scan = { tags: string[]; next: number; spent: number };
export interface PackRule {
  category: Category;
  pattern: string;
}
// Feed each distinct text to one Blasto scan. Blasto limits the total work.
function scan(op: "rules" | "pack", texts: string[], option: string, frontier = false) {
  const tags = new Set<string>();
  let spent = 0;
  for (const text of new Set(texts))
    for (const { chunk, edge } of windows(text)) {
      let next = 0;
      do {
        const done = JSON.stringify([...tags]);
        const answer = runBlasto(
          op,
          list([edge, next, spent, done, option, flag(frontier)]),
          "",
          chunk,
        );
        const result = parse<Scan>(answer, { tags: "list", next: "count", spent: "count" });
        for (const tag of result.tags) tags.add(tag);
        ({ next, spent } = result);
      } while (next);
    }
  return tags;
}
export function rules(
  texts: string[],
  untrusted = false,
  pack: readonly PackRule[] = [],
  frontier = false,
) {
  const tags = scan("rules", texts, flag(untrusted), frontier);
  const patterns = JSON.stringify(pack.map((rule) => rule.pattern.toLowerCase()));
  // Pack anchors and spaces can match where two texts join, so check them as one.
  const lower = [texts.join("\n").toLowerCase()];
  const found = pack.length ? scan("pack", lower, patterns) : new Set<string>();
  const extra = pack.filter((_, i) => found.has(String(i))).map((rule) => rule.category);
  return items<Category>(
    runBlasto(
      "categories",
      list([JSON.stringify([...tags]), JSON.stringify(extra), flag(untrusted)]),
    ),
  );
}
