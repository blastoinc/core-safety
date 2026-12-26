# How a request travels

Every Blasto Core deployment receives traffic through Core Safety in the default `enforce` mode. The entry points in src/worker.ts and src/server.ts use createApp(config).fetch(request). The handler serves moderation locally, selects a provider by path prefix or forwards to the configured Core destination. Fast routes skip inference. Core requests receive a signature after the decision.

The modules in `blasto/` make every decision. The TypeScript host reads requests, calls models and services, stores state and signs. It sends long text to the program in chunks and checks the form of each structured answer before use. If the program cannot run or an answer has an unexpected form, content requests get a 503 reply. A gateway that cannot start because of a wrong setting also answers 503.

1. Normalize each reading of the input independently. Inspect the original and transformed text, including file contents. Combine the results of the rules and any signed rulepack across readings. Check optional licensed matches and update conversation history at most once. A decisive S1 through S4 result stops classification.
2. Skip the classifier or ensemble if the screened text is empty or contains only whitespace, punctuation or JSON delimiters. Authenticated worker telemetry on heartbeat, complete, checkpoint and secrets routes also skips the model. Otherwise, classify the text and map provider labels and scores to local categories. Rules remain in force. Requests and job replies for a clearly named [frontier model](front-door-core.md#frontier-models) run only the S1 rule and configured hash checks.
3. For uncertain hits only, optionally ask one or two judges. Discard free-form output after validation. Apply mode and review policy, then record a redacted decision.

Replies from providers and job reads enter the same engine. No model training takes place. The application still controls authentication, permissions and execution. A gateway cannot inspect later downloads, encrypted attachments or WebSocket frames. Check content where it becomes available.
