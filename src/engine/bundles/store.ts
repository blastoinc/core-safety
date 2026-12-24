import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runBlasto } from "../../blasto-runtime.js";
import { flag, list, yes } from "../../host.js";
import {
  BundleError,
  type Envelope,
  ExpiredBundle,
  type Kind,
  LocalHashIndex,
  publicKey,
  timestamp,
  verifyBundle,
} from "./index.js";

export interface BundleInfo {
  loaded: boolean;
  version: string | null;
  last_verified_at: string | null;
  source: string | null;
}
type Source = "airgap-import" | "sync";
type RecordData = { bundle: Envelope; source: Source; last_verified_at: string };
type Snapshot = Partial<Record<Kind, RecordData>>;
const file = "bundles.json";
const checksum = (records: Snapshot) =>
  createHash("sha256").update(JSON.stringify(records)).digest("hex");

export async function readKey(value: string) {
  let key = value.trim(),
    kind = runBlasto("key-source", key);
  if (kind === "file") {
    key = (await readFile(key, "utf8")).trim();
    kind = runBlasto("key-source", key);
  }
  return publicKey(kind === "jwk" ? JSON.parse(key) : key);
}
async function read(
  dir: string,
  key: CryptoKey,
  allowEmpty: boolean,
  replacing: Partial<Record<Kind, unknown>> = {},
) {
  if (allowEmpty && !(await readdir(dir)).includes(file)) return {};
  const { records, integrity } = JSON.parse(await readFile(join(dir, file), "utf8")) as {
    records: Snapshot;
    integrity: string;
  };
  if (!Object.keys(records).length || checksum(records) !== integrity)
    throw new BundleError("Damaged bundle store");
  for (const [name, record] of Object.entries(records)) {
    const kind = name as Kind;
    const problem = runBlasto("record", list([kind, record.source, record.last_verified_at]));
    if (problem) throw new BundleError(problem);
    try {
      await verifyBundle(record.bundle, kind, key);
    } catch (error) {
      if (!(error instanceof ExpiredBundle && kind in replacing)) throw error;
    }
  }
  return records;
}
function active(records: Snapshot) {
  const h = records["hash-index"]?.bundle.payload,
    r = records.rulepack?.bundle.payload;
  const index = h?.kind === "hash-index" ? h : undefined;
  const rulepack = r?.kind === "rulepack" ? r : undefined;
  const status = <T>(kind: Kind, provider = "", items = 0, lines = 0) => {
    const record = records[kind];
    const { version = "" } = record?.bundle.payload ?? {};
    const info = [version, record?.last_verified_at ?? "", record?.source ?? "", provider];
    return JSON.parse(runBlasto("bundle-status", kind, list([...info, items, lines]))) as T;
  };
  const expiries = [index, rulepack].flatMap((p) =>
    p?.expires_at ? [timestamp(p.expires_at)] : [],
  );
  return {
    hash: index ? new LocalHashIndex(index) : undefined,
    rulepack,
    bundleStatus: {
      hash_index: status<BundleInfo & { provider: string | null; hash_count: number }>(
        "hash-index",
        index?.provider,
        index?.entries.length,
      ),
      rulepack: status<BundleInfo & { rule_count: number; helpline_count: number }>(
        "rulepack",
        "",
        rulepack?.rules.length,
        Object.keys(rulepack?.helplines ?? {}).length,
      ),
      get offline_ready() {
        const until = expiries.length ? Math.min(...expiries) : "";
        return yes(runBlasto("offline", list([flag(index), flag(rulepack), until, Date.now()])));
      },
    },
  };
}
export async function loadBundles(dir: string, key: string, allowEmpty = false) {
  try {
    return active(await read(dir, await readKey(key), allowEmpty));
  } catch (error) {
    if (error instanceof BundleError) throw error;
    throw new BundleError("Cannot read or verify bundle store or public key");
  }
}
export async function install(
  dir: string,
  key: string,
  updates: Partial<Record<Kind, unknown>>,
  source: Source,
  provider?: string,
) {
  const trust = await readKey(key);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const records = await read(dir, trust, true, updates);
  for (const kind of ["hash-index", "rulepack"] as const) {
    if (!(kind in updates)) continue;
    const bundle = await verifyBundle(updates[kind], kind, trust);
    const p = bundle.payload;
    const [expected, actual] = p.kind === "hash-index" ? [provider ?? "", p.provider] : ["", ""];
    const stored = records[kind]?.bundle.payload.issued_at ?? "";
    const problem = runBlasto("install", list([expected, actual, stored, p.issued_at]));
    if (problem) throw new BundleError(problem);
    records[kind] = { bundle, source, last_verified_at: new Date().toISOString() };
  }
  const temp = join(dir, randomUUID());
  try {
    await writeFile(temp, JSON.stringify({ records, integrity: checksum(records) }), {
      flag: "wx",
      mode: 0o600,
      flush: true,
    });
    await rename(temp, join(dir, file));
  } finally {
    await rm(temp, { force: true });
  }
  return active(records).bundleStatus;
}
