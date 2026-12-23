import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(p, "utf8");
assert.match(read("LICENSE"), /Apache License\s+Version 2.0/);
for (const file of ["package.json", "sdk/typescript/package.json"])
  assert.equal(JSON.parse(read(file)).license, "Apache-2.0");
assert.match(read("sdk/python/pyproject.toml"), /license = .*Apache-2.0/);
for (const [name, license] of Object.entries({
  "Llama Guard 3 8B via Workers AI": "Llama 3.1 Community License",
  Qwen3Guard: "Apache-2.0",
  WildGuard: "Apache-2.0",
  ShieldGemma: "Gemma Terms of Use",
  "LLM Guard": "MIT",
})) {
  assert(read("NOTICE").includes(`${name}: ${license}`), name);
  console.log(name, license);
}
for (const [name, p] of Object.entries(JSON.parse(read("package-lock.json")).packages))
  if (name.startsWith("node_modules/") && !p.dev && !p.link)
    assert(["MIT", "ISC", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause"].includes(p.license), name);
