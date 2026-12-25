import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const compiler = process.env.BLASTO_BIN || "blasto";
const entry = "blasto/main.blasto";
const output = "generated/blasto/program.wasm";
// CI checks the source and module pair without a Rust toolchain.
const manifest = "generated/blasto/SHA256SUMS";
const options = {
  cwd: new URL("../", import.meta.url),
  stdio: "inherit",
  env: {
    ...process.env,
    PATH: [join(homedir(), ".cargo", "bin"), process.env.PATH].join(delimiter),
  },
};

function checksums() {
  const sources = readdirSync(new URL("blasto/", options.cwd))
    .filter((name) => name.endsWith(".blasto"))
    .sort();
  return [...sources.map((name) => `blasto/${name}`), output]
    .map(
      (file) =>
        createHash("sha256")
          .update(readFileSync(new URL(file, options.cwd)))
          .digest("hex") +
        "  " +
        file +
        "\n",
    )
    .join("");
}

if (process.argv.includes("--check")) {
  if (readFileSync(new URL(manifest, options.cwd), "utf8") !== checksums()) {
    throw new Error("Blasto files changed. Run npm run build:blasto and commit generated/blasto.");
  }
} else if (process.argv.includes("--test-only")) {
  execFileSync(compiler, ["test", entry], options);
} else {
  mkdirSync(new URL("generated/blasto/", options.cwd), { recursive: true });
  execFileSync(
    compiler,
    ["build", entry, "--target", "wasm32-wasip1", "--release", "-o", output],
    options,
  );
  writeFileSync(new URL(manifest, options.cwd), checksums());
}
