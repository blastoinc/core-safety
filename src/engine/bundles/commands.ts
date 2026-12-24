import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { runBlasto } from "../../blasto-runtime.js";
import { flag, list } from "../../host.js";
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
  const dir = v["bundle-dir"] ?? env.CORE_SAFETY_BUNDLE_DIR ?? "",
    key = v["public-key"] ?? env.CORE_SAFETY_BUNDLE_PUBLIC_KEY ?? "";
  const invalid = (problem: string) => {
    if (problem) throw new BundleError(problem);
  };
  const urls = {
    "hash-index": v["hash-url"] ?? env.CORE_SAFETY_HASH_FEED_URL,
    rulepack: v["rulepack-url"] ?? env.CORE_SAFETY_RULEPACK_FEED_URL,
  };
  const feeds = flag(urls["hash-index"] || urls.rulepack);
  const words = [action ?? "", dir, key, v.file ?? "", v.kind ?? "", feeds];
  invalid(runBlasto("command", list(words)));
  if (action === "bundle-status") return (await loadBundles(dir, key, true)).bundleStatus;
  if (action === "import-bundle" && v.file && v.kind) {
    const bundle = JSON.parse(await readFile(v.file, "utf8"));
    return install(dir, key, { [v.kind]: bundle }, "airgap-import", v.provider);
  }
  const updates: Partial<Record<Kind, unknown>> = {};
  const token = env.CORE_SAFETY_FEED_TOKEN;
  const authorization = v["auth-header"] ?? (token ? `Bearer ${token}` : undefined);
  const provider = v.provider ?? env.CORE_SAFETY_HASH_PROVIDER;
  for (const kind of ["hash-index", "rulepack"] as const) {
    const url = urls[kind];
    if (!url) continue;
    const target = new URL(url);
    invalid(runBlasto("feed", list([target.protocol, target.username, target.password])));
    const res = await request(target, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
      headers: authorization ? { authorization } : {},
    }).catch(() => {
      throw new BundleError(runBlasto("feed-error", kind));
    });
    if (!res.ok) invalid(runBlasto("feed-error", kind, String(res.status)));
    const data = await res.json();
    // Provider exports can wrap the original signed envelope under the provider name.
    updates[kind] =
      kind === "hash-index" && provider && Object.hasOwn(data, provider) ? data[provider] : data;
  }
  return install(dir, key, updates, "sync", provider);
}
