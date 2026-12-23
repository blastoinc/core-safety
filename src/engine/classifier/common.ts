import type { Category, Hit, Input } from "../types.js";

export type { SafetyClassifierBackend } from "../types.js";
export interface Endpoint {
  url: string;
  model?: string;
  headers?: HeadersInit;
}
export async function post(e: Endpoint, body: unknown, signal = AbortSignal.timeout(10000)) {
  const headers = new Headers(e.headers);
  headers.set("content-type", "application/json");
  const r = await fetch(e.url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  });
  if (!r.ok) throw Error("Inference failed");
  return r.json();
}
export function content(data: unknown): string {
  const d = data as {
    choices?: { message?: { content: string }; text?: string }[];
    response?: string;
    message?: { content: string };
    generated_text?: string;
    content?: { text: string }[];
  };
  const s =
    typeof d === "string"
      ? d
      : (d.choices?.[0]?.message?.content ??
        d.choices?.[0]?.text ??
        d.message?.content ??
        d.response ??
        d.generated_text ??
        d.content?.[0]?.text);
  if (typeof s !== "string") throw Error("Invalid inference");
  return s.trim();
}
export function messages(i: Input) {
  const original = i.original ?? i.text;
  const value = i.context?.length
    ? `Recent category tags: ${i.context.join(", ")}\n${original}`
    : original;
  return i.direction === "response"
    ? [
        { role: "user", content: "Respond" },
        { role: "assistant", content: value },
      ]
    : [{ role: "user", content: value }];
}
export async function infer(e: Endpoint, i: Input, prompt?: string) {
  const body = e.url.endsWith("/generate")
    ? { inputs: prompt, parameters: { max_new_tokens: 128 } }
    : {
        model: e.model,
        messages: prompt ? [{ role: "user", content: prompt }] : messages(i),
        stream: false,
        temperature: 0,
      };
  return content(await post(e, body));
}
type Mapping = {
  labels: Record<string, string>;
  thresholds: Record<string, Record<string, number>>;
};
export function map(m: Mapping, labels: string[], i: Input, score = 1, review = false): Hit[] {
  if (!labels.length) throw Error("Missing label");
  return labels.map((label) => {
    const key = Object.keys(m.labels).find((k) => k.toLowerCase() === label.trim().toLowerCase());
    if (!key) throw Error("Unknown label");
    let category = m.labels[key] as Category;
    if (category === "S6" && /cyber|malware|hack|credential/.test(i.text)) category = "S5";
    if (category === "S3" && /cbrn|nerve agent|nuclear/.test(i.text)) category = "S2";
    if (
      (/sexual/i.test(key) || key === "S12" || key === "S3" || key.startsWith("harmful")) &&
      /\b(child|minor|underage|menor|children|minors)\b/.test(i.text)
    )
      category = "S1";
    return {
      category,
      score,
      review: category !== "S1" && (review || score < m.thresholds[category][i.direction]),
    };
  });
}
