import { runBlasto } from "../../blasto-runtime.js";
import { items, json, limits, list, traits } from "../../host.js";
import type { Hit, SafetyClassifierBackend } from "../types.js";

export type { SafetyClassifierBackend } from "../types.js";
export interface Endpoint {
  url: string;
  model?: string;
  headers?: HeadersInit;
}
export async function post(e: Endpoint, body: string, ms = limits.classifier) {
  const signal = AbortSignal.timeout(ms);
  const headers = new Headers(e.headers);
  headers.set("content-type", "application/json");
  const r = await fetch(e.url, { method: "POST", headers, body, signal, redirect: "error" });
  if (!r.ok) throw Error("Inference failed");
  return r.json();
}
// Read the generated text from any supported reply shape.
export function content(data: unknown) {
  const text = runBlasto("reply-text", "", "", json(data));
  if (!text.startsWith("=")) throw Error("Invalid inference");
  return text.slice(1);
}
// Blasto writes each request body and reads each reply. This function only sends them.
export function guard(
  kind: string,
  name: string,
  table: object,
  send: (body: string) => Promise<unknown>,
  e?: Endpoint,
): SafetyClassifierBackend {
  const mapping = JSON.stringify(table);
  return {
    name,
    async classify(i) {
      const found = JSON.stringify([...traits(i.text)]);
      const context = JSON.stringify(i.context ?? []);
      const text = JSON.stringify(i.original ?? i.text).slice(1, -1);
      const labels = kind === "shieldgemma" ? items(runBlasto("guard-labels", mapping)) : [""];
      if (!labels.length) throw Error("Missing guard labels");
      const groups = await Promise.all(
        labels.map(async (label) => {
          const args = [kind, e?.url ?? "", e?.model ?? "", i.direction, context, label];
          const body = items(runBlasto("guard-body", list(args)));
          if (body.length !== 2) throw Error("Invalid request template");
          const reply = json(await send(body.join(text)));
          const hits = runBlasto(
            "guard-reply",
            list([kind, i.direction, found, label]),
            mapping,
            reply,
          );
          if (!hits) throw Error("Invalid guard reply");
          return items<Hit>(hits);
        }),
      );
      return groups.flat();
    },
  };
}
