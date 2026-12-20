/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { stages, nameKey, supportModes, tools, type Portfolio, type PortfolioChange } from "../../shared/maestro.ts";
import { writeFileAtomic } from "../atomic.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { situations, models, hooks, scripts } from "../../shared/maestro-flows.ts";
import { resources, validSelection } from "../maestro-run/resources.ts";
import { localOperations } from "../maestro-run/routes.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const identifier = z.string().min(1).max(256);
const ref = z.string().max(256);
const legacyProject = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(100),
  group: ref,
  archived: z.boolean(),
});
const card = z.strictObject({
  id: z.uuid(),
  project: z.uuid(),
  title: z.string().trim().min(1).max(200),
  owner: ref,
  date: z.union([z.literal(""), z.iso.date()]),
  stage: z.enum(stages),
  notes: z.string().max(5000),
  source: z.strictObject({ room: identifier, thread: identifier, message: identifier.optional() }).optional(),
  clip: z
    .strictObject({
      name: identifier,
      bytes: z.int().nonnegative(),
      modified: z.int().nonnegative(),
      cues: z.array(z.strictObject({ at: z.number().nonnegative(), text: z.string().trim().min(1).max(600) })).max(250),
    })
    .optional(),
});
export const portfolio = z
  .strictObject({
    revision: z.int().nonnegative(),
    projects: z.array(legacyProject).max(250),
    cards: z.array(card).max(3000),
  })
  .refine((data) => {
    const projects = new Set(data.projects.map((p) => p.id));
    const cards = new Set(data.cards.map((c) => c.id));
    return (
      projects.size === data.projects.length &&
      cards.size === data.cards.length &&
      data.cards.every((c) => projects.has(c.project))
    );
  });

export function readPortfolio(file: string): Portfolio {
  try {
    return portfolio.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return { revision: 0, projects: [], cards: [] };
  }
}

const automation = z.union([
  z.literal("pending"),
  z.array(z.enum(tools)).max(tools.length).refine((a) => new Set(a).size === a.length),
]);
const overrides = z.strictObject({
  bot: z.string().min(1).max(128).optional(),
  model: z.enum(models).optional(),
  scripts: z.array(z.enum(scripts)).max(scripts.length).refine((a) => new Set(a).size === a.length).optional(),
  webhooks: z.array(z.enum(hooks)).max(hooks.length).refine((a) => new Set(a).size === a.length).optional(),
}).refine((r) => Object.keys(r).length > 0);
const flows = z.partialRecord(z.enum(situations), overrides).optional();
const company = z.strictObject({
  flows,
  id: z.uuid(),
  name: legacyProject.shape.name,
  policy: z.strictObject({ support: z.enum(supportModes), automation }),
});
const project = legacyProject.extend({
  flows,
  companyId: z.uuid().optional(),
  policy: z.strictObject({
    support: z.union([z.enum(supportModes), z.literal("inherit")]),
    automation: z.union([automation, z.literal("inherit")]),
  }).optional(),
}).refine((p) => !!p.companyId || (p.policy?.support !== "inherit" && p.policy?.automation !== "inherit"));

const change = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("company"), before: company.nullable(), after: company }),
  z.strictObject({ kind: z.literal("project"), before: project.nullable(), after: project, parent: company.nullable() }),
  z.strictObject({ kind: z.literal("card"), before: card.nullable(), after: card }),
]);

const catalog = z.strictObject({
  revision: z.int().nonnegative(),
  companies: z.array(company).max(250),
  projects: z.array(project).max(250),
  cards: z.array(card).max(3000),
}).refine(({ companies, projects, cards }) => {
  const businesses = new Set(companies.map((c) => c.id));
  const jobs = new Set(projects.map((p) => p.id));
  return businesses.size === companies.length &&
    jobs.size === projects.length &&
    new Set(companies.map((c) => nameKey(c.name))).size === companies.length &&
    new Set(cards.map((c) => c.id)).size === cards.length &&
    projects.every((p) => !p.companyId || businesses.has(p.companyId)) &&
    cards.every((c) => jobs.has(c.project));
});
const record = z.strictObject({ version: z.literal(2), base: z.string().length(64), board: catalog });

function upsert<T extends { id: string }>(items: T[], item: T) {
  const i = items.findIndex((entry) => entry.id === item.id);
  if (i < 0) items.push(item);
  else items[i] = item;
}

function apply(board: z.infer<typeof catalog>, edit: PortfolioChange) {
  const { companies, projects, cards } = board;
  const items = edit.kind === "company" ? companies : edit.kind === "project" ? projects : cards;
  const current = items.find((item) => item.id === edit.after.id) ?? null;
  if (!isDeepStrictEqual(current, edit.before)) return "conflict";
  switch (edit.kind) {
    case "company":
      if (companies.some((c) => c.id !== edit.after.id && nameKey(c.name) === nameKey(edit.after.name))) return "duplicate";
      upsert(companies, edit.after);
      break;
    case "project": {
      const item = edit.after;
      const parent = companies.find((c) => c.id === item.companyId) ?? null;
      if (item.companyId && !parent) return "invalid";
      if (!isDeepStrictEqual(parent, edit.parent)) return "conflict";
      if (projects.some((p) => p.id !== item.id && p.companyId === item.companyId && nameKey(p.name) === nameKey(item.name))) return "duplicate";
      upsert(projects, item);
      break;
    }
    case "card":
      upsert(cards, edit.after);
      break;
  }
  board.revision++;
  return catalog.safeParse(board).success ? "ok" : "invalid";
}

export function maestroRoutes(data: string): RouteHandler {
  return maestroModule(data).route;
}

export function maestroModule(data: string, sockets?: string) {
  const legacy = join(data, "maestro-projects.json");
  const file = join(data, "maestro-portfolio-v2.json");
  const endpoint = "/api/maestro/projects";
  const v3 = join(data, "maestro-portfolio-v3.json");
  const next = record.extend({ version: z.literal(3), previous: z.string().length(64) });
  function snapshot() {
    const original = readPortfolio(legacy);
    const base = createHash("sha256").update(JSON.stringify(original)).digest("hex");
    const older = existsSync(file) ? readFileSync(file, "utf8") : "";
    const previous = createHash("sha256").update(older).digest("hex");
    const saved = existsSync(v3) ? next.parse(JSON.parse(readFileSync(v3, "utf8")))
      : older ? record.parse(JSON.parse(older)) : undefined;
    const conflict = saved && (saved.base !== base || (saved.version === 3 && saved.previous !== previous));
    return { original, saved, base, previous, conflict };
  }
  const ops = sockets || (process.env.MAESTRO_RUNTIME === "local" && process.env.MAESTRO_PREVIEW === "1")
    ? localOperations(data, () => {
        const { original, saved, conflict } = snapshot();
        if (conflict) throw new Error("Original portfolio changed");
        return saved?.board ?? original;
      }, sockets)
    : undefined;
  const route: RouteHandler = async (ctx) => {
    const { method, path, auth, req, res, json, readBody } = ctx;
    const single = path === endpoint + "/changes";
    const operations = path === "/api/maestro/operations" && ops;
    const choices = path === "/api/maestro/resources" && ops;
    if (!choices && !operations && !single && path !== endpoint) return PASS;
    if (!ctx.maestroMember && !ownerOrAdmin(auth)) return json(res, 403, { error: "Owner access required" });
    res.setHeader("cache-control", "no-store");
    if (operations) return operations.handle(ctx);
    if (choices) return method === "GET" ? json(res, 200, resources(data)) : json(res, 405, { error: "Invalid method" });
    if (method !== "POST" && (single || method !== "GET")) return json(res, 405, { error: "Invalid method" });
    const body = method === "POST" ? await readBody(req, 2 * 1024 * 1024) : undefined;
    // Keep comparison and replacement synchronous within the single workspace writer.
    const { original, saved, base, previous, conflict } = snapshot();
    if (conflict) return json(res, 409, { error: "Original portfolio changed" });
    if (method === "GET") return json(res, 200, saved?.board ?? original);
    if (!single) {
      if (saved) return json(res, 409, { error: "Reload the app" });
      const parsed = portfolio.safeParse(body);
      if (!parsed.success) return json(res, 400, { error: "Invalid project data" });
      if (original.revision !== parsed.data.revision) return json(res, 409, { error: "Reload the project list" });
      parsed.data.revision++;
      writeFileAtomic(legacy, JSON.stringify(parsed.data), { mode: 0o600 });
      return json(res, 200, parsed.data);
    }
    const edit = change.safeParse(body);
    if (!edit.success) return json(res, 400, { error: "Invalid change" });
    if (edit.data.kind !== "card" && edit.data.after.flows &&
      (!ops || !validSelection(data, edit.data.before?.flows, edit.data.after.flows))) {
      return json(res, 400, { error: "Unavailable workflow resource" });
    }
    const board = saved?.board ?? catalog.parse({ ...original, companies: [] });
    const result = apply(board, edit.data);
    if (result !== "ok") return json(res, result === "conflict" ? 409 : result === "duplicate" ? 422 : 400, { error: result });
    const upgraded = saved?.version === 3 || (edit.data.kind !== "card" && !!edit.data.after.flows);
    const content = JSON.stringify(upgraded ? { version: 3, previous, base, board } : { version: 2, base, board });
    if (Buffer.byteLength(content) > 4 * 1024 * 1024) return json(res, 413, { error: "Portfolio too large" });
    writeFileAtomic(upgraded ? v3 : file, content, { mode: 0o600 });
    if (ops && !isDeepStrictEqual(edit.data.before, edit.data.after)) {
      try {
        ops.changed(edit.data, board);
      } catch {
        console.error("Maestro saved the portfolio but failed to start local operations");
        return json(res, 200, { ...board, operationFailed: true });
      }
    }
    return json(res, 200, board);
  };
  return { route, ops };
}
