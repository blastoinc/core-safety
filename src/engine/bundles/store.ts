import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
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

type Source = "airgap-import" | "sync";
type RecordData = { bundle: Envelope; source: Source; last_verified_at: string };
type Snapshot = Partial<Record<Kind, RecordData>>;
const file = "bundles.json";
const checksum = (records: Snapshot) =>
  createHash("sha256").update(JSON.stringify(records)).digest("hex");

export async function readKey(value: string) {
  const raw = value.trim();
  const key =
    raw.startsWith("{") || /^[\w-]{43}$/.test(raw) ? raw : (await readFile(raw, "utf8")).trim();
  return publicKey(key.startsWith("{") ? JSON.parse(key) : key);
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
  for (const [kind, record] of Object.entries(records)) {
    if (
      (kind !== "hash-index" && kind !== "rulepack") ||
      !["sync", "airgap-import"].includes(record.source)
    )
      throw new BundleError("Invalid bundle metadata");
    timestamp(record.last_verified_at);
    try {
      await verifyBundle(record.bundle, kind, key);
    } catch (error) {
      if (!(error instanceof ExpiredBundle && kind in replacing)) throw error;
    }
  }
  return records;
}
function active(records: Snapshot) {
  const hash = records["hash-index"],
    rules = records.rulepack;
  const h = hash?.bundle.payload,
    r = rules?.bundle.payload;
  const info = (record?: RecordData) => ({
    loaded: !!record,
    version: record?.bundle.payload.version ?? null,
    last_verified_at: record?.last_verified_at ?? null,
    source: record?.source ?? null,
  });
  const index = h?.kind === "hash-index" ? h : undefined;
  const rulepack = r?.kind === "rulepack" ? r : undefined;
  const expires = Math.min(
    ...[index, rulepack].map((p) => (p?.expires_at ? timestamp(p.expires_at) : Infinity)),
  );
  return {
    hash: index ? new LocalHashIndex(index) : undefined,
    rulepack,
    bundleStatus: {
      hash_index: {
        ...info(hash),
        provider: index?.provider ?? null,
        hash_count: index?.entries.length ?? 0,
      },
      rulepack: {
        ...info(rules),
        rule_count: rulepack?.rules.length ?? 0,
        helpline_count: Object.keys(rulepack?.helplines ?? {}).length,
      },
      get offline_ready() {
        return !!index && !!rulepack && Date.now() < expires;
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
    if (bundle.payload.kind === "hash-index" && provider && bundle.payload.provider !== provider)
      throw new BundleError("Unexpected provider");
    const old = records[kind];
    if (old && timestamp(old.bundle.payload.issued_at) > timestamp(bundle.payload.issued_at))
      throw new BundleError("Older bundle");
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
