# How a request travels

Every Blasto Core deployment receives traffic through Core Safety in the default `enforce` mode. The entry points in src/worker.ts and src/server.ts use createApp(config).fetch(request). The handler serves moderation locally, selects a provider by path prefix or forwards to the configured Core destination. Fast routes skip inference. Core requests receive a signature after the decision.

1. Normalize the input and inspect both the original and transformed text. Check optional licensed matches and recent category tags. A decisive S1 through S4 result stops classification.
2. Skip the classifier or ensemble if the screened text is empty or contains only whitespace, punctuation or JSON delimiters. Otherwise, classify the text and map provider labels and scores to local categories. Rules remain in force.
3. For uncertain hits only, optionally ask one or two judges. Discard free-form output after validation. Apply mode and review policy, then record a redacted decision.

Replies from providers and job reads enter the same engine. No model training takes place. The application still controls authentication, permissions and execution. A gateway cannot inspect later downloads, encrypted attachments or WebSocket frames. Check content where it becomes available.
