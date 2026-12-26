import { runBlasto } from "../../blasto-runtime.js";
import { chunks, limits, oneOf, steps } from "../../host.js";

type Step = { used: number; text: string };
type PdfPart = { used: number; shows: boolean; joined: string; spaced: string };
export function uploadReadings(bytes: Uint8Array, mime = "", limit = limits.upload) {
  const raw = new TextDecoder().decode(bytes.subarray(0, limit));
  const answer = runBlasto("upload-kind", mime, raw.slice(0, 8).replaceAll("\0", " "));
  const kind = oneOf(answer, "text", "html", "pdf", "html pdf");
  let text = "";
  for (const chunk of chunks(raw)) text += runBlasto("printable", "", "", chunk);
  const readings = [text];
  if (kind.includes("html")) {
    let html = "";
    for (const step of steps<Step>("html", raw, { used: "count", text: "text" })) html += step.text;
    readings.push(html);
  }
  if (kind.includes("pdf")) {
    const shape = { used: "count", shows: "flag", joined: "text", spaced: "text" } as const;
    const parts = [...steps<PdfPart>("pdf", raw, shape)];
    if (parts.some((part) => part.shows))
      readings.push(
        parts.map((part) => part.joined).join(""),
        parts
          .map((part) => part.spaced)
          .filter(Boolean)
          .join(" "),
      );
  }
  return readings;
}
export function extract(bytes: Uint8Array, mime = "", limit = limits.upload) {
  return { text: uploadReadings(bytes, mime, limit).join("\n"), truncated: bytes.length > limit };
}
