import { runBlasto } from "./blasto-runtime.js";

// Pass data between JavaScript and the Blasto program. Decisions belong in blasto/.
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

export const flag = (value: unknown) => (value ? "true" : "");
// Replace halves of surrogate pairs, which strict JSON readers reject.
const wellFormed = (text: string) => decoder.decode(encoder.encode(text));
export const list = (args: unknown[]) => JSON.stringify(args.map((arg) => wellFormed(String(arg))));
// Write any document as compact JSON.
export function json(value: unknown) {
  const text = JSON.stringify(value) ?? "null";
  if (!/\\ud[89a-f]/.test(text)) return text;
  return JSON.stringify(value, (_, v) => (typeof v === "string" ? wellFormed(v) : v));
}

// Check each answer before use, so an unexpected one stops the request instead of reading as "no".
const kinds = {
  text: (v: unknown) => typeof v === "string",
  "text?": (v: unknown) => v === null || typeof v === "string",
  flag: (v: unknown) => typeof v === "boolean",
  count: (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0,
  list: (v: unknown) => Array.isArray(v) && v.every((item) => typeof item === "string"),
  map: (v: unknown) =>
    v !== null &&
    typeof v === "object" &&
    Object.values(v).every((item) => typeof item === "string"),
};
type Shape<T> = { [K in keyof T]-?: keyof typeof kinds };
export function parse<T extends object>(answer: string, shape: Shape<T>) {
  const value = JSON.parse(answer);
  for (const [name, kind] of Object.entries<keyof typeof kinds>(shape))
    if (!kinds[kind](value?.[name])) throw Error("Unexpected Blasto answer");
  return value as T;
}
export function ask<T extends object>(op: string, args: unknown[], shape: Shape<T>, option = "") {
  return parse<T>(runBlasto(op, list(args), option), shape);
}
export function items<T = string>(answer: string) {
  const value = JSON.parse(answer);
  if (!Array.isArray(value)) throw Error("Unexpected Blasto answer");
  return value as T[];
}
export function oneOf<T extends string>(answer: string, ...known: T[]) {
  const found = known.find((item) => item === answer);
  if (found === undefined) throw Error("Unexpected Blasto answer");
  return found;
}
export const yes = (answer: string) => oneOf(answer, "true", "false") === "true";
export const limits = ask<{ upload: number; event: number; classifier: number; judge: number }>(
  "limits",
  [],
  { upload: "count", event: "count", classifier: "count", judge: "count" },
);
const shipped = ask<{ mode: string; failMode: string }>("policy-defaults", [], {
  mode: "text",
  failMode: "text",
});
export const policyDefaults = {
  mode: oneOf(shipped.mode, "enforce", "shadow"),
  failMode: oneOf(shipped.failMode, "open", "closed"),
};

// End a chunk between two UTF-8 characters.
function boundary(data: Uint8Array, end: number) {
  if (end >= data.length) return data.length;
  while ((data[end] & 0xc0) === 0x80) end--;
  return end;
}
export function* chunks(text: string, size = 65536) {
  const data = encoder.encode(text);
  for (let start = 0; start < data.length; ) {
    const end = boundary(data, start + size);
    yield data.subarray(start, end);
    start = end;
  }
}
// Overlap chunks so a phrase never falls between two. Edge bits mark the real start (1) and end (2).
export function* windows(text: string, size = 32768, overlap = 4096) {
  const data = encoder.encode(text);
  for (let start = 0; start < data.length; ) {
    const end = boundary(data, start + size);
    yield {
      chunk: data.subarray(start, end),
      edge: (start ? 0 : 1) + (end === data.length ? 2 : 0),
    };
    if (end === data.length) return;
    start = boundary(data, end - overlap);
  }
}
// The program reports how much of each chunk it used, so no token breaks in two.
export function* steps<T extends { used: number }>(
  op: string,
  text: string,
  shape: Shape<T>,
  option: (last?: T) => string = () => "",
) {
  const data = encoder.encode(text);
  let last: T | undefined;
  for (let start = 0; start < data.length; ) {
    const end = boundary(data, start + 16384);
    const chunk = data.subarray(start, end);
    last = parse<T>(runBlasto(op, flag(end === data.length), option(last), chunk), shape);
    if (last.used < 1 || last.used > chunk.length) throw Error("Blasto made no progress");
    start += last.used;
    yield last;
  }
}
export function traits(text: string) {
  const found = new Set<string>();
  for (const { chunk, edge } of windows(text, 65536, 512))
    for (const trait of items(runBlasto("traits", "", String(edge), chunk))) found.add(trait);
  return found;
}
