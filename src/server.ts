import { createServer, request as http, type IncomingMessage } from "node:http";
import { request as https } from "node:https";
import { Readable } from "node:stream";
import { runBlasto } from "./blasto-runtime.js";
import { loadBundles } from "./engine/bundles/store.js";
import { flag, list, yes } from "./host.js";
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
  const problem = runBlasto(
    "bundle-settings",
    list([flag(dir !== undefined), flag(key !== undefined), dir ?? "", key ?? ""]),
  );
  if (problem) throw Error(problem);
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
    try {
      const { headers, method = "", url: path = "" } = req;
      const facts = [flag(env.UPSTREAM_CORE_URL), headers.upgrade ?? "", method, path];
      if (!yes(runBlasto("socket", list(facts)))) return socket.destroy();
      const request = incoming(req);
      const signed = await app.upgrade(request);
      const url = new URL(signed.url);
      const upstream = (url.protocol === "https:" ? https : http)(url, {
        headers: Object.fromEntries(signed.headers),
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
