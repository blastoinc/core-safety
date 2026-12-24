import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const local = "/tmp/blasto-worker-port-compiler/target/release/blasto";
const compiler = process.env.BLASTO_BIN || (existsSync(local) ? local : "blasto");
const entry = "blasto/main.blasto";
const options = {
  cwd: new URL("../", import.meta.url),
  stdio: "inherit",
  env: {
    ...process.env,
    PATH: [join(homedir(), ".cargo", "bin"), process.env.PATH].join(delimiter),
  },
};
if (process.argv.includes("--test-only")) {
  execFileSync(compiler, ["test", entry], options);
} else {
  mkdirSync(new URL("generated/blasto/", options.cwd), { recursive: true });
  execFileSync(
    compiler,
    [
      "build",
      entry,
      "--target",
      "wasm32-wasip1",
      "--release",
      "-o",
      "generated/blasto/program.wasm",
    ],
    options,
  );
}
