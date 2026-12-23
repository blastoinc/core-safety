# Application integration

Build the workspace with npm run build. Import CoreSafetyClient from @blastoinc/core-safety and pass the gateway origin. Await moderate(payload), evaluate(payload) or openaiModerations(input). Reject a false allowed value before invoking your application. For signed traffic see [verification](decisions-and-attestation.md).

Create provider clients with `openAI(client, options => new OpenAI(options))` or `anthropic(client, options => new Anthropic(options))`. Mount expressMiddleware(client) after parsing JSON, or honoMiddleware(client) before handlers. For Next.js call `nextMiddleware(client)(request, () => NextResponse.next())`. Scope middleware to content routes.

Install ./sdk/python with pip. CoreSafetyClient uses urllib. AsyncCoreSafetyClient provides the same moderate, evaluate and openai_moderations methods with await. Register `app.middleware("http")(fastapi_middleware(AsyncCoreSafetyClient()))` on a FastAPI app handling UTF-8 bodies. Catch transport failures and withhold the operation when checks fail.
