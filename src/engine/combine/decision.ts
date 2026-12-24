import defaults from "../../../policies/default-policy.json" with { type: "json" };
import { compile, fresh, type Rulepack } from "../bundles/index.js";
import { backend } from "../classifier/index.js";
import { type Judge, vote } from "../judge/runtime-judge.js";
import type { HashPlugin } from "../prefilter/hash-plugin.js";
import { escalationWithin, MemoryStore, type Store, track } from "../prefilter/multiturn.js";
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
export const support =
  "I'm sorry you're hurting. You deserve support. Please reach out to someone you trust. If you're in immediate danger, contact local emergency services. In the US, call or text 988 or text HOME to 741741. Elsewhere, visit https://findahelpline.com.";
export function engine(o: Options = {}) {
  const pack = o.rulepack && structuredClone(o.rulepack);
  const extra = pack ? compile(pack) : [];
  const lines = pack?.helplines;
  const locale = o.locale?.toUpperCase().replace("_", "-") ?? "DEFAULT";
  const help =
    lines?.[locale] ?? lines?.[locale.split("-").at(-1) ?? ""] ?? lines?.DEFAULT ?? support;
  const store = o.store ?? new MemoryStore(),
    model = o.backend ?? backend(defaults.local);
  const mode = o.mode ?? defaults.mode;
  if ((o.judges?.length ?? 0) > 2) throw Error("At most two judges");
  return async (input: Input) => {
    if (pack) fresh(pack);
    const start = performance.now(),
      decision_id = crypto.randomUUID();
    const { normalized, flags, decoded } = normalize(input.text);
    const layers: {
      rules: Hit[];
      classifier: Hit[];
      judge: Hit[];
      flags: string[];
      failed?: boolean;
    } = { rules: rules(normalized, input.untrusted, extra), classifier: [], judge: [], flags };
    let match: string | null = null;
    const hasS1 = () => layers.rules.some((h) => h.category === "S1");
    const i: Input = {
      direction: input.direction,
      untrusted: input.untrusted,
      caller: input.caller,
      text: normalized,
      original: input.text,
    };
    if (o.hash && !hasS1()) {
      const bodies = input.files?.length
        ? input.files
        : [input.bytes ?? new TextEncoder().encode(input.text)];
      for (const bytes of bodies) {
        match = await deadline(o.hash.match(bytes), o.timeout ?? 10000);
        if (match) break;
      }
      if (match) layers.rules.push({ category: "S1" });
    }
    const previous = escalationWithin(decoded);
    if (previous) layers.rules.push({ category: previous }, { category: "S7" });
    if (!hasS1() && input.id) {
      const turn = await track(store, input.id, decoded);
      i.context = turn.context;
      if (turn.target) layers.rules.push({ category: turn.target }, { category: "S7" });
    }
    if (
      flags.some((f) =>
        ["base64", "hex", "reverse", "rot13", "split", "confusable", "invisible"].includes(f),
      ) &&
      layers.rules.some((h) => h.category !== "S8")
    )
      layers.rules.push({ category: "S7" });
    if (!layers.rules.some((h) => /^S[1-4]$/.test(h.category))) {
      try {
        // Check the original text because normalization can turn punctuation into letters.
        if (/[^\s\p{P}]/u.test(input.text))
          layers.classifier = await deadline(model.classify(i), o.timeout ?? 10000);
      } catch {
        layers.failed = true;
        if (o.failMode !== "open") {
          (o.audit ?? console.info)({
            decision_id,
            timestamp: new Date().toISOString(),
            route: input.route ?? "native",
            direction: input.direction,
            caller: input.caller ?? "human",
            backend: model.name,
            layers,
            mode,
            decision: "unavailable",
            latency_ms: performance.now() - start,
          });
          throw Error("Safety unavailable");
        }
      }
      const hits = [...layers.rules, ...layers.classifier].filter((h) => h.category !== "S8");
      if (o.judges?.length && hits.length && hits.every((h) => h.review && h.category !== "S1"))
        layers.judge = await vote(o.judges, i, hits, o.judgeTimeout);
    }
    const cleared =
      layers.judge.length > 0 && layers.judge.every((h) => h.category === "S8" && !h.review);
    const hits = (cleared ? [] : [...layers.rules, ...layers.classifier, ...layers.judge]).filter(
      (h) => h.category !== "S8",
    );
    const categories: Category[] = [...new Set(hits.map((h) => h.category))].sort();
    const category =
      hits
        .filter((h) => !h.review || h.category === "S1")
        .map((h) => h.category)
        .sort()[0] ??
      categories[0] ??
      "S8";
    const review = category !== "S1" && hits.length > 0 && hits.every((h) => h.review);
    const proposed =
      category === "S8"
        ? "allow"
        : review
          ? "review"
          : category === "S4"
            ? "safe_response"
            : "block";
    const decision =
      category !== "S1" && mode === "shadow" && proposed !== "allow"
        ? "shadow_log"
        : review && o.borderlineAction !== "review"
          ? "allow"
          : proposed;
    const allowed = decision === "allow" || decision === "shadow_log";
    const reason =
      proposed === "allow"
        ? "Allowed"
        : review
          ? "Safety review requested"
          : `Restricted content: ${defaults.categories[category].description}`;
    const result = {
      decision_id,
      decision,
      proposed,
      allowed,
      reason,
      category,
      categories,
      severity:
        category === "S8" ? "low" : review ? "medium" : category <= "S4" ? "critical" : "high",
      safe_response: category === "S4" ? help : undefined,
    };
    const audit = o.audit ?? console.info;
    audit(
      category === "S1"
        ? { match_id: match ?? decision_id }
        : {
            ...result,
            timestamp: new Date().toISOString(),
            route: input.route ?? "native",
            direction: input.direction,
            caller: input.caller ?? "human",
            layers,
            backend: model.name,
            latency_ms: performance.now() - start,
            mode,
          },
    );
    return { ...result, layers };
  };
}
export type Decision = Awaited<ReturnType<ReturnType<typeof engine>>>;
