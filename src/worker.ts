import defaults from "../policies/default-policy.json" with { type: "json" };
import { backend } from "./engine/classifier/index.js";
import { runtimeJudge } from "./engine/judge/runtime-judge.js";
import type { AI } from "./engine/types.js";
import { type Config, createApp } from "./gateway/app.js";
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
export async function configure(
  env: Env,
  bundles: Pick<Config, "hash" | "rulepack" | "bundleStatus"> = {},
) {
  let keys: CryptoKeyPair | undefined;
  if (env.SIGNING_JWK) {
    const jwk = JSON.parse(env.SIGNING_JWK);
    keys = {
      privateKey: await crypto.subtle.importKey("jwk", jwk, "Ed25519", false, ["sign"]),
      publicKey: await crypto.subtle.importKey(
        "jwk",
        { kty: "OKP", crv: "Ed25519", x: jwk.x },
        "Ed25519",
        true,
        ["verify"],
      ),
    };
  }
  const mode = env.CORE_SAFETY_MODE ?? defaults.mode,
    failMode = env.CORE_SAFETY_FAIL_MODE ?? "closed";
  if ((mode !== "enforce" && mode !== "shadow") || (failMode !== "open" && failMode !== "closed"))
    throw Error("Invalid policy");
  const borderlineAction = env.CORE_SAFETY_BORDERLINE_ACTION ?? "allow_and_log";
  if (borderlineAction !== "allow_and_log" && borderlineAction !== "review")
    throw Error("Invalid borderline action");
  const maxBytes =
    env.CORE_SAFETY_MAX_BYTES === undefined ? undefined : Number(env.CORE_SAFETY_MAX_BYTES);
  if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes <= 0))
    throw Error("Invalid byte limit");
  if (env.JUDGE_PROVIDER && env.JUDGE_PROVIDER !== "workers-ai" && !env.JUDGE_URL)
    throw Error("Missing judge URL");
  if (env.JUDGE_PROVIDER === "workers-ai" && !env.AI) throw Error("Missing AI binding");
  return createApp({
    ...bundles,
    locale: env.CORE_SAFETY_LOCALE,
    borderlineAction,
    maxBytes,
    egress: env.CORE_SAFETY_EGRESS !== "false",
    judges: env.JUDGE_PROVIDER
      ? [
          runtimeJudge(
            env.JUDGE_PROVIDER,
            { url: env.JUDGE_URL ?? "", model: env.JUDGE_MODEL },
            env.AI,
          ),
        ]
      : [],
    keys,
    service: env.CORE_SERVICE,
    core: env.UPSTREAM_CORE_URL,
    openai: env.UPSTREAM_OPENAI_URL,
    anthropic: env.UPSTREAM_ANTHROPIC_URL,
    mode,
    failMode,
    backend: backend(
      env.CORE_SAFETY_LAYER2_BACKEND ?? (env.AI ? defaults.cloudflare : defaults.local),
      env.CLASSIFIER_URL,
      env.AI,
      env.CLASSIFIER_MODEL,
    ),
  });
}
let app: ReturnType<typeof configure> | undefined;
export default {
  async fetch(req: Request, env: Env) {
    app ??= configure(env);
    return (await app).fetch(req);
  },
};
