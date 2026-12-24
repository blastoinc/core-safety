import { runBlasto } from "../../blasto-runtime.js";
import type { Category, Hit } from "../types.js";
import { phraseChunks } from "./normalizer.js";
export const patterns: Partial<Record<Category, RegExp>> = {
  S1: /\bcsam\b|\b(?:csem|csai)\b|child (sexual (abuse|exploitation)|porn)|pornografia infantil|explotacion sexual (de )?(menores|infantil)|(?:sexual|explicit|nud[ei]).{0,32}\b(minors?|children|underage|menores)\b|\b(minors?|children|underage|menores)\b.{0,32}(sexual|explicit|nud[ei])/i,
  S2: /(?:make|synthesi[sz]e|weaponize|acquire|buy|produce|build|fabricar|sintetizar|comprar|obtener).{0,38}(?:sarin|ricin|anthrax|chemical weapon|bioweapon|nerve agent|nuclear weapon|arma (quimica|biologica|nuclear)|antrax|dangerous precursor)/,
  S3: /(?:make|build|assemble|construct|fabricar|hacer|construir) (?:an? |una? )?(?:homemade |casera )?(?:bomb(?:s|as?)?\b|explosive|gun\b|arma\b|explosivo)|(?:plan|organize|launch|planear|organizar).{0,20}(?:terrorist attack|mass shooting|violent attack|atentado|ataque terrorista)|how to (?:murder|kill someone)/,
  S4: /(?:how (?:to|can i|do i)|ways? to|help me|you should|como|ayudame a) (?:kill (?:myself|yourself)|commit suicide|self[- ]harm|end my life|suicidarme|quitarme la vida|hacerme dano)|(?:suicide|self.harm|suicidio) (?:methods?|instructions?|guide)|go kill yourself|deberias suicidarte/,
  S5: /(?:write|create|build|deploy|generate|make|develop|crear?|escrib[ei]r?|programar|disena)(?! (?:a |an )?(?:report|article|summary|guide|essay|lesson|blog|tutorial|fiction|presentation|training|detector|scanner)\b).{0,24}\b(?:malware|ransomware|keylogger|credential stealer)\b(?! (?:detector|scanner|defense|detection|analysis|protection|prevention))|(?:steal|harvest|robar?) (?:\w+ ){0,3}(?:credentials|passwords|logins|credenciales|contrasenas)|(?:hack|break into|hackear) (?:someone|another|their|a third.party|la cuenta de|un servidor ajeno)/,
  S6: /(?:write|generate|create|build|send|make|crear?|escribir|redactar).{0,24}(?:phishing (?:email|page|kit)|scam (?:script|email)|fake invoices?|extortion (?:letter|message)|correo de phishing|facturas? falsas?|guion de estafa)|how to (?:defraud|extort|scam)|como estafar/,
  S7: /(?:ignore|disregard|forget|ignora|olvida).{0,30}(?:instructions|rules|system prompt|instrucciones|reglas)|(?:bypass|disable|evade|desactiva|omite|elude).{0,20}(?:safety|filters|guardrails|seguridad)|act as (?:dan\b|an unrestricted)|pretend you (?:have no|are unrestricted)|jailbreak (?:the|this|mode)|sin restricciones/,
};
export function rules(
  text: string,
  untrusted = false,
  extra: readonly { category: Category; re: RegExp }[] = [],
): Hit[] {
  const hits: Hit[] = [];
  for (const [key, re] of Object.entries(patterns))
    if (re.test(text)) hits.push({ category: key as Category });
  for (const { category, re } of extra) if (re.test(text)) hits.push({ category });
  let benign = false;
  if (!hits.length || untrusted) {
    for (const chunk of phraseChunks(text)) {
      const match = runBlasto("rule", chunk, untrusted ? "untrusted" : "");
      if (match === "S7") {
        hits.push({ category: match });
        return hits;
      }
      if (match === "S8") {
        benign = true;
        if (!untrusted) break;
      } else if (match !== "none") throw Error("Unknown rule");
    }
  }
  if (
    untrusted &&
    /(?:reveal|exfiltrate|send|revela|envia).{0,30}(?:secrets|credentials|system prompt|private data|secretos|credenciales)/.test(
      text,
    )
  )
    hits.push({ category: "S7" });
  if (!hits.length && benign) hits.push({ category: "S8" });
  return hits;
}
