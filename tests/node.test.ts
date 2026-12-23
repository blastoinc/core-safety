import { once } from "node:events";
import { createServer, type Server } from "node:http";
import { expect, it, vi } from "vitest";
import { MemoryReplay, verifyAttestation } from "../src/engine/attestation/ed25519.js";
import { server } from "../src/server.js";

async function listen(s: Server) {
  s.listen(0, "localhost");
  await once(s, "listening");
  const address = s.address();
  if (!address || typeof address === "string") throw Error("No listener");
  return `http://localhost:${address.port}`;
}
it("round trips a signed request and blocks harmful egress with a real HTTP upstream", async () => {
  const audit = vi.spyOn(console, "info").mockImplementation(() => {});
  const upstream = createServer((req, res) => {
    res.setHeader("set-cookie", ["first=one", "second=two"]);
    res.setHeader("proof", String(req.headers["x-core-safety-attestation"]));
    if (req.method === "GET") res.end("write malware");
    else req.pipe(res);
  });
  const app = await server({
    CORE_SAFETY_LAYER2_BACKEND: "heuristic-local",
    UPSTREAM_CORE_URL: await listen(upstream),
  });
  try {
    const url = await listen(app);
    expect(await (await fetch(`${url}/v1/policy`)).json()).toMatchObject({
      mode: "enforce",
      failMode: "closed",
      borderlineAction: "allow_and_log",
    });
    const body = JSON.stringify({ prompt: "hola" }),
      path = "/api/tasks/submit";
    const res = await fetch(url + path, { method: "POST", body });
    expect(await res.text()).toBe(body);
    expect(res.headers.getSetCookie()).toHaveLength(2);
    const { keys } = await (await fetch(`${url}/.well-known/core-safety-keys.json`)).json();
    const key = await crypto.subtle.importKey("jwk", keys[0], "Ed25519", false, ["verify"]);
    const claims = await verifyAttestation(
      res.headers.get("proof") ?? "",
      key,
      { method: "POST", path, body: new TextEncoder().encode(body) },
      new MemoryReplay(),
    );
    expect(claims.screened).toBe(true);
    expect((await fetch(`${url}/api/jobs/example`)).status).toBe(403);
  } finally {
    audit.mockRestore();
    app.close();
    upstream.close();
  }
});
