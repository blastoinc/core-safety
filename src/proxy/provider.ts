import { refuse } from "../api/moderation.js";
import { runBlasto } from "../blasto-runtime.js";
import type { engine } from "../engine/combine/decision.js";
import type { Direction } from "../engine/types.js";
import { flag, json, limits, list, oneOf, parse, traits } from "../host.js";

type Step = { text: string; window: string; tool: boolean; direction: string };
const shape = { text: "text", window: "text", tool: "flag", direction: "text" } as const;
function canonical(data: string) {
  try {
    return json(JSON.parse(data));
  } catch {
    return "";
  }
}
export function screenStream(res: Response, path: string, check: ReturnType<typeof engine>) {
  const decoder = new TextDecoder(),
    encoder = new TextEncoder();
  let pending = "",
    window = "",
    tool = false;
  async function event(record: string, c: TransformStreamDefaultController<Uint8Array>) {
    if (record.length > limits.event) throw Error("Oversized event");
    const data = runBlasto("event-data", "", "", record);
    if (data) {
      const facts = [window, data, canonical(data), flag(tool), JSON.stringify([...traits(data)])];
      const next = parse<Step>(runBlasto("stream-step", "", "", list(facts)), shape);
      const d = await check({
        text: `${next.text}\n${data}`,
        direction: oneOf<Direction>(next.direction, "response", "tool"),
        route: "provider-stream",
      });
      if (!d.allowed) {
        c.enqueue(encoder.encode(refuse(d, "stop", path).body));
        c.terminate();
        return false;
      }
      ({ window, tool } = next);
    }
    c.enqueue(encoder.encode(`${record}\n\n`));
    return true;
  }
  const stream = res.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, c) {
        pending += decoder.decode(chunk, { stream: true });
        const records = pending.split(/\r?\n\r?\n/);
        pending = records.pop() ?? "";
        if (pending.length > limits.event) throw Error("Oversized event");
        for (const record of records) if (!(await event(record, c))) break;
      },
      async flush(c) {
        pending += decoder.decode();
        if (pending) await event(pending, c);
      },
    }),
  );
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(stream, { status: res.status, headers });
}
