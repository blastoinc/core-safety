import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { BundleError, type Kind } from "./index.js";
import { install, loadBundles } from "./store.js";

export async function command([action, ...args]: string[], env = process.env, request = fetch) {
  const string = { type: "string" } as const;
  const { values: v } = parseArgs({
    args,
    options: {
      "bundle-dir": string,
      "public-key": string,
      "hash-url": string,
      "rulepack-url": string,
      provider: string,
      "auth-header": string,
      file: string,
      kind: string,
    },
  });
  const dir = v["bundle-dir"] ?? env.CORE_SAFETY_BUNDLE_DIR,
    key = v["public-key"] ?? env.CORE_SAFETY_BUNDLE_PUBLIC_KEY;
  if (!dir || !key) throw new BundleError("Set bundle directory and public key");
  if (action === "bundle-status") return (await loadBundles(dir, key, true)).bundleStatus;
  if (action === "import-bundle") {
    if (!v.file || (v.kind !== "rulepack" && v.kind !== "hash-index"))
      throw new BundleError("Specify --file and --kind hash-index or rulepack");
    return install(
      dir,
      key,
      { [v.kind]: JSON.parse(await readFile(v.file, "utf8")) },
      "airgap-import",
      v.provider,
    );
  }
  if (action !== "sync") throw new BundleError("Unknown command");
  const urls = {
    "hash-index": v["hash-url"] ?? env.CORE_SAFETY_HASH_FEED_URL,
    rulepack: v["rulepack-url"] ?? env.CORE_SAFETY_RULEPACK_FEED_URL,
  };
  const updates: Partial<Record<Kind, unknown>> = {};
  const token = env.CORE_SAFETY_FEED_TOKEN;
  const authorization = v["auth-header"] ?? (token ? `Bearer ${token}` : undefined);
  const provider = v.provider ?? env.CORE_SAFETY_HASH_PROVIDER;
  for (const kind of ["hash-index", "rulepack"] as const) {
    const url = urls[kind];
    if (!url) continue;
    const target = new URL(url);
    if (target.protocol !== "https:" || target.username || target.password)
      throw new BundleError("Expected HTTPS feed");
    const res = await request(target, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: authorization ? { authorization } : {},
    }).catch(() => {
      throw new BundleError(`Cannot fetch ${kind} feed`);
    });
    if (!res.ok) throw new BundleError(`Failed to fetch ${kind} (HTTP ${res.status})`);
    const data = await res.json();
    // Provider exports can wrap the original signed envelope under the provider name.
    updates[kind] =
      kind === "hash-index" && provider && Object.hasOwn(data, provider) ? data[provider] : data;
  }
  if (!Object.keys(updates).length) throw new BundleError("Specify at least one feed URL");
  return install(dir, key, updates, "sync", provider);
}
