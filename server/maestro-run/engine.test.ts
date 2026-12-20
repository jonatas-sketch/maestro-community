/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { targets, type Operation, type Execution } from "../../shared/maestro-operations.ts";
import type { Portfolio, Policy } from "../../shared/maestro.ts";
import { openEngine, Rejected } from "./engine.ts";
import { providers } from "../../shared/maestro-whatsapp.ts";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
});
const answer = { text: "Resposta de teste", ai: { model: "qwen2.5:3b" as const, input: 5, output: 4 } };
function lab(support: Policy["support"], automation: Policy["automation"], generator = async (_run: Execution, _context: string[]) => answer) {
  const dir = mkdtempSync(join(tmpdir(), "mo-"));
  const file = join(dir, "events.sqlite");
  const company = { id: "c", name: "Test", policy: { support, automation } };
  const board: Portfolio = {
    revision: 1, companies: [company],
    projects: [
      { id: "p", name: "Project", group: "", archived: false, companyId: "c", policy: { support: "inherit", automation: "inherit" } },
      { id: "other", name: "Other", group: "", archived: false, policy: { support: "bots", automation: [] } },
    ],
    cards: ["p","other"].map((project) => ({ id: project, project, date: "2001-01-01", title: project, owner: "", stage: "review", notes: "" })),
  };
  const generate = vi.fn(generator);
  const start = () => openEngine(file, () => board, dir, { ready: () => true, generate, delay: 1 });
  let engine = start();
  cleanup.push(() => { engine.close(); rmSync(dir, { recursive: true, force: true }); });
  const selected = (id = "project/p") => targets(board).find((t) => t.key === id)!;
  function post(patch: Partial<Operation> = {}) {
    const op: Operation = { id: randomUUID(), target: "project/p", channel: "local", kind: "message", text: "Dúvida de teste", ...patch };
    engine.accept(op, board, selected(op.target));
    return op;
  }
  const view = (id?: string) => engine.view(selected(id));
  async function done(op: Operation) {
    return vi.waitFor(() => {
      const row = view(op.target).history.find((r) => r.id === op.id)!;
      expect(row.status).not.toBe("running");
      return row;
    }, { interval: 5, timeout: 2000 });
  }
  return { board, company, view, post, done, file, generate, restart() { engine.close(); engine = start(); },
    refresh() { engine.stopOld(board); } };
}

it.each(providers)("processes synthetic %s events, suppresses replays and skips AI for a greeting", async (channel) => {
  const l = lab("bots", ["ai","scripts","webhooks"]);
  const op = l.post({ text: "Olá!", channel });
  l.post(op);
  const run = await l.done(op);
  expect(run).toMatchObject({ calls: 0, hook: "received", script: { tasks: 1, late: 1, open: 1, review: 1 }, reply: "Olá! Em que posso ajudar?" });
  expect(l.generate).not.toHaveBeenCalled();
  l.restart();
  l.post(op);
  expect(l.view().history).toHaveLength(1);
  expect(() => l.post({ ...op, text: "other" })).toThrow(Rejected);
  expect(() => l.post({ ...op, target: "company/c" })).toThrow(Rejected);
  const db = new DatabaseSync(l.file);
  const rows = db.prepare("SELECT payload FROM receipts").all();
  expect(rows).toHaveLength(1);
  expect(String(rows[0].payload)).not.toContain("Olá");
  db.close();
});

it.each(["pending","none"] as const)("keeps %s silent while internal scripts can run independently", async (support) => {
  const l = lab(support, ["scripts"]);
  const row = await l.done(l.post());
  expect(row.status).toBe("blocked");
  expect(row.reply ?? row.script ?? row.hook).toBeUndefined();
  expect(await l.done(l.post({ kind: "work", target: "company/c" }))).toMatchObject({ script: { tasks: 1 }, calls: 0 });
  expect(l.view().history).toHaveLength(1);
  expect(l.generate).not.toHaveBeenCalled();
});
it("resolves each override separately and isolates parent changes", async () => {
  const l = lab("helpdesk", ["ai"]);
  l.board.projects[0].policy = { support: "inherit", automation: [] };
  const row = await l.done(l.post());
  expect(row.route).toBe("deskQueue");
  expect(row.reply ?? row.suggestion).toBeUndefined();
  expect((await l.done(l.post({ kind: "work" }))).status).toBe("blocked");
  l.board.projects[0].policy = { support: "none", automation: "inherit" };
  expect(await l.done(l.post({ kind: "work" }))).toMatchObject({ calls: 1, result: answer.text });
  expect(l.view("project/other").tickets).toHaveLength(0);
  l.board.projects[0].companyId = undefined;
  expect(l.view().history).toHaveLength(0);
});
it("makes suggestions in the desk without auto-sending and pauses after a takeover across restart", async () => {
  const l = lab("helpdesk", ["ai"]);
  const row = await l.done(l.post());
  expect(row.suggestion).toBe(answer.text);
  expect(row.reply).toBeUndefined();
  const ticket = row.ticket!;
  const take = l.post({ kind: "take", ticket, last: row.id, text: "" });
  l.restart();
  const followup = l.post();
  expect((await l.done(followup)).calls).toBe(0);
  expect(l.view().tickets).toHaveLength(1);
  expect(() => l.post({ kind: "answer", ticket, last: take.id })).toThrow(Rejected);
  const human = l.post({ kind: "answer", ticket, last: followup.id, text: "Respondido" });
  expect((await l.done(human)).reply).toBe(human.text);
  l.post({ kind: "close", ticket, last: human.id, text: "" });
  expect(l.view().tickets).toHaveLength(0);
});
it("retains human control in hybrid, resumes only after closing", async () => {
  const l = lab("hybrid", ["ai"]);
  const row = await l.done(l.post({ text: "Quero um atendente" }));
  expect(row).toMatchObject({ route: "deskQueue", calls: 0 });
  const followup = await l.done(l.post({ text: "Olá" }));
  expect(followup.reply).toBeUndefined();
  l.post({ kind: "close", last: followup.id, ticket: row.ticket, text: "" });
  expect((await l.done(l.post())).reply).toBe(answer.text);
});
it("only answers the last of three rapid messages", async () => {
  const l = lab("bots", ["ai"]);
  const all = await Promise.all(["Preciso de ajuda", "com uma aula", "Como funciona?"].map((text) => l.post({ text })).map(l.done));
  expect(l.generate.mock.calls[0][1]).toEqual(["Cliente: Preciso de ajuda", "Cliente: com uma aula"]);
  expect(all.map((r) => r.status)).toEqual(["stale", "stale", "finished"]);
  expect(l.generate).toHaveBeenCalledTimes(1);
});
it.each(["take", "inbound", "settings", "archive"] as const)("drops stale inference after %s", async (change) => {
  let finish!: (value: typeof answer) => void;
  const wait = new Promise<typeof answer>((resolve) => { finish = resolve; });
  const l = lab("hybrid", ["ai"], () => wait);
  const first = l.post();
  await vi.waitFor(() => expect(l.generate).toHaveBeenCalledOnce());
  if (change === "take") l.post({ kind: "take", last: first.id, text: "" });
  if (change === "inbound") l.post({ text: "Oi" });
  if (change === "settings") {
    l.company.policy = { support: "none", automation: [] };
    l.refresh();
    l.company.policy = { support: "hybrid", automation: ["ai"] };
  }
  if (change === "archive") {
    l.board.projects[0].archived = true;
    l.refresh();
    l.board.projects[0].archived = false;
  }
  finish(answer);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const result = await l.done(first);
  expect(result.status).toBe("stale");
  expect(result.reply).toBeUndefined();
});
it("keeps a failed model visible and never fabricates a reply", async () => {
  const l = lab("bots", ["ai"], async () => { throw new Error("offline"); });
  const row = await l.done(l.post());
  expect(row).toMatchObject({ status: "failed", error: "aiError", calls: 1 });
  expect(row.reply).toBeUndefined();
});
it("enforces one local daily budget across scopes and restarts", async () => {
  const l = lab("bots", ["ai"]);
  for (let i = 0; i < l.view().limit; i++) await l.done(l.post({ kind: "work" }));
  l.restart();
  const row = await l.done(l.post({ target: "company/c" }));
  expect(row).toMatchObject({ calls: 0, error: "aiLimit" });
  expect(l.generate).toHaveBeenCalledTimes(l.view().limit);
});

it("keeps context within the same customer, policy and uninterrupted support session", async () => {
  const l = lab("hybrid", ["ai"]);
  await l.done(l.post({ text: "assunto A" }));
  await l.done(l.post({ channel: "telnyx", text: "assunto B" }));
  await l.done(l.post({ target: "company/c", text: "assunto C" }));
  await l.done(l.post({ kind: "work", text: "assunto D" }));
  const followup = await l.done(l.post({ text: "como prossigo?" }));
  expect(followup.ai?.previous).toBe(1);
  expect(l.generate.mock.calls[4][1]).toEqual(["Cliente: assunto A\nAssistente: Resposta de teste"]);
  const row = l.post({ text: "atendente" });
  const held = await l.done(row);
  l.post({ kind: "close", ticket: held.ticket, last: held.id, text: "" });
  await l.done(l.post());
  l.company.policy = { support: "bots", automation: ["ai"] };
  await l.done(l.post());
  expect(l.generate.mock.calls.map((call) => call[1].length)).toEqual([0,0,0,0,1,0,0]);
});

it("applies each resource independently, with explicit empty choices and quiet tasks", async () => {
  const l = lab("bots", ["ai","scripts","webhooks"]);
  l.board.companies![0].flows = {
    question: { model: "qwen2.5:0.5b", scripts: ["owners"], webhooks: ["events","audit"] },
    work: { model: "off", scripts: [], webhooks: [] },
  };
  const project = l.board.projects[0];
  project.flows = { question: { model: "off", webhooks: ["audit"] } };
  const first = await l.done(l.post());
  expect(first).toMatchObject({ calls: 0, owners: { assigned: 0, unassigned: 1 }, destinations: { audit: "received" } });
  expect(first.script ?? first.deadlines ?? first.destinations?.events).toBeUndefined();
  expect((await l.done(l.post({ kind: "work" }))).status).toBe("blocked");
  l.board.companies![0].flows.question!.scripts = ["deadlines"];
  const second = await l.done(l.post());
  expect(second).toMatchObject({ calls: 0, deadlines: { overdue: 1 }, destinations: { audit: "received" } });
  expect(second.owners).toBeUndefined();
  delete project.flows;
  const third = await l.done(l.post());
  expect(third).toMatchObject({ plan: { model: "qwen2.5:0.5b" }, calls: 1, destinations: { events: "received", audit: "received" } });
  const db = new DatabaseSync(l.file);
  const receipts = db.prepare("SELECT payload FROM receipts ORDER BY rowid").all();
  expect(receipts).toHaveLength(4);
  expect(String(receipts[2].payload)).toContain("deadlines");
  expect(String(receipts[3].payload)).not.toContain("deadlines");
  db.close();
  project.policy = { support: "bots", automation: [] };
  const disabled = await l.done(l.post());
  expect(disabled.plan).toMatchObject({ model: "off", scripts: [], webhooks: [] });
  expect(disabled.calls).toBe(0);
});

it("never substitutes a missing bot or sends its data elsewhere", async () => {
  const l = lab("bots", ["ai","webhooks","scripts"]);
  l.board.projects[0].flows = { question: { bot: "missing" } };
  const row = await l.done(l.post());
  expect(row).toMatchObject({ error: "missingActor", calls: 0, status: "failed" });
  expect(row.hook ?? row.reply ?? row.script).toBeUndefined();
  expect(l.generate).not.toHaveBeenCalled();
});

it("invalidates old work when an inherited bot changes", async () => {
  const l = lab("bots", ["ai"]);
  l.board.companies![0].flows = { question: { bot: "maestro" } };
  const row = l.post();
  l.board.companies![0].flows.question!.bot = "other";
  l.refresh();
  expect((await l.done(row)).status).toBe("stale");
  expect(l.generate).not.toHaveBeenCalled();
  await new Promise((resolve) => setTimeout(resolve, 10));
});
