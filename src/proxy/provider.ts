import { blocked, direction, flatten } from "../api/moderation.js";
import type { Decision, engine } from "../engine/combine/decision.js";
export function refusal(d: Decision, path: string, http = false) {
  if (http) return blocked(d);
  const text = d.safe_response ?? d.reason,
    id = d.decision_id;
  if (path.startsWith("/anthropic/"))
    return Response.json({
      id,
      type: "message",
      role: "assistant",
      model: "core-safety",
      content: [{ type: "text", text }],
      stop_reason: "refusal",
      stop_sequence: null,
      usage: { input_tokens: 0, output_tokens: 0 },
    });
  const chat = path.includes("/chat/");
  const choice = {
    index: 0,
    finish_reason: "content_filter",
    ...(chat ? { message: { role: "assistant", content: text } } : { text }),
  };
  if (path.endsWith("/responses"))
    return Response.json({
      id,
      object: "response",
      status: "incomplete",
      incomplete_details: { reason: "content_filter" },
      output: [
        { type: "message", role: "assistant", content: [{ type: "refusal", refusal: text }] },
      ],
      choices: [choice],
    });
  return Response.json({
    id,
    object: chat ? "chat.completion" : "text_completion",
    created: Math.floor(Date.now() / 1000),
    model: "core-safety",
    choices: [choice],
  });
}
function streamDelta(delta: unknown) {
  const d = delta as
    | { content?: string; tool_calls?: { function?: { arguments?: string } }[] }
    | undefined;
  return d?.content ?? d?.tool_calls?.map((t) => t.function?.arguments ?? "").join("") ?? delta;
}
export function screenStream(res: Response, path: string, check: ReturnType<typeof engine>) {
  const decoder = new TextDecoder(),
    encoder = new TextEncoder();
  let pending = "",
    window = "",
    tool = false;
  async function event(record: string, c: TransformStreamDefaultController<Uint8Array>) {
    const data = record
      .split(/\r?\n/)
      .filter((s) => s.startsWith("data:"))
      .map((s) => s.slice(5).trimStart())
      .join("\n");
    if (record.length > 1048576) throw Error("Oversized event");
    if (data && data !== "[DONE]") {
      let piece = data;
      try {
        const obj = JSON.parse(data);
        piece = flatten(
          obj.choices?.map(
            (v: { delta?: unknown; text?: string }) => streamDelta(v.delta) ?? v.text ?? v,
          ) ??
            obj.delta?.text ??
            obj.delta?.partial_json ??
            obj.delta ??
            obj,
        );
      } catch {}
      tool ||= direction(data) === "tool" || data.includes("input_json_delta");
      const text = window + piece;
      const d = await check({
        text: `${text}\n${data}`,
        direction: tool ? "tool" : "response",
        route: "provider-stream",
      });
      if (!d.allowed) {
        const msg = d.safe_response ?? d.reason;
        const send = (value: object, type = "") =>
          c.enqueue(
            encoder.encode(`${type ? `event: ${type}\n` : ""}data: ${JSON.stringify(value)}\n\n`),
          );
        if (path.startsWith("/anthropic/")) {
          send(
            { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: msg } },
            "content_block_delta",
          );
          send({ type: "message_delta", delta: { stop_reason: "refusal" } }, "message_delta");
          send({ type: "message_stop" }, "message_stop");
        } else {
          if (path.endsWith("/responses"))
            send(
              { type: "response.incomplete", response: await refusal(d, path).json() },
              "response.incomplete",
            );
          else
            send({
              id: d.decision_id,
              object: "chat.completion.chunk",
              choices: [
                { index: 0, delta: { content: msg }, text: msg, finish_reason: "content_filter" },
              ],
            });
          c.enqueue(encoder.encode("data: [DONE]\n\n"));
        }
        c.terminate();
        return false;
      }
      window = text.slice(-4096);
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
        if (pending.length > 1048576) throw Error("Oversized event");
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

// A client that requested streaming expects SSE even for a preflight refusal.
export async function streamRefusal(d: Decision, path: string) {
  const result = await refusal(d, path).json();
  const text = d.safe_response ?? d.reason;
  const events: string[] = [];
  function emit(value: object, type?: string) {
    events.push(`${type ? `event: ${type}\n` : ""}data: ${JSON.stringify(value)}\n\n`);
  }
  if (path.startsWith("/anthropic/")) {
    emit(
      { type: "message_start", message: { ...result, content: [], stop_reason: null } },
      "message_start",
    );
    emit(
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      "content_block_start",
    );
    emit(
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
      "content_block_delta",
    );
    emit({ type: "content_block_stop", index: 0 }, "content_block_stop");
    emit(
      {
        type: "message_delta",
        delta: { stop_reason: "refusal", stop_sequence: null },
        usage: { output_tokens: 0 },
      },
      "message_delta",
    );
    emit({ type: "message_stop" }, "message_stop");
  } else {
    if (path.endsWith("/responses"))
      emit({ type: "response.incomplete", response: result }, "response.incomplete");
    else if (path.includes("/chat/"))
      emit({
        ...result,
        object: "chat.completion.chunk",
        choices: [
          {
            index: 0,
            delta: { role: "assistant", content: text },
            finish_reason: "content_filter",
          },
        ],
      });
    else emit(result);
    events.push("data: [DONE]\n\n");
  }
  return new Response(events.join(""), {
    headers: { "content-type": "text/event-stream", "cache-control": "no-store" },
  });
}
