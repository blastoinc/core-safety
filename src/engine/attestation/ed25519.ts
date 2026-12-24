import { runBlasto } from "../../blasto-runtime.js";
import { flag, items, list } from "../../host.js";
import { bodyHash, encode, type RequestData } from "./verify.js";

export { bodyHash, MemoryReplay, type ReplayCache, verifyAttestation } from "./verify.js";
export const generateKeys = () =>
  crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"]) as Promise<CryptoKeyPair>;
export async function jwks(key: CryptoKey) {
  if (key.type !== "public") throw Error("Expected public key");
  const jwk = await crypto.subtle.exportKey("jwk", key);
  return { keys: [{ ...jwk, kid: jwk.x, alg: "EdDSA" }] };
}
export function strip(headers: Headers) {
  const h = new Headers(headers);
  for (const name of items(runBlasto("forged", list([...h.keys()])))) h.delete(name);
  return h;
}
interface Result {
  decision_id: string;
  decision: string;
  categories: string[];
}
export async function sign(keys: CryptoKeyPair, r: RequestData, result: Result, screened: boolean) {
  const data = runBlasto(
    "statement",
    list([
      result.decision_id,
      result.decision,
      JSON.stringify(result.categories),
      r.method,
      r.path,
      await bodyHash(r.body),
      flag(screened),
      Math.floor(Date.now() / 1000),
      crypto.randomUUID(),
      (await jwks(keys.publicKey)).keys[0].kid,
    ]),
  );
  if (!/^[\w-]+\.[\w-]+$/.test(data)) throw Error("Unexpected Blasto answer");
  const signature = await crypto.subtle.sign(
    "Ed25519",
    keys.privateKey,
    new TextEncoder().encode(data),
  );
  return `${data}.${encode(signature)}`;
}
