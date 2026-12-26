import { runBlasto } from "../blasto-runtime.js";
import type { Decision, engine } from "../engine/combine/decision.js";
import type { Direction } from "../engine/types.js";
import { ask, flag, json, list, oneOf, parse, steps, traits } from "../host.js";

type Flat = { used: number; text: string; inside: boolean };
// Join every value in a JSON document and drop the keys.
export function flatten(x: unknown, op: "flatten" | "fields" = "flatten") {
  let text = "";
  const shape = { used: "count", text: "text", inside: "flag" } as const;
  const doc = x === undefined ? "" : json(x);
  for (const step of steps<Flat>(op, doc, shape, (last) => flag(last?.inside))) text += step.text;
  return text;
}
const fields = ask<{ keys: string[]; types: string[]; ids: string[] }>("document-fields", [], {
  keys: "list",
  types: "list",
  ids: "list",
});

// Read arbitrary JSON once for the document and collect only the subtrees
// identified as attachments by Blasto. Keep the original document intact.
export function documentReadings(value: unknown) {
  const files: unknown[] = [];
  function visit(item: unknown) {
    if (!item || typeof item !== "object") return;
    if (Array.isArray(item)) {
      for (const child of item) visit(child);
    } else if (
      "type" in item &&
      typeof item.type === "string" &&
      fields.types.includes(item.type.toLowerCase())
    ) {
      files.push(item);
    } else {
      for (const [key, child] of Object.entries(item)) {
        if (fields.keys.includes(key.toLowerCase())) files.push(child);
        else visit(child);
      }
    }
  }
  visit(value);
  const projection = flatten(value, "fields");
  let turn = projection;
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const all = Object.entries(value);
    const content = all.filter(([key]) => !fields.ids.includes(key.toLowerCase()));
    if (content.length !== all.length) turn = flatten(Object.fromEntries(content), "fields");
  }
  return {
    readings: [projection],
    turnTexts: [turn],
    attachments: files.length ? [json(files), flatten(files, "fields")] : [],
  };
}
const directions = ["request", "response", "tool"] as const;
export const direction = (text: string, response = false): Direction =>
  oneOf(runBlasto("direction", flag(traits(text).has("tool")), flag(response)), ...directions);
type Notice = Pick<Decision, "decision_id" | "category" | "reason" | "safe_response">;
// Blasto writes each refusal, including its status and content type.
export function refuse(d: Notice, style: "http" | "json" | "stream" | "stop", path = "") {
  return ask<{ status: number; type: string; body: string }>(
    "refusal",
    [style, path, Math.floor(Date.now() / 1000)],
    { status: "count", type: "text", body: "text" },
    JSON.stringify({
      id: d.decision_id,
      category: d.category,
      reason: d.reason,
      support: d.safe_response ?? "",
    }),
  );
}
export function refused(d: Notice, style: "http" | "json" | "stream", path = "") {
  const { status, type, body } = refuse(d, style, path);
  const headers = new Headers({ "content-type": type });
  if (style === "stream") headers.set("cache-control", "no-store");
  return new Response(body, { status, headers });
}
export async function moderate(path: string, raw: string, check: ReturnType<typeof engine>) {
  let data: Record<string, unknown> = {},
    facts = "";
  let items: unknown[] = [];
  try {
    data = JSON.parse(raw);
    items = Array.isArray(data?.input) ? data.input : [data?.input];
    facts = JSON.stringify({
      object: Boolean(data && typeof data === "object"),
      count: items.length,
      strings: items.every((item) => typeof item === "string"),
    });
  } catch {
    // Blasto rejects a body without facts.
  }
  const validation = runBlasto("validate", path, facts);
  if (validation !== "ok") return new Response(validation, { status: 400 });
  if (path === "/v1/moderations") {
    const results: string[] = [];
    for (const text of items as string[]) {
      const { layers, ...d } = await check({ text, direction: "request", route: path });
      const categories = JSON.stringify(d.categories);
      const result = runBlasto("moderation-result", d.proposed, categories, json(d));
      parse<{ flagged: boolean }>(result, { flagged: "flag" });
      results.push(result);
    }
    const model = data.model === undefined ? "" : json(data.model);
    const answer = runBlasto("moderation-reply", crypto.randomUUID(), model, list(results));
    const body = parse<{ id: string }>(answer, { id: "text" });
    if (!("results" in body && Array.isArray(body.results) && body.results.length === items.length))
      throw Error("Unexpected Blasto answer");
    return Response.json(body);
  }
  const { conversation_id: id } = data;
  const plan = ask<{ direction: string; id: string | null; untrusted: boolean }>(
    "moderation",
    [
      flag(traits(raw).has("tool")),
      typeof data.direction === "string" ? data.direction : "",
      flag(data.response),
      typeof id === "string" ? JSON.stringify(id) : "",
      flag(data.untrusted),
    ],
    { direction: "text", id: "text?", untrusted: "flag" },
  );
  const { layers, ...d } = await check({
    text: raw,
    ...documentReadings(data),
    direction: oneOf(plan.direction, ...directions),
    route: path,
    id: plan.id ?? undefined,
    untrusted: plan.untrusted,
  });
  return Response.json(path === "/v1/evaluate" ? { ...d, layers } : d);
}
