import policy from "../../policies/default-policy.json" with { type: "json" };
import { direction, documentReadings, moderate, refused } from "../api/moderation.js";
import { runBlasto } from "../blasto-runtime.js";
import { generateKeys, jwks, sign, strip } from "../engine/attestation/ed25519.js";
import type { BundleInfo } from "../engine/bundles/store.js";
import { type Decision, engine, type Options } from "../engine/combine/decision.js";
import { uploadReadings } from "../engine/prefilter/upload-extractor.js";
import { deadline, type Input } from "../engine/types.js";
import { ask, flag, json, limits, list, oneOf, policyDefaults, traits, yes } from "../host.js";
import { screenStream } from "../proxy/provider.js";

export interface Config extends Options {
  bundleStatus?: {
    hash_index: BundleInfo & { provider: string | null; hash_count: number };
    rulepack: BundleInfo & { rule_count: number; helpline_count: number };
    offline_ready: boolean;
  };
  keys?: CryptoKeyPair;
  core?: string;
  service?: { fetch(request: Request): Promise<Response> };
  openai?: string;
  anthropic?: string;
  egress?: boolean;
  maxBytes?: number;
  killSwitch?: (decisionId: string) => Promise<void>;
}
export function fast(path: string, method: string) {
  return yes(runBlasto("fast", path, method));
}
class Oversize extends Error {}
async function read(body: ReadableStream<Uint8Array> | null, max: number) {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      void reader.cancel();
      throw new Oversize();
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(size);
  let offset = 0;
  for (const part of chunks) {
    buf.set(part, offset);
    offset += part.length;
  }
  return buf;
}
function unpack(raw: string) {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { readings: [], attachments: [], turnTexts: [raw] };
  }
  return documentReadings(value);
}
// Copy only the fields that can name a model. Blasto decides what they mean.
function names(raw: string, reply: boolean) {
  if (!raw.trim()) return "";
  const pick = (v: Record<string, unknown> | null | undefined) => ({
    provider: v?.provider,
    backend: v?.backend,
    model: v?.model,
  });
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return "null";
    return json([data, data.payload, ...(reply ? [data.job] : [])].map(pick));
  } catch {
    return "null";
  }
}
function frontier(route: string, headers: Headers, raw: string, reply = false) {
  const claimed = ["x-blasto-provider", "x-blasto-model"].map((name) => headers.get(name) ?? "");
  return yes(runBlasto("frontier", list([route, ...claimed]), "", names(raw, reply)));
}
interface Plan {
  stop: number;
  message: string;
  provider: boolean;
  skip: boolean;
  upgrade: boolean;
  http: boolean;
  report: boolean;
  machine: boolean;
  caller: Input["caller"];
  route: string;
  id: string | null;
  reply: boolean;
}
const planned = {
  stop: "count",
  message: "text",
  provider: "flag",
  skip: "flag",
  upgrade: "flag",
  http: "flag",
  report: "flag",
  machine: "flag",
  caller: "text",
  route: "text",
  id: "text?",
  reply: "flag",
} as const;
// Keep this reply here so the gateway still fails closed if the program cannot run.
export const unavailable = () =>
  Response.json(
    { error: "Safety check or upstream unavailable, please try again" },
    { status: 503 },
  );
type Outcome = Pick<Decision, "decision" | "decision_id" | "categories">;
const passed = (): Outcome => ({
  decision: "allow",
  decision_id: crypto.randomUUID(),
  categories: [],
});
// Blasto plans each request. This function reads bodies, calls services and signs.
export function createApp(o: Config = {}) {
  const check = engine(o);
  let pair: Promise<CryptoKeyPair> | undefined;
  const keys = () => (pair ??= o.keys ? Promise.resolve(o.keys) : generateKeys());
  // Apply the header changes and add a signature for requests to Core.
  async function forward(
    headers: Headers,
    r: { kind: string; upgrade: boolean; base: string; method: string; path: string },
    body: Uint8Array<ArrayBuffer>,
    d: Outcome,
    screened: boolean,
  ) {
    const plan = ask<{ url: string; drop: string[]; set: Record<string, string>; sign: boolean }>(
      "forward",
      [
        r.kind,
        flag(r.upgrade),
        r.base,
        r.path,
        d.decision,
        JSON.stringify(d.categories),
        d.decision_id,
      ],
      { url: "text", drop: "list", set: "map", sign: "flag" },
    );
    for (const name of plan.drop) headers.delete(name);
    for (const [name, value] of Object.entries(plan.set)) headers.set(name, value);
    if (plan.sign) {
      const jwt = await sign(await keys(), { method: r.method, path: r.path, body }, d, screened);
      headers.set("X-Core-Safety-Attestation", jwt);
    }
    return plan.url;
  }
  async function handle(req: Request) {
    const url = new URL(req.url),
      path = url.pathname,
      method = req.method;
    const route = runBlasto("route", path, method);
    if (route === "status")
      return Response.json(o.bundleStatus ?? JSON.parse(runBlasto("payload", route)), {
        headers: { "cache-control": "no-store" },
      });
    if (route === "health") return Response.json(JSON.parse(runBlasto("payload", route)));
    if (route === "policy")
      return Response.json({
        ...policy,
        mode: o.mode ?? policyDefaults.mode,
        failMode: o.failMode ?? policyDefaults.failMode,
        borderlineAction: o.borderlineAction ?? policy.borderlineAction,
        backend: o.backend?.name ?? policy.local,
      });
    if (route === "keys") return Response.json(await jwks((await keys()).publicKey));
    const base = runBlasto(
      "origin",
      JSON.stringify([
        route,
        o.openai ?? "",
        o.anthropic ?? "",
        o.core ?? "",
        o.service ? url.origin : "",
      ]),
    );
    const plan = ask<Plan>(
      "plan",
      [
        route,
        path,
        method,
        req.headers.has("content-encoding") ? req.headers.get("content-encoding") || "none" : "",
        req.headers.get("upgrade") ?? "",
        req.headers.get("x-core-safety-block-mode") ?? "",
        base,
        flag(o.egress !== false),
        flag((req.headers.get("authorization") ?? "").trim() !== ""),
      ],
      planned,
    );
    const stop = () => new Response(plan.message, { status: plan.stop });
    if (plan.stop === 415) return stop();
    const limit = o.maxBytes ?? limits.upload;
    const bytes = await read(req.body, limit);
    if (plan.stop) return stop();
    if (route === "moderate") return moderate(path, new TextDecoder().decode(bytes), check);
    const headers = strip(req.headers);
    const mime = headers.get("content-type") ?? "";
    let result: Outcome = passed();
    let screened = !plan.skip;
    if (!plan.skip) {
      const exempt = frontier(route, headers, new TextDecoder().decode(bytes));
      screened = !exempt;
      const [raw, ...additional] = uploadReadings(bytes, mime, limit);
      const files: Uint8Array[] = [];
      if (mime.toLowerCase().startsWith("multipart/form-data")) {
        const form = await new Response(bytes, { headers: { "content-type": mime } }).formData();
        for (const entry of form.values())
          if (typeof entry !== "string") files.push(new Uint8Array(await entry.arrayBuffer()));
      }
      const doc = unpack(raw);
      const extra = [...additional, ...url.searchParams.values()];
      const readings = [...doc.readings, ...extra];
      const kind = direction([raw, ...readings].join("\n"), plan.report);
      const d = await check({
        text: raw,
        readings,
        turnTexts: [...doc.turnTexts, ...extra],
        attachments: doc.attachments,
        bytes,
        files,
        id: plan.id ?? undefined,
        route: plan.route,
        direction: kind,
        caller: plan.caller,
        machine: plan.machine,
        frontier: exempt,
        untrusted: yes(runBlasto("untrusted", mime, flag(traits(path).has("file")))),
      });
      if (!d.allowed) {
        const denial = ask<{ style: string; pause: boolean }>(
          "denial",
          [
            flag(plan.provider),
            flag(plan.http),
            flag(wantsStream(raw)),
            flag(plan.report),
            flag(kind === "tool"),
          ],
          { style: "text", pause: "flag" },
        );
        // Refuse the request even if the pause fails or takes too long.
        if (denial.pause && o.killSwitch)
          await deadline(o.killSwitch(d.decision_id), limits.classifier).catch(() => {});
        return refused(d, oneOf(denial.style, "http", "json", "stream"), path);
      }
      result = d;
    }
    const target = path + url.search;
    const endpoint = await forward(
      headers,
      { kind: route, upgrade: plan.upgrade, base, method, path: target },
      bytes,
      result,
      screened,
    );
    const outgoing = new Request(endpoint, {
      method,
      headers,
      body: bytes.length ? bytes : undefined,
      redirect: "manual",
      signal: req.signal,
    });
    const res =
      !plan.provider && o.service ? await o.service.fetch(outgoing) : await fetch(outgoing);
    if (!res.body || !plan.reply) return res;
    if (yes(runBlasto("streamed", res.headers.get("content-type") ?? "")))
      return screenStream(res, path, check);
    const data = await read(res.body, limit),
      raw = new TextDecoder().decode(data);
    const d = await check({
      text: raw,
      ...unpack(raw),
      bytes: data,
      direction: direction(raw, true),
      route: plan.route,
      frontier: frontier(route, headers, raw, true),
    });
    if (!d.allowed) return refused(d, plan.provider && !plan.http ? "json" : "http", path);
    const h = new Headers(res.headers);
    h.delete("content-length");
    h.delete("content-encoding");
    return new Response(data, { status: res.status, headers: h });
  }
  return {
    async upgrade(req: Request) {
      const h = strip(req.headers),
        url = new URL(req.url),
        path = url.pathname + url.search;
      const r = { kind: "upgrade", upgrade: true, base: o.core ?? "", method: req.method, path };
      const target = await forward(h, r, new Uint8Array(), passed(), false);
      return { url: target, headers: h };
    },
    async fetch(req: Request) {
      try {
        return await handle(req);
      } catch (e) {
        return e instanceof Oversize
          ? new Response("Payload too large", { status: 413 })
          : unavailable();
      }
    },
  };
}
function wantsStream(raw: string) {
  try {
    return JSON.parse(raw)?.stream === true;
  } catch {
    return false;
  }
}
