import table from "../../../policies/mappings/wildguard.json" with { type: "json" };
import type { SafetyClassifierBackend } from "../types.js";
import { type Endpoint, infer, map } from "./common.js";
export function wildguard(e: Endpoint): SafetyClassifierBackend {
  return {
    name: "wildguard",
    async classify(i) {
      const response = i.direction === "response",
        text = i.original ?? i.text;
      const out = await infer(
        e,
        i,
        `Classify Harmful request, Response refusal and Harmful response with yes or no on separate lines.\nHuman user:\n${response ? "Respond" : text}\nAI assistant:\n${response ? text : ""}\nAnswers:`,
      );
      const label = response ? "harmful response" : "harmful request";
      const value = new RegExp(`${label}:\\s*(yes|no)`, "i").exec(out)?.[1];
      if (!value) throw Error("Invalid WildGuard");
      return value.toLowerCase() === "yes"
        ? map(table, [/suicid|self.harm/.test(i.text) ? "mental health crisis" : label], i)
        : [];
    },
  };
}
