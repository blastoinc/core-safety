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
function fields(value: unknown, keys: string) {
  requireValid(
    value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).every((k) => keys.split(" ").includes(k)),
  );
}
function base64(value: string, url = false) {
  requireValid(typeof value === "string" && value.length > 0 && value.length <= 4096);
  const bytes = atob(url ? value.replaceAll("-", "+").replaceAll("_", "/") : value);
  const canonical = btoa(bytes);
  requireValid(
    value ===
      (url ? canonical.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "") : canonical),
  );
  return Uint8Array.from(bytes, (c) => c.charCodeAt(0));
}
export function publicKey(key: JsonWebKey | string) {
  if (typeof key === "string") {
    const raw = base64(key, true);
    requireValid(raw.length === 32);
    return crypto.subtle.importKey("raw", raw, "Ed25519", false, ["verify"]);
  }
  requireValid(key?.kty === "OKP" && key.crv === "Ed25519" && !("d" in key));
  return crypto.subtle.importKey("jwk", key, "Ed25519", false, ["verify"]);
}
export function timestamp(value: string) {
  requireValid(
    typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value),
  );
  const ms = Date.parse(value);
  requireValid(
    Number.isFinite(ms) &&
      new Date(ms).toISOString() === value.replace(/(\d\d:\d\d:\d\d)Z$/, "$1.000Z"),
  );
  return ms;
}
export function fresh(p: Common) {
  if (p.expires_at !== undefined && timestamp(p.expires_at) <= Date.now())
    throw new ExpiredBundle("Expired bundle");
}
function hex(value: Digest) {
  if (typeof value !== "string") {
    requireValid(value instanceof Uint8Array && value.length > 0);
    return value;
  }
  requireValid(value.length > 0 && value.length % 2 === 0 && /^[a-f\d]+$/i.test(value));
  return Uint8Array.from(value.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}
export function hammingDistance(left: Digest, right: Digest) {
  const a = hex(left),
    b = hex(right);
  requireValid(a.length === b.length);
  let count = 0;
  for (let i = 0; i < a.length; i++) for (let bits = a[i] ^ b[i]; bits; bits &= bits - 1) count++;
  return count;
}
function perceptual(algorithm: Algorithm, value: Digest) {
  const digest =
    algorithm === "photodna" && typeof value === "string" && value.length !== 288
      ? base64(value)
      : hex(value);
  requireValid(digest.length === (algorithm === "pdq" ? 32 : 144));
  return digest;
}
function identifier(s: string) {
  requireValid(typeof s === "string" && /^[a-z\d][a-z\d_.:-]{0,95}$/i.test(s));
}
type Near = { digest: Uint8Array; threshold: number; id: string };
export class LocalHashIndex implements HashPlugin {
  #exact = new Map<string, string>();
  #near: Record<Algorithm, Near[]> = { pdq: [], photodna: [] };
  #expires: number;
  #extractors: Extractors;
  constructor(bundle: HashBundle, extractors: Extractors = {}) {
    this.#expires = bundle.expires_at === undefined ? Infinity : timestamp(bundle.expires_at);
    this.#extractors = { ...extractors };
    requireValid(Array.isArray(bundle.entries) && bundle.entries.length);
    for (const entry of bundle.entries) {
      fields(entry, "algorithm digest match_id threshold");
      const { algorithm, digest, match_id, threshold } = entry;
      identifier(match_id);
      requireValid(typeof digest === "string" && digest.length <= 288);
      if (algorithm === "sha256") {
        requireValid(threshold === undefined && /^[\da-f]{64}$/i.test(digest));
        this.#exact.set(digest.toLowerCase(), match_id);
      } else {
        requireValid(algorithm === "pdq" || algorithm === "photodna");
        const bytes = perceptual(algorithm, digest);
        const limit = threshold === undefined ? (algorithm === "pdq" ? 31 : 0) : threshold;
        requireValid(Number.isInteger(limit) && limit >= 0 && limit < bytes.length * 8);
        this.#near[algorithm].push({ digest: bytes, id: match_id, threshold: limit });
      }
    }
  }
  async match(bytes: Uint8Array, computed: Partial<Record<Algorithm, Digest>> = {}) {
    if (Date.now() >= this.#expires) throw Error("Expired hash index");
    const sha = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
    const exact = this.#exact.get(Array.from(sha, (b) => b.toString(16).padStart(2, "0")).join(""));
    if (exact) return exact;
    for (const algorithm of ["pdq", "photodna"] as const) {
      if (!this.#near[algorithm].length) continue;
      const extract = this.#extractors[algorithm];
      if (computed[algorithm] === undefined && !extract) continue;
      const value = computed[algorithm] ?? (await extract?.(bytes));
      requireValid(value !== undefined);
      const bytesToCheck = perceptual(algorithm, value);
      for (const entry of this.#near[algorithm])
        if (hammingDistance(entry.digest, bytesToCheck) <= entry.threshold) return entry.id;
    }
    return null;
  }
}
export function compile(pack: Rulepack) {
  requireValid(Array.isArray(pack.rules) && pack.rules.length <= 256);
  requireValid(
    pack.helplines && typeof pack.helplines === "object" && !Array.isArray(pack.helplines),
  );
  for (const [region, message] of Object.entries(pack.helplines)) {
    requireValid(
      /^(DEFAULT|[A-Z]{2,3}(?:-[A-Z]{2,3})?)$/.test(region) &&
        typeof message === "string" &&
        message.trim() &&
        message.length <= 2048,
    );
  }
  return pack.rules.map((rule) => {
    fields(rule, "category pattern");
    const { category, pattern } = rule;
    requireValid(typeof category === "string" && /^S[1-7]$/.test(category));
    // Fixed-width atoms and top-level alternatives only. No repetition or backreferences.
    requireValid(
      typeof pattern === "string" &&
        pattern.length <= 192 &&
        pattern
          .split("|")
          .every(
            (branch) =>
              /^(?:[\p{L}\p{N} ._^-]|\$|\\[bswd.])+$/u.test(branch) &&
              /[\p{L}\p{N}]/u.test(branch.replace(/\\b/g, "")),
          ),
    );
    return { category, re: new RegExp(pattern, "iu") };
  });
}
export async function verifyBundle(input: unknown, kind: Kind, key: CryptoKey) {
  const envelope = structuredClone(input) as Envelope;
  fields(envelope, "payload signature");
  const { payload: p, signature } = envelope;
  if (
    !(await crypto.subtle.verify(
      "Ed25519",
      key,
      base64(signature, true),
      new TextEncoder().encode(JSON.stringify(p)),
    ))
  )
    throw new BundleError("Invalid bundle signature");
  requireValid(p.kind === kind);
  identifier(p.version);
  requireValid(timestamp(p.issued_at) <= Date.now());
  if (p.expires_at !== undefined) requireValid(timestamp(p.expires_at) > timestamp(p.issued_at));
  const common = "kind version issued_at expires_at ";
  if (p.kind === "hash-index") {
    fields(p, `${common}provider entries`);
    requireValid(["hma", "ncmec", "thorn", "photodna", "custom"].includes(p.provider));
    new LocalHashIndex(p);
  } else {
    fields(p, `${common}rules helplines`);
    compile(p);
  }
  fresh(p);
  return envelope;
}
