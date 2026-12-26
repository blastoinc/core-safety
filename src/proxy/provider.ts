import { refuse } from "../api/moderation.js";
import { runBlasto } from "../blasto-runtime.js";
import type { engine } from "../engine/combine/decision.js";
import type { Direction } from "../engine/types.js";
import { flag, json, limits, list, oneOf, parse, traits } from "../host.js";

type Step = {
  text: string;
  window: string;
  tool: boolean;
  direction: string;
  metadata: string;
  prefix: boolean;
  hold: boolean;
};
const shape = {
  text: "text",
  window: "text",
  tool: "flag",
  direction: "text",
  metadata: "text",
  prefix: "flag",
  hold: "flag",
} as const;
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
  // Blasto determines when the current word needs context. Keep complete
  // wire records private until the corresponding check has passed.
  let held: Step | undefined;
  let records = "";
  const readings: string[] = [];
  async function release(c: TransformStreamDefaultController<Uint8Array>) {
    if (!held) return true;
    const d = await check({
      text: held.text,
      readings,
      direction: oneOf<Direction>(held.direction, "response", "tool"),
      route: "provider-stream",
    });
    if (!d.allowed) {
      c.enqueue(encoder.encode(refuse(d, "stop", path).body));
      c.terminate();
      return false;
    }
    c.enqueue(encoder.encode(records));
    ({ window, tool } = held);
    held = undefined;
    records = "";
    readings.length = 0;
    return true;
  }
  async function event(record: string, c: TransformStreamDefaultController<Uint8Array>) {
    if (record.length > limits.event) throw Error("Oversized event");
    const { data, end } = parse<{ data: string; end: boolean }>(
      runBlasto("event-data", "", "", record),
      {
        data: "text",
        end: "flag",
      },
    );
    if (data) {
      const context = held?.text ?? window;
      const facts = [
        context,
        data,
        canonical(data),
        flag(tool),
        JSON.stringify([...traits(data)]),
        readings.length,
      ];
      const next = parse<Step>(runBlasto("stream-step", "", "", list(facts)), shape);
      if (next.prefix) readings.push(context);
      readings.push(next.metadata);
      records += `${record}\n\n`;
      held = next;
      if (next.hold && records.length < limits.event) return true;
      return release(c);
    }
    if (held && !end) {
      records += `${record}\n\n`;
      return records.length < limits.event || release(c);
    }
    if (!(await release(c))) return false;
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
        if (pending && !(await event(pending, c))) return;
        await release(c);
      },
    }),
  );
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(stream, { status: res.status, headers });
}
