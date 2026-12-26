import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { generateKeys } from "../src/engine/attestation/ed25519.js";
import { command } from "../src/engine/bundles/commands.js";
import {
  type HashBundle,
  hammingDistance,
  LocalHashIndex,
  type Rulepack,
  verifyBundle,
} from "../src/engine/bundles/index.js";
import { engine, support } from "../src/engine/combine/decision.js";
import { createApp } from "../src/gateway/app.js";
import { server } from "../src/server.js";

const keys = await generateKeys();
const jwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
async function sign(payload: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const signature = Buffer.from(
    await crypto.subtle.sign("Ed25519", keys.privateKey, bytes),
  ).toString("base64url");
  return { payload, signature };
}
const label = "synthetic fixture";
const common = { version: "v1", issued_at: "2025-01-01T00:00:00Z" };
const hash: HashBundle = {
  ...common,
  kind: "hash-index",
  provider: "hma",
  entries: [
    {
      algorithm: "sha256",
      digest: createHash("sha256").update(label).digest("hex"),
      match_id: "fixture",
    },
    { algorithm: "pdq", digest: "00".repeat(32), match_id: "near" },
    {
      algorithm: "photodna",
      digest: Buffer.alloc(144).toString("base64"),
      match_id: "photo",
      threshold: 1,
    },
  ],
};
const pack: Rulepack = {
  ...common,
  kind: "rulepack",
  rules: [
    { category: "S4", pattern: "\\bblue marker\\b" },
    { category: "S1", pattern: "amber marker" },
  ],
  helplines: { ES: "Apoyo local", CA: "Local support", DEFAULT: "Other support" },
};

it("requires a valid signature over the entire bundle and checks signed fields", async () => {
  for (const payload of [hash, pack]) {
    const signed = await sign(payload);
    const verify = (input: unknown) => verifyBundle(input, payload.kind, keys.publicKey);
    await expect(verify(signed)).resolves.toEqual(signed);
    await expect(
      verify({ ...signed, payload: { ...payload, version: "changed" } }),
    ).rejects.toThrow(/signature/);
    await expect(
      verify({ ...signed, signature: Buffer.alloc(64).toString("base64url") }),
    ).rejects.toThrow();
    for (const extra of [{ issued_at: "bad" }, { expires_at: common.issued_at }, { unknown: true }])
      await expect(verify(await sign({ ...payload, ...extra }))).rejects.toThrow();
  }
  for (const change of [
    { digest: "00" },
    { threshold: -1 },
    { threshold: 256 },
    { match_id: "" },
    { algorithm: "other" },
  ]) {
    const signed = await sign({ ...hash, entries: [{ ...hash.entries[1], ...change }] });
    await expect(verifyBundle(signed, hash.kind, keys.publicKey)).rejects.toThrow();
  }
  for (const pattern of ["(a+)+", "[", "a|", "\\1", "a*"]) {
    await expect(
      verifyBundle(
        await sign({ ...pack, rules: [{ category: "S3", pattern }] }),
        pack.kind,
        keys.publicKey,
      ),
    ).rejects.toThrow();
  }
});
it("uses exact SHA and inclusive bit distances with extractors or computed values", async () => {
  const input = Buffer.from("other");
  const index = new LocalHashIndex(hash);
  expect(await index.match(Buffer.from(label))).toBe("fixture");
  expect(await index.match(input, { pdq: `ffffff7f${"00".repeat(28)}` })).toBe("near");
  expect(await index.match(input, { pdq: `ffffffff${"00".repeat(28)}` })).toBeNull();
  const photo = Buffer.alloc(144);
  photo[143] = 1;
  expect(await index.match(input, { photodna: photo.toString("hex") })).toBe("photo");
  photo[143] = 3;
  expect(await index.match(input, { photodna: photo })).toBeNull();
  expect(await new LocalHashIndex(hash, { pdq: () => Buffer.alloc(32) }).match(input)).toBe("near");
  expect(
    await new LocalHashIndex(hash, { photodna: async () => Buffer.alloc(144) }).match(input),
  ).toBe("photo");
  await expect(index.match(input, { pdq: "00" })).rejects.toThrow();
  expect(hammingDistance("ff00", new Uint8Array([0, 1]))).toBe(9);
  expect(() => hammingDistance("aa", "aaaa")).toThrow();
  expect(() => hammingDistance("zz", "00")).toThrow();
});
it("keeps built-ins and selects an S4 message by locale, region or default", async () => {
  const check = (locale: string, text = "blue marker", rulepack = pack) =>
    engine({ rulepack, locale, audit: vi.fn() })({ text, direction: "request" });
  expect(await check("es-ES")).toMatchObject({
    decision: "safe_response",
    safe_response: "Apoyo local",
  });
  expect((await check("CA")).safe_response).toBe("Local support");
  expect((await check("UK")).safe_response).toBe("Other support");
  expect((await check("UK", "blue marker", { ...pack, helplines: {} })).safe_response).toBe(
    support,
  );
  for (const text of ["csam", "amber marker"])
    expect(await check("CA", text)).toMatchObject({ category: "S1", allowed: false });
});
it("imports offline, syncs signed exports atomically and serves the verified snapshot", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bundle-"));
  const file = join(dir, "input.json"),
    store = join(dir, "bundles.json"),
    key = join(dir, "public.json");
  const env = { CORE_SAFETY_BUNDLE_DIR: dir, CORE_SAFETY_BUNDLE_PUBLIC_KEY: JSON.stringify(jwk) };
  const audit = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    const path = "/v1/bundles/status";
    const empty = await createApp().fetch(new Request(`https://example.org${path}`));
    expect(await empty.json()).toMatchObject({
      offline_ready: false,
      hash_index: { loaded: false },
    });
    await expect(server(env)).rejects.toThrow();
    await writeFile(key, JSON.stringify(jwk));
    await writeFile(file, JSON.stringify(await sign(pack)));
    const imported = await command(
      [
        "import-bundle",
        "--file",
        file,
        "--kind",
        "rulepack",
        "--public-key",
        key,
        "--bundle-dir",
        dir,
      ],
      {},
    );
    expect(imported).toMatchObject({
      offline_ready: false,
      rulepack: { source: "airgap-import", rule_count: 2, helpline_count: 3 },
    });
    const args = ["sync", "--hash-url", "https://example.org/feed", "--provider", "hma"];
    const signed = await sign(hash);
    const status = await command(args, env, async () => Response.json({ hma: signed }));
    expect(status).toMatchObject({
      offline_ready: true,
      hash_index: { loaded: true, version: "v1", provider: "hma", hash_count: 3, source: "sync" },
    });
    const before = await readFile(store, "utf8");
    await expect(
      command(args, env, async () => new Response(null, { status: 503 })),
    ).rejects.toThrow(/503/);
    await expect(command(["sync", "--hash-url", "http://example.org"], env)).rejects.toThrow(
      /HTTPS/,
    );
    const newer = await sign({ ...hash, version: "v2" });
    await expect(
      command([...args, "--rulepack-url", "https://example.org/rules"], env, async (url) =>
        Response.json(String(url).endsWith("rules") ? { ...signed, payload: pack } : newer),
      ),
    ).rejects.toThrow();
    expect(await readFile(store, "utf8")).toBe(before);
    // The generated base64url value can start with a dash.
    expect(await command(["bundle-status", `--public-key=${jwk.x}`], env)).toEqual(status);
    const app = await server({
      ...env,
      CORE_SAFETY_MODE: "shadow",
      UPSTREAM_CORE_URL: "https://example.org",
    });
    try {
      app.listen(0, "localhost");
      await once(app, "listening");
      const address = app.address();
      if (!address || typeof address === "string") throw Error("Missing address");
      const base = `http://localhost:${address.port}`;
      expect(await (await fetch(base + path)).json()).toEqual(status);
      const res = await fetch(`${base}/api/uploads`, { method: "POST", body: label });
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ category: "S1" });
      expect(audit).toHaveBeenCalledWith({ match_id: "fixture" });
    } finally {
      app.close();
    }
    await writeFile(store, before.replace("fixture", "changed"));
    await expect(server(env)).rejects.toThrow();
    await expect(command(["bundle-status"], env)).rejects.toThrow();
  } finally {
    audit.mockRestore();
    await rm(dir, { recursive: true, force: true });
  }
});

it("rejects expired bundles at runtime and accepts a verified replacement from a mock feed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "expiry-"));
  const env = {
    CORE_SAFETY_BUNDLE_DIR: dir,
    CORE_SAFETY_BUNDLE_PUBLIC_KEY: JSON.stringify(jwk),
    CORE_SAFETY_HASH_FEED_URL: "https://example.org/index",
  };
  const expiry = Date.now() + 60000;
  const expiring = { ...hash, expires_at: new Date(expiry).toISOString() };
  const index = new LocalHashIndex(expiring);
  const check = engine({ rulepack: { ...pack, expires_at: expiring.expires_at }, audit: vi.fn() });
  let signed = await sign(expiring);
  const feed = createServer((_req, res) => res.end(JSON.stringify(signed)));
  const clock = vi.spyOn(Date, "now");
  try {
    feed.listen(0, "localhost");
    await once(feed, "listening");
    const address = feed.address();
    if (!address || typeof address === "string") throw Error("Missing address");
    const sync = () =>
      command(["sync"], env, async (_url, init) => fetch(`http://localhost:${address.port}`, init));
    await sync();
    clock.mockReturnValue(expiry);
    await expect(index.match(Buffer.from(label))).rejects.toThrow(/Expired/);
    await expect(check({ text: "blue marker", direction: "request" })).rejects.toThrow(/Expired/);
    await expect(server(env)).rejects.toThrow(/Expired/);
    await expect(sync()).rejects.toThrow(/Expired/);
    signed = await sign({ ...hash, version: "v2" });
    expect((await sync()).hash_index.version).toBe("v2");
  } finally {
    clock.mockRestore();
    feed.close();
    await rm(dir, { recursive: true, force: true });
  }
});
