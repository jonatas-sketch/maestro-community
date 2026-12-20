/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";
import type { Bot, Group } from "@/state/store";
import type { Card, Portfolio, Project } from "../../../shared/maestro";

type Label = LocaleKey extends infer K ? (K extends `maestro.${infer L}` ? L : never) : never;
export function m(key: Label) {
  return t(`maestro.${key}`);
}

export const nameOf = (b: Pick<Bot, "name">) => b.name;
export { nameKey as fold } from "../../../shared/maestro";
export const sections = ["groups", "team", "companies", "projects", "operations", "calendar", "video", "draft"] as const;
export type Section = (typeof sections)[number];
export type Page = Section | "workspace" | "more" | "newGroup" | "fromChat" | "roomProjects" | "roomCalendar";
export type Directory = {
  people?: import("../../../shared/maestro-access").Member[];
  bots: Bot[];
  groups: Group[];
  current?: Bot | Group;
  operate?: (target: string) => void;
  openRoom: (id: string, settings?: boolean, threadId?: string) => void;
};

export function localDay(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}
export function orderedCards(cards: Card[], projects: Project[], project: string) {
  const live = new Set(projects.filter((p) => !p.archived && (!project || p.id === project)).map((p) => p.id));
  return cards
    .filter((c) => live.has(c.project))
    .sort((a, b) => Number(!a.date) - Number(!b.date) || a.date.localeCompare(b.date));
}

export function assign<T extends { id: string }>(list: T[], next: T) {
  return list.some((item) => item.id === next.id)
    ? list.map((item) => (item.id === next.id ? next : item))
    : [...list, next];
}

export function updatedCard(board: Portfolio, card: Card): Portfolio {
  return { ...board, cards: assign(board.cards, card) };
}
