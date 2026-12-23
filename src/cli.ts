#!/usr/bin/env node
import { server } from "./server.js";

const port = Number(process.env.PORT ?? 8787);
(await server(process.env)).listen(port, process.env.HOST ?? "localhost", () =>
  console.info("Core Safety listening on", port),
);
