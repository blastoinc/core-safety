import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const checks = [
  /\u2014/,
  /-----BEGIN (?:\w+ )?PRIVATE KEY-----/,
  /\b(?:gh[pousr]_|github_pat_|sk-|AKIA|xox[baprs]-)[\w-]{16,}/,
  /(?:password|api[_-]?key|secret|access_token)\s*[:=]\s*["'][^"'\s]{8,}/i,
  /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/,
  /blasto[._-](?:internal|private|admin|staging|corp)\b|\.internal\.blasto\./i,
];
for (const file of execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], {
  encoding: "utf8",
})
  .split("\0")
  .filter(Boolean)) {
  const content = readFileSync(file, "utf8");
  if (checks.some((re) => re.test(content)) || /\.(?:gguf|safetensors|pem|key)$/.test(file)) {
    console.error("Review restricted content in", file);
    process.exitCode = 1;
  }
}
