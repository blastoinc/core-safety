#!/usr/bin/env node
import { command } from "./engine/bundles/commands.js";
import { BundleError } from "./engine/bundles/index.js";
import { server } from "./server.js";

if (process.argv[2] && process.argv[2] !== "serve") {
  try {
    console.log(JSON.stringify(await command(process.argv.slice(2))));
  } catch (error) {
    console.error(
      error instanceof BundleError
        ? error.message
        : "Bundle command failed. Check feed access, files, public key and JSON format.",
    );
    process.exitCode = 1;
  }
} else {
  const port = Number(process.env.PORT ?? 8787);
  (await server(process.env)).listen(port, process.env.HOST ?? "localhost", () =>
    console.info("Core Safety listening on", port),
  );
}
