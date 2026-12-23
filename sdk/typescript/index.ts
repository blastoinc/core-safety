import { verifyAttestation } from "../../src/engine/attestation/ed25519.js";

export {
  MemoryReplay,
  type ReplayCache,
  verifyAttestation,
} from "../../src/engine/attestation/ed25519.js";
export interface Result {
  allowed: boolean;
  decision: string;
  category: string;
  decision_id: string;
  reason: string;
  safe_response?: string;
}
type Payload = Record<string, unknown>;
export class CoreSafetyClient {
  constructor(
    public baseURL = "http://localhost:8787",
    private transport: typeof fetch = fetch,
  ) {}
  private async post<T>(path: string, data: Payload): Promise<T> {
    const res = await this.transport(`${this.baseURL.replace(/\/$/, "")}/v1/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error(`Moderation failed ${res.status}`);
    return res.json();
  }
  moderate(input: string | Payload) {
    return this.post<Result>("moderate", typeof input === "string" ? { prompt: input } : input);
  }
  evaluate(input: string | Payload) {
    return this.post<Result & { layers: unknown }>(
      "evaluate",
      typeof input === "string" ? { prompt: input } : input,
    );
  }
  openaiModerations(input: string | string[], model?: string) {
    return this.post<{ results: { flagged: boolean; core_safety: Result }[] }>("moderations", {
      input,
      model,
    });
  }
  verifyAttestation = verifyAttestation;
}
export const openAI = <T>(client: CoreSafetyClient, factory: (options: { baseURL: string }) => T) =>
  factory({ baseURL: `${client.baseURL}/openai/v1` });
export const anthropic = <T>(
  client: CoreSafetyClient,
  factory: (options: { baseURL: string }) => T,
) => factory({ baseURL: `${client.baseURL}/anthropic` });
export const expressMiddleware =
  (c: CoreSafetyClient) =>
  async (
    req: { body: unknown },
    res: { status(n: number): { json(x: unknown): unknown } },
    next: (error?: unknown) => void,
  ) => {
    try {
      const d = await c.moderate({ input: req.body });
      if (!d.allowed) {
        res.status(403).json(d);
        return;
      }
      next();
    } catch (e) {
      next(e);
    }
  };
export const nextMiddleware =
  (c: CoreSafetyClient) => async (req: Request, next: () => Response | Promise<Response>) => {
    const d = await c.moderate(await req.clone().text());
    return d.allowed ? next() : Response.json(d, { status: 403 });
  };
export const honoMiddleware =
  (c: CoreSafetyClient) => async (ctx: { req: { raw: Request } }, next: () => Promise<void>) => {
    const d = await c.moderate(await ctx.req.raw.clone().text());
    if (!d.allowed) return Response.json(d, { status: 403 });
    await next();
  };
export const screenMcpToolDescription = (c: CoreSafetyClient, description: unknown) =>
  c.moderate({ description, untrusted: true, direction: "tool" });
export const screenMcpToolCall = (c: CoreSafetyClient, name: string, args: unknown) =>
  c.moderate({ name, args, direction: "tool" });
export const screenMcpToolResult = (c: CoreSafetyClient, result: unknown) =>
  c.moderate({ result, untrusted: true, direction: "response" });
export class CoreSafetyMcpProxy {
  constructor(private client: CoreSafetyClient) {}
  async call<T>(name: string, args: unknown, invoke: () => Promise<T>, description = "") {
    for (const d of [
      await screenMcpToolDescription(this.client, description),
      await screenMcpToolCall(this.client, name, args),
    ])
      if (!d.allowed) throw Error(d.safe_response ?? d.reason);
    const result = await invoke();
    const d = await screenMcpToolResult(this.client, result);
    if (!d.allowed) throw Error(d.safe_response ?? d.reason);
    return result;
  }
}
