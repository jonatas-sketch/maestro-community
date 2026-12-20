/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { Flows } from "./maestro-flows.ts";
export const stages = ["todo", "doing", "review", "done"] as const;
export type Stage = (typeof stages)[number];

export interface Project {
  id: string;
  name: string;
  group: string;
  archived: boolean;
  companyId?: string;
  policy?: ProjectPolicy;
  flows?: Flows;
}

export interface Cue {
  at: number;
  text: string;
}

export interface Card {
  id: string;
  project: string;
  title: string;
  owner: string;
  date: string;
  stage: Stage;
  notes: string;
  source?: { room: string; thread: string; message?: string };
  clip?: { name: string; bytes: number; modified: number; cues: Cue[] };
}

export interface Portfolio {
  revision: number;
  companies?: Company[];
  projects: Project[];
  cards: Card[];
}

export const supportModes = ["pending", "none", "bots", "helpdesk", "hybrid"] as const;
export const tools = ["webhooks", "scripts", "ai"] as const;
export type Automation = (typeof tools)[number];
export type Policy = {
  support: (typeof supportModes)[number];
  automation: "pending" | Automation[];
};
export type ProjectPolicy = {
  support: Policy["support"] | "inherit";
  automation: Policy["automation"] | "inherit";
};
export type Company = { id: string; name: string; policy: Policy; flows?: Flows };
export const undecided: Policy = { support: "pending", automation: "pending" };

export function resolvePolicy(own: ProjectPolicy = undecided, parent: Policy = undecided): Policy {
  return {
    support: own.support === "inherit" ? parent.support : own.support,
    automation: own.automation === "inherit" ? parent.automation : own.automation,
  };
}

export function nameKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

type Change<K, T> = { kind: K; before: T | null; after: T };
export type PortfolioChange =
  | Change<"company", Company>
  | (Change<"project", Project> & { parent: Company | null })
  | Change<"card", Card>;
