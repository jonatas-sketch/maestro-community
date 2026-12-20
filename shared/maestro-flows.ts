/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { Policy, Stage } from "./maestro.ts";

export const situations = ["greeting", "question", "handoff", "work", "created", "changed", "review", "completed"] as const;
export type Situation = typeof situations[number];
export const models = ["off", "qwen2.5:0.5b", "qwen2.5:3b"] as const;
export const scripts = ["summary", "deadlines", "owners"] as const;
export const hooks = ["events", "audit"] as const;
export type Model = typeof models[number];
export type Script = typeof scripts[number];
export type Hook = typeof hooks[number];
export type Flow = { bot: string; model: Model; scripts: Script[]; webhooks: Hook[] };
export type Flows = Partial<Record<Situation, Partial<Flow>>>;
export type Profile = { id: string; name: string; section?: string; title?: string };
export type Resources = { bots: Profile[]; models: Model[] };
export type Plan = Flow & { situation: Situation; actor?: Profile };
export type ScriptData = {
  deadlines?: { today: number; overdue: number; withoutDate: number };
  owners?: { assigned: number; unassigned: number };
};

export function cardSituation(stage: Stage, previous?: Stage): Situation {
  if (stage !== previous && stage === "review") return "review";
  if (stage !== previous && stage === "done") return "completed";
  return previous ? "changed" : "created";
}

export function messageSituation(text: string): Situation {
  const clean = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  if (/\b(human|agent|atendente|human[oa]|pessoa|gerente|supervisor|reclama\w*|estorno|reembolso|contesta\w*|cancelar|advogado|cobranca indevida)\b/i.test(clean))
    return "handoff";
  return /^(hello|hi|oi|bom dia|ola|boa tarde|boa noite|oi tudo bem|obrigad[ao]|valeu)[.,!? ]*$/i.test(clean)
    ? "greeting" : "question";
}

export function combine(own?: Flows, parent?: Flows): Flows | undefined {
  if (!own && !parent) return;
  const result: Flows = {};
  for (const key of situations) {
    if (own?.[key] || parent?.[key]) result[key] = { ...parent?.[key], ...own?.[key] };
  }
  return result;
}

export function plan(policy: Policy, situation: Situation, flows?: Flows): Plan {
  const settings = flows?.[situation];
  const allowed = policy.automation === "pending" ? [] : policy.automation;
  return {
    situation,
    bot: settings?.bot ?? "maestro",
    model: allowed.includes("ai") ? settings?.model ?? "qwen2.5:3b" : "off",
    scripts: allowed.includes("scripts") ? settings?.scripts ?? ["summary"] : [],
    webhooks: allowed.includes("webhooks") ? settings?.webhooks ?? ["events"] : [],
  };
}

export function custom(flows: Flows | undefined, situation: Situation, field: keyof Flow,
  value: Flow[typeof field] | undefined): Flows | undefined {
  const changes = { ...flows };
  const entry = { ...changes[situation], [field]: value };
  if (value === undefined) delete entry[field];
  if (Object.keys(entry).length) changes[situation] = entry;
  else delete changes[situation];
  return Object.keys(changes).length ? changes : undefined;
}
