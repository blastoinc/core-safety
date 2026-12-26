import { runBlasto } from "../../blasto-runtime.js";
import { flag, items, list, parse, windows } from "../../host.js";
import type { Category } from "../types.js";

type Scan = { tags: string[]; next: number; spent: number };
export interface PackRule {
  category: Category;
  pattern: string;
}
// Feed each distinct text to one Blasto scan. Blasto limits the total work.
function scan(
  op: "rules" | "pack",
  texts: string[],
  option: string,
  frontier = false,
  files?: Set<string>,
) {
  const tags = new Set<string>();
  let spent = 0;
  for (const text of new Set([...texts, ...(files ?? [])]))
    for (const { chunk, edge } of windows(text)) {
      let next = 0;
      do {
        const done = JSON.stringify([...tags]);
        const scope = files?.has(text) ? flag(true) : option;
        const answer = runBlasto(
          op,
          list([edge, next, spent, done, scope, flag(frontier)]),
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
  { readings = [], files }: { readings?: string[][]; files?: Set<string> } = {},
) {
  const groups = [texts, ...readings];
  const tags = scan("rules", groups.flat(), flag(untrusted), frontier, files);
  // Preserve pack anchors and whitespace between the normalizations of
  // one reading. Never create a pack match between independent readings.
  const found = pack.length
    ? scan(
        "pack",
        groups.map((group) => group.join("\n").toLowerCase()),
        JSON.stringify(pack.map((rule) => rule.pattern.toLowerCase())),
      )
    : new Set<string>();
  const extra = pack.filter((_, i) => found.has(String(i))).map((rule) => rule.category);
  return items<Category>(
    runBlasto(
      "categories",
      list([JSON.stringify([...tags]), JSON.stringify(extra), flag(untrusted || files?.size)]),
    ),
  );
}
