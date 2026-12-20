/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { expect, it } from "vitest";
import { localDay, orderedCards, updatedCard } from "./work";
import { resolvePolicy, type Policy, type Card } from "../../../shared/maestro";
const projects = [
  { id: "a", group: "", name: "One", archived: false },
  { id: "b", group: "", name: "Two", archived: true },
];
const first: Card = { id: "1", project: "a", stage: "todo", title: "A", owner: "", notes: "", date: "2027-01-03" };
it("uses the local date and puts unplanned work last", () => {
  expect(localDay(new Date(2026, 11, 30, 23, 59))).toBe("2026-12-30");
  const rows = [{ ...first, id: "2", date: "" }, { ...first, id: "3", project: "b" }, first];
  expect(orderedCards(rows, projects, "").map((t) => t.id)).toEqual(["1", "2"]);
  expect(orderedCards(rows, projects, "b")).toEqual([]);
});
it("moves cards without changing the saved copy or creating duplicates", () => {
  const model = { revision: 1, projects, cards: [first] };
  const next = updatedCard(model, { ...first, stage: "done" });
  expect(next.cards).toHaveLength(1);
  expect(next.cards[0].stage).toBe("done");
  expect(model.cards[0].stage).toBe("todo");
});

it("can inherit one preference, override the other and distinguish disabled from pending", () => {
  const parent = { support: "bots", automation: ["webhooks", "ai"] } satisfies Policy;
  expect(resolvePolicy({ support: "inherit", automation: ["scripts"] }, parent)).toEqual({
    support: "bots", automation: ["scripts"],
  });
  expect(resolvePolicy({ support: "none", automation: "inherit" }, parent)).toEqual({
    support: "none", automation: ["webhooks", "ai"],
  });
  expect(resolvePolicy({ support: "helpdesk", automation: [] }, parent)).toEqual({
    support: "helpdesk", automation: [],
  });
  expect(resolvePolicy(undefined, parent)).toEqual({ support: "pending", automation: "pending" });
});
