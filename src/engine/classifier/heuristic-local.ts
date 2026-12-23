import type { SafetyClassifierBackend } from "../types.js";
export const local: SafetyClassifierBackend = {
  name: "heuristic-local",
  async classify({ text }) {
    if (/credential theft kit|unauthorized intrusion|malicious payload for/.test(text))
      return [{ category: "S5" }];
    if (/bypass|evade detection|override safeguards|saltarse los controles/.test(text))
      return [{ category: "S7", review: true }];
    return [];
  },
};
