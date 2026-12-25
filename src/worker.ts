import defaults from "../policies/default-policy.json" with { type: "json" };
import { backend } from "./engine/classifier/index.js";
import { runtimeJudge } from "./engine/judge/runtime-judge.js";
import type { AI } from "./engine/types.js";
import { type Config, createApp, unavailable } from "./gateway/app.js";
import { ask, flag } from "./host.js";

interface Settings {
  error: string;
  mode: string;
  failMode: string;
  borderlineAction: string;
  judge: string;
  backend: string;
  egress: boolean;
}
export interface Env {
  CORE_SAFETY_BUNDLE_DIR?: string;
  CORE_SAFETY_BUNDLE_PUBLIC_KEY?: string;
  CORE_SAFETY_LOCALE?: string;
  AI?: AI;
  CORE_SERVICE?: Config["service"];
  UPSTREAM_CORE_URL?: string;
  UPSTREAM_OPENAI_URL?: string;
  UPSTREAM_ANTHROPIC_URL?: string;
  CORE_SAFETY_LAYER2_BACKEND?: string;
  CORE_SAFETY_MODE?: string;
  CORE_SAFETY_FAIL_MODE?: string;
  CLASSIFIER_URL?: string;
  CLASSIFIER_MODEL?: string;
  SIGNING_JWK?: string;
  CORE_SAFETY_BORDERLINE_ACTION?: string;
  CORE_SAFETY_EGRESS?: string;
  CORE_SAFETY_MAX_BYTES?: string;
  JUDGE_PROVIDER?: string;
  JUDGE_URL?: string;
  JUDGE_MODEL?: string;
}
async function signingKeys(text: string): Promise<CryptoKeyPair> {
  try {
    const jwk = JSON.parse(text);
    const open = { kty: "OKP", crv: "Ed25519", x: jwk.x };
    return {
      privateKey: await crypto.subtle.importKey("jwk", jwk, "Ed25519", false, ["sign"]),
      publicKey: await crypto.subtle.importKey("jwk", open, "Ed25519", true, ["verify"]),
    };
  } catch {
    // The original error can quote part of the key.
    throw Error("Invalid signing key");
  }
}
export async function configure(
  env: Env,
  bundles: Pick<Config, "hash" | "rulepack" | "bundleStatus"> = {},
) {
  const keys = env.SIGNING_JWK ? await signingKeys(env.SIGNING_JWK) : undefined;
  // Convert here because JavaScript number rules decide which limits are valid.
  const maxBytes =
    env.CORE_SAFETY_MAX_BYTES === undefined ? undefined : Number(env.CORE_SAFETY_MAX_BYTES);
  // Blasto fills in the defaults. A setting that is absent does not appear in this JSON.
  const present = JSON.stringify({
    mode: env.CORE_SAFETY_MODE,
    failMode: env.CORE_SAFETY_FAIL_MODE,
    borderline: env.CORE_SAFETY_BORDERLINE_ACTION,
    egress: env.CORE_SAFETY_EGRESS,
    backend: env.CORE_SAFETY_LAYER2_BACKEND,
    judge: env.JUDGE_PROVIDER,
    judgeUrl: env.JUDGE_URL,
  });
  const v = ask<Settings>(
    "settings",
    [present, JSON.stringify(defaults), maxBytes ?? "", flag(env.AI)],
    {
      error: "text",
      mode: "text",
      failMode: "text",
      borderlineAction: "text",
      judge: "text",
      backend: "text",
      egress: "flag",
    },
  );
  if (v.error) throw Error(v.error);
  return createApp({
    ...bundles,
    locale: env.CORE_SAFETY_LOCALE,
    borderlineAction: v.borderlineAction as Config["borderlineAction"],
    maxBytes,
    egress: v.egress,
    judges: v.judge
      ? [runtimeJudge(v.judge, { url: env.JUDGE_URL ?? "", model: env.JUDGE_MODEL }, env.AI)]
      : [],
    keys,
    service: env.CORE_SERVICE,
    core: env.UPSTREAM_CORE_URL,
    openai: env.UPSTREAM_OPENAI_URL,
    anthropic: env.UPSTREAM_ANTHROPIC_URL,
    mode: v.mode as Config["mode"],
    failMode: v.failMode as Config["failMode"],
    backend: backend(v.backend, env.CLASSIFIER_URL, env.AI, env.CLASSIFIER_MODEL),
  });
}
let app: ReturnType<typeof configure> | undefined;
export default {
  async fetch(req: Request, env: Env) {
    // Retry a failed start on the next request.
    app ??= configure(env).catch((error) => {
      app = undefined;
      throw error;
    });
    try {
      return await (await app).fetch(req);
    } catch (error) {
      console.error("Core Safety cannot start:", error instanceof Error ? error.message : "");
      return unavailable();
    }
  },
};
