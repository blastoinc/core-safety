import defaults from "../../../policies/default-policy.json" with { type: "json" };
import { runBlasto } from "../../blasto-runtime.js";
import { ask, flag, limits, list, parse, policyDefaults, yes } from "../../host.js";
import { compile, fresh, type Rulepack } from "../bundles/index.js";
import { backend } from "../classifier/index.js";
import { type Judge, vote } from "../judge/runtime-judge.js";
import type { HashPlugin } from "../prefilter/hash-plugin.js";
import { MemoryStore, type Store, signals, track } from "../prefilter/multiturn.js";
import { normalize } from "../prefilter/normalizer.js";
import { rules } from "../prefilter/rules.js";
import {
  type Category,
  deadline,
  type Hit,
  type Input,
  type SafetyClassifierBackend,
} from "../types.js";
export interface Options {
  mode?: "shadow" | "enforce";
  failMode?: "open" | "closed";
  borderlineAction?: "review" | "allow_and_log";
  backend?: SafetyClassifierBackend;
  judges?: Judge[];
  timeout?: number;
  judgeTimeout?: number;
  rulepack?: Rulepack;
  locale?: string;
  hash?: HashPlugin;
  store?: Store;
  audit?: (entry: object) => void;
}
interface Settled {
  category: Category;
  severity: string;
  proposed: string;
  decision: string;
  allowed: boolean;
  reason: string;
  categories: Category[];
  support: boolean;
  redact: boolean;
}
const settled = {
  category: "text",
  severity: "text",
  proposed: "text",
  decision: "text",
  allowed: "flag",
  reason: "text",
  categories: "list",
  support: "flag",
  redact: "flag",
} as const;
export const support = runBlasto("support", "");
const descriptions = JSON.stringify(Object.values(defaults.categories).map((c) => c.description));
const plain = (hits: Hit[]) =>
  hits.map((h) => ({ category: h.category, review: Boolean(h.review) }));

// Blasto makes each decision. This function runs the steps that need a clock, storage or a model.
export function engine(o: Options = {}) {
  const pack = o.rulepack && structuredClone(o.rulepack);
  const extra = pack ? compile(pack) : [];
  const store = o.store ?? new MemoryStore(),
    model = o.backend ?? backend(defaults.local);
  const mode = o.mode ?? policyDefaults.mode,
    failMode = o.failMode ?? policyDefaults.failMode,
    judges = o.judges ?? [],
    timeout = o.timeout ?? limits.classifier;
  if (judges.length && !yes(runBlasto("judge-limit", String(judges.length))))
    throw Error("At most two judges");
  const help = pack
    ? runBlasto("helpline", list([o.locale ?? ""]), "", JSON.stringify(pack.helplines))
    : support;
  return async (input: Input) => {
    if (pack) fresh(pack);
    const start = performance.now(),
      decision_id = crypto.randomUUID();
    const { normalized, parts, flags, decoded } = normalize(input.text);
    const found = rules(parts, input.untrusted, extra, input.frontier);
    let match: string | null = null;
    if (o.hash && !found.includes("S1")) {
      const bodies = input.files?.length
        ? input.files
        : [input.bytes ?? new TextEncoder().encode(input.text)];
      for (const bytes of bodies) {
        match = (await deadline(o.hash.match(bytes), timeout)) ?? null;
        if (match !== null) break;
      }
    }
    const turn = signals(decoded);
    const tracked = yes(
      runBlasto(
        "turn-needed",
        list([flag(input.id), flag(match !== null), JSON.stringify(found), flag(input.frontier)]),
      ),
    );
    const past = tracked
      ? await deadline(track(store, input.id as string, turn), timeout)
      : undefined;
    // Check the original text because normalization can turn punctuation into letters.
    const hasContent = /[^\s\p{P}]/u.test(input.text);
    const triage = ask<{ rules: Category[]; flags: string[]; classify: boolean }>(
      "triage",
      [
        JSON.stringify(found),
        JSON.stringify(flags),
        flag(match !== null),
        turn.prior,
        past?.target ?? "",
        flag(hasContent),
        flag(input.machine),
        flag(input.frontier),
      ],
      { rules: "list", flags: "list", classify: "flag" },
    );
    const layers: {
      rules: Hit[];
      classifier: Hit[];
      judge: Hit[];
      flags: string[];
      failed?: boolean;
    } = {
      rules: triage.rules.map((category) => ({ category })),
      classifier: [],
      judge: [],
      flags: triage.flags,
    };
    const i: Input = {
      direction: input.direction,
      untrusted: input.untrusted,
      caller: input.caller,
      text: normalized,
      original: input.text,
      context: past?.context,
    };
    if (triage.classify) {
      try {
        layers.classifier = await deadline(model.classify(i), timeout);
      } catch {
        layers.failed = true;
      }
    }
    const evidence = () =>
      JSON.stringify({
        mode,
        failMode,
        failed: layers.failed ?? false,
        borderline: o.borderlineAction ?? defaults.borderlineAction,
        rules: plain(layers.rules),
        classifier: plain(layers.classifier),
        judge: plain(layers.judge),
      });
    if (judges.length && yes(runBlasto("judge-needed", evidence(), String(judges.length)))) {
      const hits = [...layers.rules, ...layers.classifier].filter((h) => h.category !== "S8");
      layers.judge = await vote(judges, i, hits, o.judgeTimeout);
    }
    const v = parse<Settled>(runBlasto("combine", evidence(), descriptions), settled);
    const audit = o.audit ?? console.info;
    const details = () => ({
      timestamp: new Date().toISOString(),
      route: input.route ?? "native",
      direction: input.direction,
      caller: input.caller ?? "human",
      frontier: input.frontier ?? false,
      layers,
      backend: model.name,
      latency_ms: performance.now() - start,
      mode,
    });
    if (v.decision === "unavailable") {
      audit({ decision_id, ...details(), decision: v.decision });
      throw Error("Safety unavailable");
    }
    const { support: supportive, redact, ...decided } = v;
    const result = { decision_id, ...decided, safe_response: supportive ? help : undefined };
    audit(redact ? { match_id: match || decision_id } : { ...result, ...details() });
    return { ...result, layers };
  };
}
export type Decision = Awaited<ReturnType<ReturnType<typeof engine>>>;
