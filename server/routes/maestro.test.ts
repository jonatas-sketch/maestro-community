/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { RunView } from "../../shared/maestro-operations.ts";
import { json, readBody } from "../harness/http.ts";
import { maestroRoutes, portfolio, readPortfolio } from "./maestro.ts";

const cleanup: Array<() => void> = [];
afterEach(() => {
  vi.unstubAllEnvs();
  while (cleanup.length) cleanup.pop()?.();
});
async function preview() {
  const data = mkdtempSync(join(tmpdir(), "maestro-"));
  cleanup.push(() => rmSync(data, { recursive: true, force: true }));
  const route = maestroRoutes(data);
  const srv = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://127.0.0.1");
    await route({
      req,
      res,
      url,
      path: url.pathname,
      method: req.method!,
      auth: {
        kind: "loopback",
        scopes: ["client", "admin"],
        trust: url.searchParams.has("restricted") ? "service" : undefined,
      },
      json,
      readBody,
    });
    if (!res.writableEnded) res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
  cleanup.push(() => {
    srv.closeAllConnections();
    srv.close();
  });
  const addr = srv.address();
  if (!addr || typeof addr === "string") throw new Error("Missing address");
  return {
    data,
    operate: (target: string, body?: object, limited = false) =>
      fetch("http://127.0.0.1:" + addr.port + "/api/maestro/operations?target=" + encodeURIComponent(target) +
        (limited ? "&restricted" : ""), body ? {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
        } : {}),
    change: (body: object, limited = false) =>
      fetch("http://127.0.0.1:" + addr.port + "/api/maestro/projects/changes" + (limited ? "?restricted" : ""), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    read: (body?: object, limited = false) =>
      fetch(
        "http://127.0.0.1:" + addr.port + "/api/maestro/projects" + (limited ? "?restricted" : ""),
        body
          ? {
              method: "POST",
              body: JSON.stringify(body),
              headers: { "content-type": "application/json" },
            }
          : {},
      ),
  };
}
const project = { id: randomUUID(), name: "Revisão", group: "", archived: false };
const card = {
  id: randomUUID(),
  title: "Revisar capa",
  stage: "review",
  project: project.id,
  owner: "agent",
  date: "2027-01-03",
  notes: "",
  source: { room: "room", thread: "thread", message: "message" },
  clip: { name: "video.mp4", bytes: 100, modified: 123, cues: [{ at: 4.5, text: "Título" }] },
};
const board = { revision: 0, projects: [project], cards: [card] };
it("saves links and timecodes only inside the selected workspace", async () => {
  const a = await preview(),
    b = await preview();
  expect((await a.read(board)).status).toBe(200);
  expect(readPortfolio(join(a.data, "maestro-projects.json"))).toEqual({ ...board, revision: 1 });
  expect(await (await b.read()).json()).toEqual({ revision: 0, projects: [], cards: [] });
});
it("denies service access to both reads and writes", async () => {
  const a = await preview();
  expect((await a.read(undefined, true)).status).toBe(403);
  expect((await a.read(board, true)).status).toBe(403);
});
it("protects the first edit when two pages save the same revision", async () => {
  const a = await preview();
  const results = await Promise.all([a.read(board), a.read({ ...board, cards: [] })]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await (await a.read()).json()).toMatchObject({ revision: 1 });
});
it("rejects orphaned tasks, duplicates, invalid dates and executable fields", () => {
  for (const entry of [
    { ...board, projects: [] },
    { ...board, cards: [card, card] },
    { ...board, projects: [project, project] },
    { ...board, cards: [{ ...card, date: "2026-02-31" }] },
    { ...board, cards: [{ ...card, command: "run" }] },
  ]) {
    expect(portfolio.safeParse(entry).success).toBe(false);
  }
});
it("never substitutes a blank project list for corrupt data", async () => {
  const a = await preview(),
    path = join(a.data, "maestro-projects.json");
  writeFileSync(path, "broken");
  expect(() => readPortfolio(path)).toThrow();
  expect(readFileSync(path, "utf8")).toBe("broken");
});

const company = { id: randomUUID(), name: "Agência", policy: { support: "helpdesk", automation: ["webhooks", "ai"] } };
const create = { kind: "company", before: null, after: company };
const linked = { ...project, companyId: company.id, policy: { support: "inherit", automation: ["scripts"] } };
const insert = { kind: "project", before: null, after: linked, parent: company };

it("upgrades on first edit, keeping the previous file, all links and cues, and rejecting stale bulk saves", async () => {
  const a = await preview();
  const file = join(a.data, "maestro-projects.json");
  const original = JSON.stringify(board);
  writeFileSync(file, original);
  expect(await (await a.read()).json()).toEqual(board);
  expect((await a.change(create)).status).toBe(200);
  expect((await a.change({ ...insert, before: project })).status).toBe(200);
  expect(await (await a.read()).json()).toEqual({
    revision: 2, projects: [linked], companies: [company], cards: [card],
  });
  expect((await a.read({ ...board, revision: 2 })).status).toBe(409);
  expect(readFileSync(file, "utf8")).toBe(original);
  writeFileSync(file, JSON.stringify({ ...board, revision: 1 }));
  expect((await a.read()).status).toBe(409);
  expect((await a.change(create)).status).toBe(409);
});

it("persists two edits from a common snapshot, but rejects a stale change to the same card", async () => {
  const a = await preview();
  const second = { ...project, id: randomUUID(), name: "Outra equipe" };
  const b = { ...card, id: randomUUID(), project: second.id };
  expect((await a.read({ ...board, cards: [card, b], projects: [project, second] })).status).toBe(200);
  const first = { kind: "card", before: card, after: { ...card, stage: "done" } };
  const other = { kind: "card", before: b, after: { ...b, stage: "doing" } };
  const results = await Promise.all([a.change(first), a.change(other)]);
  expect(results.map((r) => r.status)).toEqual([200, 200]);
  expect((await a.change({ ...first, after: { ...card, stage: "todo" } })).status).toBe(409);
  expect(await (await a.read()).json()).toMatchObject({ cards: [first.after, other.after] });
});

it("keeps companies in the authorized workspace, checks parent snapshots and enforces names per company", async () => {
  const a = await preview(), other = await preview();
  expect((await a.change(create, true)).status).toBe(403);
  expect((await a.change(create)).status).toBe(200);
  expect((await other.change(insert)).status).toBe(400);
  expect((await a.change(insert)).status).toBe(200);
  const duplicate = { ...company, id: randomUUID(), name: " AGENCIA " };
  expect((await a.change({ ...create, after: duplicate })).status).toBe(422);
  const item = { ...linked, id: randomUUID() };
  expect((await a.change({ ...insert, after: item })).status).toBe(422);
  const branch = { ...duplicate, name: "Vídeo" };
  expect((await a.change({ ...create, after: branch })).status).toBe(200);
  expect((await a.change({ ...insert, parent: branch, after: { ...item, companyId: branch.id } })).status).toBe(200);
  const changed = { ...company, policy: { support: "hybrid", automation: [] } };
  expect((await a.change({ ...create, before: company, after: changed })).status).toBe(200);
  expect((await a.change({ ...insert, before: linked })).status).toBe(409);
  expect((await a.change({ ...insert, before: linked, parent: changed })).status).toBe(200);
});

it("only accepts explicit preferences and valid relationships", async () => {
  const a = await preview();
  for (const policy of [
    { support: "inherit", automation: [] },
    { support: "bots", automation: "inherit" },
    { support: "none", automation: ["scripts", "scripts"] },
    { support: "other", automation: [] },
    { support: "hybrid", automation: ["unknown"] },
    { support: "helpdesk", automation: ["webhooks"], url: "https://example.invalid" },
    { support: "bots", automation: ["scripts"], command: "blocked" },
  ]) {
    expect((await a.change({ ...create, after: { ...company, policy } })).status).toBe(400);
  }
  expect((await a.change({ ...insert, parent: null, after: { ...linked, companyId: undefined } })).status).toBe(400);
  expect((await a.change({ kind: "card", before: null, after: card })).status).toBe(400);
  expect(await (await a.read()).json()).toEqual({ revision: 0, projects: [], cards: [] });
});

it("exposes local operations only when both preview and execution are enabled", async () => {
  for (const [mode, gate] of [["0", "local"], ["1", ""]]) {
    vi.stubEnv("MAESTRO_PREVIEW", mode);
    vi.stubEnv("MAESTRO_RUNTIME", gate);
    const a = await preview();
    expect((await a.operate("project/" + project.id)).status).toBe(404);
  }
});

it("checks access, rejects injected settings and uses the latest server-side policy", async () => {
  vi.stubEnv("MAESTRO_PREVIEW", "1");
  vi.stubEnv("MAESTRO_RUNTIME", "local");
  const a = await preview();
  const after = { ...project, policy: { support: "none", automation: ["scripts"] } };
  const target = "project/" + project.id;
  const body = { kind: "message", revision: 1, id: randomUUID(), target, text: "Oi", channel: "local" };
  expect((await a.change({ kind: "project", parent: null, before: null, after })).status).toBe(200);
  expect((await a.operate(target, undefined, true)).status).toBe(403);
  expect((await a.operate(target, body, true)).status).toBe(403);
  for (const patch of [{ policy: { support: "bots" } }, { kind: "card" }, { channel: "unknown" },
    { url: "https://example.invalid" }, { command: "id" }, { text: " " }, { kind: "answer" }]) {
    expect((await a.operate(target, { ...body, ...patch })).status).toBe(400);
  }
  expect((await a.operate(target, { ...body, revision: 0 })).status).toBe(409);
  expect((await a.operate(target, { ...body, target: "company/" + project.id })).status).toBe(404);
  for (let n = 0; n < 2; n++) {
    const view = await (await a.operate(target, body)).json() as RunView;
    expect(view.history).toHaveLength(1);
    expect(view.history[0]).toMatchObject({ status: "blocked", calls: 0, route: "held" });
  }
  expect((await a.operate(target, { ...body, text: "repeat" })).status).toBe(409);
  const event = { kind: "card", before: null, after: card };
  expect((await a.change(event)).status).toBe(200);
  expect((await a.change(event)).status).toBe(409);
  const view = await (await a.operate(target)).json() as RunView;
  expect(view.history).toHaveLength(2);
  expect(view.history[0]).toMatchObject({ kind: "card", stage: "review", calls: 0,
    script: { tasks: 1, open: 1, review: 1 } });
  expect(JSON.stringify(view)).not.toContain("video.mp4");
  expect((await a.change({ kind: "project", parent: null, before: after, after: { ...after, archived: true } })).status).toBe(200);
  expect((await a.operate(target)).status).toBe(404);
});

it("keeps v2 intact, rejects foreign capabilities and chooses card triggers from saved stage changes", async () => {
  vi.stubEnv("MAESTRO_PREVIEW", "1");
  vi.stubEnv("MAESTRO_RUNTIME", "local");
  const a = await preview();
  writeFileSync(join(a.data, "bots.json"), JSON.stringify([
    { id: "p1", name: "Suporte", section: "Equipe", soul: "private-profile" },
    { id: "p2", name: "Disabled", hidden: true },
  ]));
  const owner = { id: randomUUID(), name: "Example", policy: { support: "hybrid", automation: ["scripts"] } };
  const item = { ...project, companyId: owner.id, policy: { support: "inherit", automation: "inherit" } };
  const target = "project/" + project.id;
  expect((await a.change({ kind: "company", before: null, after: owner })).status).toBe(200);
  expect((await a.change({ kind: "project", parent: owner, before: null, after: item })).status).toBe(200);
  const prior = join(a.data,"maestro-portfolio-v2.json");
  const previous = readFileSync(prior, "utf8");
  for (const flows of [
    { review: { url: "https://example.invalid" } }, { review: { bot: "p2" } }, { review: { bot: "p3" } },
    { review: { scripts: ["shell"] } }, { review: { scripts: ["owners","owners"] } }, { bogus: { bot: "p1" } },
    { work: { model: "external" } }, { question: { webhooks: ["external"] } },
  ]) {
    expect((await a.change({ kind: "company", before: owner, after: { ...owner, flows } })).status).toBe(400);
  }
  const changed = { ...owner, flows: { review: { bot: "p1", scripts: ["owners"] },
    completed: { scripts: ["deadlines"] }, changed: { scripts: [] } } };
  expect((await a.change({ kind: "company", before: owner, after: changed })).status).toBe(200);
  expect((await a.change({ kind: "project", parent: owner, before: item, after: item })).status).toBe(409);
  let before: typeof card | null = null;
  for (const [stage, situation] of [["todo","created"],["doing","changed"],["review","review"],["done","completed"]]) {
    const after = { ...card, stage };
    expect((await a.change({ kind: "card", before, after })).status).toBe(200);
    const view = await (await a.operate(target)).json() as RunView;
    const run = view.history[0];
    expect(run.plan?.situation).toBe(situation);
    if (situation === "changed") expect(run.status).toBe("blocked");
    if (situation === "review") {
      expect(run.plan?.actor?.name).toBe("Suporte");
      expect(run.owners?.assigned).toBe(1);
      expect(JSON.stringify(view)).not.toContain("private-profile");
    }
    if (situation === "completed") expect(run.deadlines?.overdue).toBe(0);
    before = after;
  }
  expect(readFileSync(prior, "utf8")).toBe(previous);
  writeFileSync(prior, previous + " ");
  expect((await a.read()).status).toBe(409);
});
