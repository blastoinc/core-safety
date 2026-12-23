const encoder = new TextEncoder();
function encode(b: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
function decode(s: string) {
  return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
const part = (x: unknown) => encode(encoder.encode(JSON.stringify(x)).buffer);
export const generateKeys = () =>
  crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
export async function jwks(key: CryptoKey) {
  if (key.type !== "public") throw Error("Expected public key");
  const jwk = await crypto.subtle.exportKey("jwk", key);
  return { keys: [{ ...jwk, kid: jwk.x, alg: "EdDSA" }] };
}
export async function bodyHash(body: Uint8Array<ArrayBuffer>) {
  return encode(await crypto.subtle.digest("SHA-256", body));
}
export function strip(headers: Headers) {
  const h = new Headers(headers);
  for (const k of [...h.keys()]) if (k.toLowerCase().startsWith("x-core-safety-")) h.delete(k);
  return h;
}
export interface ReplayCache {
  consume(nonce: string, expiry: number): Promise<boolean>;
}
export class MemoryReplay implements ReplayCache {
  private seen = new Map<string, number>();
  async consume(n: string, exp: number) {
    for (const [key, t] of this.seen) {
      if (t > Date.now() / 1000) break;
      this.seen.delete(key);
    }
    if (this.seen.has(n)) return false;
    this.seen.set(n, exp);
    return true;
  }
}
interface RequestData {
  method: string;
  path: string;
  body: Uint8Array<ArrayBuffer>;
}
interface Result {
  decision_id: string;
  decision: string;
  categories: string[];
}
export async function sign(keys: CryptoKeyPair, r: RequestData, result: Result, screened: boolean) {
  const iat = Math.floor(Date.now() / 1000);
  const head = part({ alg: "EdDSA", typ: "JWT", kid: (await jwks(keys.publicKey)).keys[0].kid });
  const data =
    head +
    "." +
    part({
      decision_id: result.decision_id,
      decision: result.decision,
      categories: result.categories,
      method: r.method,
      path: r.path,
      body_hash: await bodyHash(r.body),
      screened,
      path_type: screened ? "screened" : "fast",
      iat,
      exp: iat + 60,
      nonce: crypto.randomUUID(),
    });
  return `${data}.${encode(await crypto.subtle.sign("Ed25519", keys.privateKey, encoder.encode(data)))}`;
}
export async function verifyAttestation(
  jwt: string,
  key: CryptoKey,
  r: RequestData,
  cache: ReplayCache,
) {
  const parts = jwt.split(".");
  const [header, data, sig] = parts;
  if (
    parts.length !== 3 ||
    !(await crypto.subtle.verify("Ed25519", key, decode(sig), encoder.encode(`${header}.${data}`)))
  )
    throw Error("Invalid signature");
  const parse = (s: string) => JSON.parse(new TextDecoder().decode(decode(s)));
  const c = parse(data),
    now = Math.floor(Date.now() / 1000);
  if (
    parse(header).alg !== "EdDSA" ||
    !Number.isInteger(c.iat) ||
    c.iat > now ||
    c.exp !== c.iat + 60 ||
    c.exp <= now ||
    c.path !== r.path ||
    c.method !== r.method ||
    c.body_hash !== (await bodyHash(r.body)) ||
    !c.nonce ||
    !(await cache.consume(c.nonce, c.exp))
  )
    throw Error("Invalid or replayed attestation");
  return c;
}
