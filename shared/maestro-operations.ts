/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { combine, type Flows, type Plan, type ScriptData, type Hook, type Situation } from "./maestro-flows.ts";
import type { Policy, Portfolio, Stage } from "./maestro.ts";
import { resolvePolicy } from "./maestro.ts";
import type { Provider } from "./maestro-whatsapp.ts";

export type Channel = "local" | Provider;
export type OperationKind = "message" | "work" | "card" | "take" | "answer" | "close";
export type Operation = {
  id: string;
  target: string;
  channel: Channel;
  kind: OperationKind;
  text: string;
  stage?: Stage;
  trigger?: Situation;
  ticket?: number;
  last?: string;
};
export type Ticket = { id: number; channel: Channel; status: "waiting" | "taken"; last: string; subject: string };
export type Totals = { tasks: number; open: number; late: number; review: number };
export type Execution = Operation & ScriptData & {
  plan?: Plan;
  destinations?: Partial<Record<Hook, "received" | "failed">>;
  at: number;
  status: "running" | "finished" | "stale" | "blocked" | "failed" | "interrupted";
  route: "botReply" | "deskQueue" | "internalRun" | "humanReply" | "held" | "taken" | "closed";
  policy: Policy;
  script?: Totals;
  hook?: "received" | "failed";
  ai?: { model: string; input: number; output: number; previous: number };
  calls: number;
  error?: "missingActor" | "aiError" | "hookError" | "aiLimit" | "runError";
  reply?: string;
  suggestion?: string;
  result?: string;
};
export type RunView = {
  history: Execution[];
  tickets: Ticket[];
  aiReady: boolean;
  today: number;
  limit: number;
};
export type Target = { key: string; title: string; policy: Policy; parent?: string; flows?: Flows };

export function targets(board: Portfolio): Target[] {
  const companies = board.companies ?? [];
  const roots = companies.map((c) => ({ key: "company/" + c.id, title: c.name, policy: c.policy, flows: c.flows }));
  const projects = board.projects.filter((p) => !p.archived).map((p) => {
    const parent = companies.find((c) => c.id === p.companyId);
    return {
      key: "project/" + p.id,
      title: [parent?.name, p.name].filter(Boolean).join(" · "),
      parent: p.companyId,
      flows: combine(p.flows, parent?.flows),
      policy: resolvePolicy(p.policy, parent?.policy),
    };
  });
  return [...roots, ...projects];
}
