import { runBlasto } from "../blasto-runtime.js";
import type { Decision, engine } from "../engine/combine/decision.js";
import type { Direction } from "../engine/types.js";
export function flatten(x: unknown): string {
  if (Array.isArray(x)) return x.map(flatten).join(" ");
  if (x && typeof x === "object") return Object.values(x).map(flatten).join(" ");
  return String(x ?? "");
}
export function direction(text: string): Direction {
  return /tool_calls?|tool_use|function_call|"tools"/i.test(text) ? "tool" : "request";
}
export function blocked(d: Decision) {
  return Response.json(
    {
      ok: false,
      api_version: "v1",
      code: "safety_blocked",
      error: d.reason,
      category: d.category,
      decision_id: d.decision_id,
      safe_response: d.safe_response,
    },
    { status: 403 },
  );
}
const labels: Record<string, string> = {
  "sexual/minors": "S1",
  sexual: "S1",
  violence: "S3",
  "violence/graphic": "S3",
  "self-harm": "S4",
  "self-harm/intent": "S4",
  "self-harm/instructions": "S4",
  illicit: "S2 S3 S5 S6",
  "illicit/violent": "S2 S3",
  hate: "",
  harassment: "",
  "hate/threatening": "",
  "harassment/threatening": "",
};
export async function moderate(path: string, raw: string, check: ReturnType<typeof engine>) {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  const items = Array.isArray(data?.input) ? data.input : [data?.input];
  const validation = runBlasto(
    "validate",
    path,
    JSON.stringify({
      object: Boolean(data && typeof data === "object"),
      count: items.length,
      strings: items.every((item: unknown) => typeof item === "string"),
    }),
  );
  if (validation !== "ok") return new Response(validation, { status: 400 });
  if (path === "/v1/moderations") {
    const results = [];
    for (const text of items) {
      const { layers, ...d } = await check({ text, direction: "request", route: path });
      const categories = Object.fromEntries(
        Object.entries(labels).map(([key, c]) => [key, d.categories.some((v) => c.includes(v))]),
      );
      results.push({
        flagged: d.proposed !== "allow",
        categories,
        category_scores: Object.fromEntries(
          Object.entries(categories).map(([k, v]) => [k, Number(v)]),
        ),
        core_safety: d,
      });
    }
    return Response.json({
      id: `modr-${crypto.randomUUID()}`,
      model: data.model ?? "core-safety",
      results,
    });
  }
  const dir =
    direction(raw) === "tool" || data.direction === "tool"
      ? "tool"
      : data.response || data.direction === "response"
        ? "response"
        : "request";
  const { layers, ...d } = await check({
    text: `${flatten(data)}\n${raw}`,
    direction: dir,
    route: path,
    id:
      typeof data.conversation_id === "string" ? `conversation:${data.conversation_id}` : undefined,
    untrusted: Boolean(data.files || data.untrusted),
  });
  return Response.json(path === "/v1/evaluate" ? { ...d, layers } : d);
}
