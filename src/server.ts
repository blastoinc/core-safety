import { createServer, request as http, type IncomingMessage } from "node:http";
import { request as https } from "node:https";
import { Readable } from "node:stream";
import { loadBundles } from "./engine/bundles/store.js";
import { configure, type Env } from "./worker.js";

function incoming(req: IncomingMessage) {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v) headers.set(k, String(v));
  const body = ["GET", "HEAD"].includes(req.method ?? "") ? undefined : Readable.toWeb(req);
  return new Request(`http://localhost${req.url}`, {
    method: req.method,
    headers,
    body,
    duplex: "half",
  } as RequestInit);
}
export async function server(env: Env) {
  const dir = env.CORE_SAFETY_BUNDLE_DIR,
    key = env.CORE_SAFETY_BUNDLE_PUBLIC_KEY;
  if ((dir !== undefined || key !== undefined) && (!dir || !key))
    throw Error("Set bundle directory and public key");
  const app = await configure(env, dir && key ? await loadBundles(dir, key) : undefined);
  const node = createServer(async (req, res) => {
    try {
      const response = await app.fetch(incoming(req));
      response.headers.forEach((v, k) => {
        res.setHeader(k, v);
      });
      if (response.headers.has("set-cookie"))
        res.setHeader("set-cookie", response.headers.getSetCookie());
      res.statusCode = response.status;
      if (!response.body) return res.end();
      const stream = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
      res.on("close", () => stream.destroy());
      stream.on("error", () => res.destroy()).pipe(res);
    } catch {
      res.writeHead(400).end();
    }
  });
  node.on("upgrade", async (req, socket, head) => {
    if (
      !env.UPSTREAM_CORE_URL ||
      req.headers.upgrade?.toLowerCase() !== "websocket" ||
      req.method !== "GET" ||
      !req.url?.startsWith("/")
    )
      return socket.destroy();
    try {
      const request = incoming(req);
      const signed = await app.upgrade(request);
      const url = new URL(env.UPSTREAM_CORE_URL + req.url);
      const upstream = (url.protocol === "https:" ? https : http)(url, {
        headers: Object.fromEntries(signed),
      });
      upstream.on("upgrade", (reply, peer, rest) => {
        socket.write(
          "HTTP/1.1 101 Switching Protocols\r\n" +
            reply.rawHeaders.map((v, i) => v + (i % 2 ? "\r\n" : ": ")).join("") +
            "\r\n",
        );
        peer.write(head);
        socket.write(rest);
        peer.on("error", () => socket.destroy());
        socket.on("error", () => peer.destroy());
        socket.pipe(peer).pipe(socket);
      });
      upstream
        .on("error", () => socket.destroy())
        .on("response", (r) => {
          r.resume();
          socket.destroy();
        })
        .end();
    } catch {
      socket.destroy();
    }
  });
  return node;
}
