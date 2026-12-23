export const maxBytes = 10 * 1024 * 1024;

// Recognize uncompressed PDF literal strings, including adjacent TJ fragments.
function literalText(raw: string) {
  const strings: string[] = [];
  for (const match of raw.matchAll(/\(((?:[^()\\]|\\.){1,8192})\)/g)) {
    strings.push(
      match[1].replace(/\\([0-7]{1,3}|.)/g, (_, s: string) =>
        /^[0-7]/.test(s) ? String.fromCharCode(parseInt(s, 8)) : s,
      ),
    );
  }
  return `${strings.join("")}\n${strings.join(" ")}`;
}
export function extract(bytes: Uint8Array, mime = "", limit = maxBytes) {
  const raw = new TextDecoder().decode(bytes.subarray(0, limit));
  // biome-ignore lint/suspicious/noControlCharactersInRegex: separate binary stream runs
  let text = raw.replace(/[\x00-\x08\x0e-\x1f]/g, " ");
  if (mime.includes("html")) text += `\n${raw.replace(/<[^>]{0,512}>/g, "")}`;
  if ((mime.includes("pdf") || raw.startsWith("%PDF")) && /\bT[Jj]\b/.test(raw))
    text += `\n${literalText(raw)}`;
  return { text, truncated: bytes.length > limit };
}
