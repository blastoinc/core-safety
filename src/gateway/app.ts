import policy from "../../policies/default-policy.json" with { type: "json" };
import { blocked, direction, flatten, moderate } from "../api/moderation.js";
import { generateKeys, jwks, sign, strip } from "../engine/attestation/ed25519.js";
import { type Decision, engine, type Options } from "../engine/combine/decision.js";
import { extract, maxBytes } from "../engine/prefilter/upload-extractor.js";
import { refusal, screenStream, streamRefusal } from "../proxy/provider.js";

interface BundleInfo {
  loaded: boolean;
  version: string | null;
  last_verified_at: string | null;
  source: string | null;
}
const missing = { loaded: false, version: null, last_verified_at: null, source: null };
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
  if (
    /^\/(auth(?:\/|$)|\.well-known\/(openid-configuration|jwks\.json)$|(?:authorize|token|userinfo|introspect|revoke|logout)$)/.test(
      path,
    )
  )
    return true;
  if (/^\/api\/(?:trust|config)(?:\/|$)/.test(path))
    return ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"].includes(method);
  if (method === "POST") return /^\/api\/nodes\/(register|[^/]+\/claim)$/.test(path);
  return (
    ["GET", "HEAD", "OPTIONS"].includes(method) &&
    (/^\/$|^\/api\/(health|status|capabilities|events|browser\/sessions\/[^/]+\/stream)$/.test(
      path,
    ) ||
      (!path.startsWith("/api/") &&
        /\.(?:js|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf)$/.test(path)))
  );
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
  try {
    return `${flatten(JSON.parse(raw))}\n${raw}`;
  } catch {
    return raw;
  }
}
export function createApp(o: Config = {}) {
  const check = engine(o),
    limit = o.maxBytes ?? maxBytes;
  let pair: Promise<CryptoKeyPair> | undefined;
  const keys = () => (pair ??= o.keys ? Promise.resolve(o.keys) : generateKeys());
  async function handle(req: Request) {
    const url = new URL(req.url),
      path = url.pathname,
      method = req.method,
      headers = strip(req.headers);
    const target = path + url.search;
    if (method === "GET") {
      if (path === "/v1/bundles/status")
        return Response.json(
          o.bundleStatus ?? {
            hash_index: { ...missing, provider: null, hash_count: 0 },
            rulepack: { ...missing, rule_count: 0, helpline_count: 0 },
            offline_ready: false,
          },
          { headers: { "cache-control": "no-store" } },
        );
      if (path === "/health") return Response.json({ ok: true });
      if (path === "/v1/policy")
        return Response.json({
          ...policy,
          mode: o.mode ?? policy.mode,
          failMode: o.failMode ?? policy.failMode,
          borderlineAction: o.borderlineAction ?? policy.borderlineAction,
          backend: o.backend?.name ?? policy.local,
        });
      if (path === "/.well-known/core-safety-keys.json")
        return Response.json(await jwks((await keys()).publicKey));
    }
    if (req.headers.has("content-encoding") && req.headers.get("content-encoding") !== "identity")
      return new Response("Unsupported encoding", { status: 415 });
    const bytes = await read(req.body, limit);
    const mime = headers.get("content-type") ?? "";
    if (method === "POST" && ["/v1/moderate", "/v1/evaluate", "/v1/moderations"].includes(path))
      return moderate(path, new TextDecoder().decode(bytes), check);
    const provider = path.startsWith("/openai/v1/")
      ? "openai"
      : path.startsWith("/anthropic/v1/")
        ? "anthropic"
        : null;
    const base = provider
      ? (o[provider] ?? `https://api.${provider}.com`)
      : (o.core ?? (o.service ? url.origin : null));
    if (!base) return new Response("No upstream configured", { status: 503 });
    const upgrade = method === "GET" && headers.get("upgrade")?.toLowerCase() === "websocket";
    const skip = provider ? path === "/openai/v1/embeddings" : fast(path, method) || upgrade;
    const http = req.headers.get("x-core-safety-block-mode") === "http403";
    const deny = (d: Decision) => (provider ? refusal(d, path, http) : blocked(d));
    const report = /^\/api\/nodes\/[^/]+\/(heartbeat|complete)$/.test(path);
    const job = /^\/api\/jobs\/([^/]+)/.exec(path)?.[1];
    let result: Decision | undefined;
    if (!skip) {
      const raw = extract(bytes, mime, limit).text;
      const files: Uint8Array[] = [];
      if (mime.toLowerCase().startsWith("multipart/form-data")) {
        const form = await new Response(bytes, { headers: { "content-type": mime } }).formData();
        for (const entry of form.values())
          if (typeof entry !== "string") files.push(new Uint8Array(await entry.arrayBuffer()));
      }
      const text = `${unpack(raw)}\n${decodeQuery(url)}`;
      const d = await check({
        text,
        bytes,
        files,
        id: job ? `job:${job}` : undefined,
        route: provider ?? (report ? "report" : job ? "job" : "core"),
        direction: direction(text) === "tool" ? "tool" : report ? "response" : "request",
        caller: report
          ? "worker"
          : /schedules/.test(path)
            ? "schedule"
            : /bots|agents|connectors/.test(path)
              ? "bot"
              : "human",
        untrusted:
          /upload|attachment|file/i.test(path + raw) || /multipart|pdf|octet-stream/.test(mime),
      });
      if (!d.allowed) {
        if (provider && !http) {
          let stream = false;
          try {
            stream = JSON.parse(raw)?.stream === true;
          } catch {}
          if (stream) return streamRefusal(d, path);
        }
        if (report && direction(text) === "tool" && o.killSwitch)
          await o.killSwitch(d.decision_id).catch(() => {});
        return deny(d);
      }
      result = d;
    }
    headers.delete("host");
    if (provider) {
      headers.delete("cookie");
      headers.delete("proxy-authorization");
    }
    headers.delete("content-length");
    headers.set("accept-encoding", "identity");
    if (!upgrade) {
      headers.delete("connection");
      headers.delete("transfer-encoding");
    }
    if (!provider) {
      const d = result ?? { decision: "allow", decision_id: crypto.randomUUID(), categories: [] };
      headers.set("X-Core-Safety-Decision", d.decision);
      headers.set("X-Core-Safety-Categories", d.categories.join(","));
      headers.set("X-Core-Safety-Id", d.decision_id);
      headers.set(
        "X-Core-Safety-Attestation",
        await sign(await keys(), { method, path: target, body: bytes }, d, !skip),
      );
    }
    const endpoint =
      base.replace(/\/$/, "") + (provider ? target.slice(provider.length + 1) : target);
    const outgoing = new Request(endpoint, {
      method,
      headers,
      body: bytes.length ? bytes : undefined,
      redirect: "manual",
      signal: req.signal,
    });
    const res = !provider && o.service ? await o.service.fetch(outgoing) : await fetch(outgoing);
    if (skip || !res.body || (!provider && !(job && method === "GET" && o.egress !== false)))
      return res;
    if (res.headers.get("content-type")?.includes("text/event-stream"))
      return screenStream(res, path, check);
    const data = await read(res.body, limit),
      raw = new TextDecoder().decode(data);
    const d = await check({
      text: unpack(raw),
      bytes: data,
      direction: direction(raw) === "tool" ? "tool" : "response",
      route: provider ?? "job",
    });
    if (!d.allowed) return deny(d);
    const h = new Headers(res.headers);
    h.delete("content-length");
    h.delete("content-encoding");
    return new Response(data, { status: res.status, headers: h });
  }
  return {
    async upgrade(req: Request) {
      const h = strip(req.headers);
      h.delete("host");
      const d = { decision: "allow", decision_id: crypto.randomUUID(), categories: [] };
      const u = new URL(req.url);
      h.set("X-Core-Safety-Id", d.decision_id);
      h.set("X-Core-Safety-Decision", "allow");
      h.set("X-Core-Safety-Categories", "");
      h.set(
        "X-Core-Safety-Attestation",
        await sign(
          await keys(),
          { method: req.method, path: u.pathname + u.search, body: new Uint8Array() },
          d,
          false,
        ),
      );
      return h;
    },
    async fetch(req: Request) {
      try {
        return await handle(req);
      } catch (e) {
        return e instanceof Oversize
          ? new Response("Payload too large", { status: 413 })
          : Response.json(
              { error: "Safety check or upstream unavailable, please try again" },
              { status: 503 },
            );
      }
    },
  };
}
function decodeQuery(url: URL) {
  return [...url.searchParams.values()].join(" ");
}
