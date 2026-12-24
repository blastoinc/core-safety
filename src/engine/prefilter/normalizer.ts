import { runBlasto } from "../../blasto-runtime.js";

const similar: Record<string, string> = {
  а: "a",
  е: "e",
  і: "i",
  о: "o",
  р: "p",
  с: "c",
  х: "x",
  у: "y",
  ѕ: "s",
  м: "m",
  к: "k",
  т: "t",
  в: "b",
  н: "h",
  α: "a",
  ο: "o",
  ι: "i",
  ε: "e",
  ρ: "p",
};
const leet: Record<string, string> = {
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  7: "t",
  "@": "a",
  $: "s",
};
const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
function binaryBytes(raw: string) {
  const bytes = new Uint8Array(raw.length);
  for (let j = 0; j < raw.length; j++) bytes[j] = raw.charCodeAt(j);
  return bytes;
}
function decode(s: string) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(binaryBytes(atob(s)));
  } catch {
    return "";
  }
}
export function normalize(original: string) {
  const flags: string[] = [];
  const words = original
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
  let value = original.normalize("NFKC");
  if (value !== original) flags.push("unicode");
  function change(name: string, next: string) {
    if (next !== value) {
      flags.push(name);
      value = next;
    }
  }
  // biome-ignore lint/suspicious/noMisleadingCharacterClass: remove individual invisible code points
  change("invisible", value.replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, ""));
  change(
    "url",
    value.replace(/(?:%[\da-f]{2})+/gi, (s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    }),
  );
  change(
    "html",
    value.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (s, k: string) => {
      if (!k.startsWith("#")) return Object.hasOwn(entities, k) ? entities[k] : s;
      const n = Number(k.slice(1).replace(/^x/i, "0x"));
      return Number.isInteger(n) && n <= 1114111 ? String.fromCodePoint(n) : s;
    }),
  );
  change(
    "hex",
    value.replace(/\b(?:[a-f\d]{2}){4,}\b/gi, (s) =>
      s.replace(/../g, (v) => String.fromCharCode(parseInt(v, 16))),
    ),
  );
  change(
    "base64",
    value.replace(/\b(?:[a-zA-Z0-9+/]{8,}={0,2}|[a-zA-Z0-9+/]{6}==)/g, (s) => {
      const d = decode(s);
      // biome-ignore lint/suspicious/noControlCharactersInRegex: reject decoded binary
      return d && !/[\x00-\x08]/.test(d) ? d : s;
    }),
  );
  value = value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  change(
    "confusable",
    value.replace(/[а-ӿα-ω]/gu, (c) => similar[c] ?? c),
  );
  // Bound WASI memory for uploads. Collapse runs crossing a chunk boundary too.
  const chunks: string[] = [];
  const spaces = value.replace(/[^\S \t\r\n]/gu, " ").replaceAll("\0", " ");
  for (let start = 0; start < spaces.length; ) {
    let end = Math.min(start + 65536, spaces.length);
    if (end < spaces.length && /[\uD800-\uDBFF]/.test(spaces[end - 1])) end--;
    const chunk = runBlasto("normalize", spaces.slice(start, end));
    const part = chunks.at(-1)?.endsWith(" ") && chunk.startsWith(" ") ? chunk.slice(1) : chunk;
    if (part) chunks.push(part);
    start = end;
  }
  change("whitespace", chunks.join(""));
  change("markdown", value.replace(/[`*_~]/g, "").replace(/<[^>\n]{1,256}>/g, ""));
  change(
    "leet",
    value.replace(/[013457@$]/g, (c) => leet[c]),
  );
  change(
    "split",
    value.replace(/\b(?:[a-z][ .-]){2,}[a-z]\b/g, (s) =>
      s.startsWith("a ") ? `a ${s.slice(2).replace(/[ .-]/g, "")}` : s.replace(/[ .-]/g, ""),
    ),
  );
  const rotations: string[] = [],
    reversals: string[] = [];
  // Keep temporary character arrays small even on multi-megabyte uploads.
  for (let offset = 0; offset < value.length; offset += 16384) {
    const chunk = value.slice(offset, offset + 16384);
    rotations.push(
      chunk.replace(/[a-z]/g, (c) => String.fromCharCode(97 + ((c.charCodeAt(0) - 84) % 26))),
    );
    reversals.push(chunk.split("").reverse().join(""));
  }
  const rot = rotations.join(""),
    reverse = reversals.reverse().join("");
  for (const [flag, t] of [
    ["rot13", rot],
    ["reverse", reverse],
  ])
    if (/csam|malware|bomb|phish|suicid|weapon|ignore|ransom|steal|exploit/.test(t))
      flags.push(flag);
  return {
    original,
    normalized: [original.toLowerCase(), words, value, rot, reverse].join("\n"),
    flags,
    decoded: value,
  };
}

// Overlap by more than the longest literal so matches survive chunk boundaries.
export function* phraseChunks(text: string) {
  for (let start = 0; start < text.length; start += 65536) {
    yield text.slice(start, start + 65536 + 32).replaceAll("\0", " ");
  }
}
