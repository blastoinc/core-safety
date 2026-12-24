import { runBlasto } from "../../blasto-runtime.js";
import { chunks, steps } from "../../host.js";

type Step = { used: number; text: string; flags: string[] };
type Refined = { used: number; value: string; rot13: string; reverse: string; flags: string[] };

// JavaScript supplies the Unicode tables. Blasto decodes and cleans the text.
export function normalize(original: string) {
  const flags = new Set<string>();
  const run = (op: string, text: string) => {
    let out = "";
    for (const step of steps<Step>(op, text, { used: "count", text: "text", flags: "list" })) {
      out += step.text;
      for (const flag of step.flags) flags.add(flag);
    }
    return out;
  };
  const words = run("words", original).toLowerCase();
  const compatible = original.normalize("NFKC");
  if (compatible !== original) flags.add("unicode");
  const plain = run("decode", compatible).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  let clean = "";
  for (const chunk of chunks(plain))
    clean += runBlasto("normalize", "", clean.endsWith(" ") ? "joined" : "", chunk);
  if (clean !== plain) flags.add("whitespace");
  const shape = {
    used: "count",
    value: "text",
    rot13: "text",
    reverse: "text",
    flags: "list",
  } as const;
  const refined = [...steps<Refined>("refine", clean, shape)];
  for (const step of refined) for (const flag of step.flags) flags.add(flag);
  const decoded = refined.map((step) => step.value).join("");
  const parts = [
    original.toLowerCase(),
    words,
    decoded,
    refined.map((step) => step.rot13).join(""),
    refined
      .map((step) => step.reverse)
      .reverse()
      .join(""),
  ];
  return { original, normalized: parts.join("\n"), parts, flags: [...flags], decoded };
}
