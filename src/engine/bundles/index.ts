import { runBlasto } from "../../blasto-runtime.js";
import { flag, items, yes } from "../../host.js";
import type { HashPlugin } from "../prefilter/hash-plugin.js";
import type { Category } from "../types.js";

export type Kind = "hash-index" | "rulepack";
type Algorithm = "pdq" | "photodna";
type Digest = string | Uint8Array;
type Extractors = Partial<Record<Algorithm, (bytes: Uint8Array) => Digest | Promise<Digest>>>;
type Entry = {
  algorithm: Algorithm | "sha256";
  digest: string;
  match_id: string;
  threshold?: number;
};
interface Common {
  version: string;
  issued_at: string;
  expires_at?: string;
}
export interface HashBundle extends Common {
  kind: "hash-index";
  provider: "hma" | "ncmec" | "thorn" | "photodna" | "custom";
  entries: Entry[];
}
export interface Rulepack extends Common {
  kind: "rulepack";
  rules: { category: Exclude<Category, "S8">; pattern: string }[];
  helplines: Record<string, string>;
}
export type Payload = HashBundle | Rulepack;
export interface Envelope {
  payload: Payload;
  signature: string;
}

export class BundleError extends Error {}
export class ExpiredBundle extends BundleError {}
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new BundleError("Invalid bundle data");
}
const accept = (op: string, input: string) => yes(runBlasto(op, "", "", input));
const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));

export function publicKey(key: JsonWebKey | string) {
  const jwk = typeof key !== "string";
  const kind = runBlasto("trust-key", jwk ? "" : key, jwk ? (JSON.stringify(key) ?? "null") : "");
  requireValid(kind);
  return jwk
    ? crypto.subtle.importKey("jwk", key, "Ed25519", false, ["verify"])
    : crypto.subtle.importKey("raw", fromHex(kind), "Ed25519", false, ["verify"]);
}
export function timestamp(value: string) {
  requireValid(typeof value === "string");
  const ms = runBlasto("timestamp", value);
  requireValid(ms);
  return Number(ms);
}
const live = (expires: number | undefined) =>
  expires === undefined || yes(runBlasto("live", String(expires), String(Date.now())));
export function fresh(p: Common) {
  if (p.expires_at !== undefined && !live(timestamp(p.expires_at)))
    throw new ExpiredBundle("Expired bundle");
}
function digits(value: Digest) {
  requireValid(typeof value === "string" || value instanceof Uint8Array);
  return typeof value === "string" ? value : toHex(value);
}
export function hammingDistance(left: Digest, right: Digest) {
  const count = runBlasto("hash-distance", digits(left), digits(right));
  requireValid(count);
  return Number(count);
}
type Near = { digests: string[]; limits: number[]; ids: string[] };
const near = (): Near => ({ digests: [], limits: [], ids: [] });

// Hold the index in memory. Blasto checks entries and compares digests in batches.
export class LocalHashIndex implements HashPlugin {
  #exact = new Map<string, string>();
  #near: Record<Algorithm, Near> = { pdq: near(), photodna: near() };
  #expires: number | undefined;
  #extractors: Extractors;
  constructor(bundle: HashBundle, extractors: Extractors = {}) {
    this.#expires = bundle.expires_at === undefined ? undefined : timestamp(bundle.expires_at);
    this.#extractors = { ...extractors };
    requireValid(Array.isArray(bundle.entries) && bundle.entries.length);
    for (let start = 0; start < bundle.entries.length; start += 200) {
      const batch = JSON.stringify(bundle.entries.slice(start, start + 200));
      const checked = runBlasto("hash-entries", "", "", batch);
      requireValid(checked);
      const values = items(checked);
      requireValid(values.length === 4 * Math.min(200, bundle.entries.length - start));
      for (let i = 0; i < values.length; i += 4) {
        const [algorithm, digest, id, limit] = values.slice(i, i + 4);
        if (algorithm === "sha256") this.#exact.set(digest, id);
        else {
          const group = this.#near[algorithm as Algorithm];
          group.digests.push(digest);
          group.limits.push(Number(limit));
          group.ids.push(id);
        }
      }
    }
  }
  async match(bytes: Uint8Array, computed: Partial<Record<Algorithm, Digest>> = {}) {
    if (!live(this.#expires)) throw Error("Expired hash index");
    const sha = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
    const exact = this.#exact.get(toHex(new Uint8Array(sha)));
    if (exact) return exact;
    for (const algorithm of ["pdq", "photodna"] as const) {
      const { digests, limits, ids } = this.#near[algorithm];
      if (!ids.length) continue;
      const value = computed[algorithm] ?? (await this.#extractors[algorithm]?.(bytes));
      if (value === undefined && !this.#extractors[algorithm]) continue;
      requireValid(value !== undefined);
      const wanted = runBlasto(
        "hash-digest",
        algorithm,
        flag(typeof value !== "string"),
        digits(value),
      );
      requireValid(wanted);
      for (let start = 0; start < ids.length; start += 1024) {
        const end = start + 1024;
        const found = runBlasto(
          "hash-near",
          wanted,
          JSON.stringify(limits.slice(start, end)),
          digests.slice(start, end).join(""),
        );
        if (found === "-1") continue;
        requireValid(/^\d+$/.test(found) && Number(found) < digests.slice(start, end).length);
        return ids[start + Number(found)];
      }
    }
    return null;
  }
}
// Blasto checks patterns in ASCII. Unicode data maps other letters to "a" and numbers to "0".
const shape = (pattern: string) =>
  pattern.replace(/[\u0080-\u{10ffff}]/gu, (c) =>
    (/\p{L}/u.test(c) ? "a" : /\p{N}/u.test(c) ? "0" : "!").repeat(c.length),
  );
const isRecord = (value: unknown) =>
  Boolean(value && typeof value === "object" && !Array.isArray(value));
export function compile(pack: Rulepack) {
  requireValid(Array.isArray(pack.rules) && isRecord(pack.helplines));
  const rules = JSON.stringify(pack.rules, (key, value) =>
    key === "pattern" && typeof value === "string" ? shape(value) : value,
  );
  requireValid(accept("pack-rules", rules));
  const lines = Object.entries(pack.helplines);
  for (let start = 0; start < lines.length; start += 200) {
    const batch = JSON.stringify(Object.fromEntries(lines.slice(start, start + 200)));
    requireValid(accept("pack-helplines", batch));
  }
  return pack.rules;
}
export async function verifyBundle(input: unknown, kind: Kind, key: CryptoKey) {
  const envelope = structuredClone(input) as Envelope;
  const outline = JSON.stringify(envelope, (name, value) => (name === "payload" ? null : value));
  const signature = runBlasto("signature", "", "", outline ?? "null");
  requireValid(signature);
  const p = envelope.payload;
  const signed = new TextEncoder().encode(JSON.stringify(p));
  if (!(await crypto.subtle.verify("Ed25519", key, fromHex(signature), signed)))
    throw new BundleError("Invalid bundle signature");
  // Send the lists separately because they can be long.
  const header = JSON.stringify(p, (name, value) => {
    if (name === "entries" || name === "rules") return Array.isArray(value) ? value.length : false;
    return name === "helplines" ? isRecord(value) : value;
  });
  requireValid(yes(runBlasto("bundle-header", kind, String(Date.now()), header)));
  if (p.kind === "hash-index") new LocalHashIndex(p);
  else compile(p);
  fresh(p);
  return envelope;
}
