/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { models, type Profile, type Resources, type Flows } from "../../shared/maestro-flows.ts";
import { available } from "./io.ts";

const bot = z.object({
  id: z.string().min(1).max(128), name: z.string().min(1).max(240),
  title: z.string().optional(), section: z.string().optional(),
  hidden: z.boolean().optional(), movedTo: z.unknown().optional(),
});

export function profiles(data: string): Profile[] {
  const file = join(data, "bots.json");
  if (!existsSync(file)) return [];
  const items = z.array(z.unknown()).parse(JSON.parse(readFileSync(file, "utf8")));
  const list: Profile[] = [
    { id: "local-support", name: "Atendimento", title: "Faça triagem e peça só a informação que falta", section: "Laboratório" },
    { id: "local-planning", name: "Planejamento", title: "Organize prioridades e indique o próximo passo", section: "Laboratório" },
  ];
  for (const raw of items) {
    const row = bot.safeParse(raw);
    if (!row.success || row.data.hidden || row.data.movedTo) continue;
    const { id, name, section, title } = row.data;
    list.push({ id, name, section: section?.slice(0, 100), title: title?.slice(0, 120) });
  }
  return list;
}

export function resources(data: string): Resources {
  return { bots: profiles(data), models: models.filter((m) => m === "off" || available(m)) };
}

export function validSelection(data: string, before?: Flows, after?: Flows) {
  if (!after) return true;
  const { bots, models: ready } = resources(data);
  for (const key of Object.keys(after) as (keyof Flows)[]) {
    const current = after[key];
    const old = before?.[key];
    if (current?.bot && current.bot !== old?.bot && current.bot !== "maestro" && !bots.some((b) => b.id === current.bot)) return false;
    if (current?.model && current.model !== old?.model && !ready.includes(current.model)) return false;
  }
  return true;
}
