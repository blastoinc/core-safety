import { readFileSync } from "node:fs";

export default new WebAssembly.Module(
  readFileSync(new URL("../generated/blasto/program.wasm", import.meta.url)),
);
