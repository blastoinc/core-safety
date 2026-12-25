// The published SDK uses this file in client applications, which do not include the WASM program.
// The gateway never makes decisions with it.
const encoder = new TextEncoder();
export function encode(b: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(b)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
function decode(s: string) {
  return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
}
export async function bodyHash(body: Uint8Array<ArrayBuffer>) {
  return encode(await crypto.subtle.digest("SHA-256", body));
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
export interface RequestData {
  method: string;
  path: string;
  body: Uint8Array<ArrayBuffer>;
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
