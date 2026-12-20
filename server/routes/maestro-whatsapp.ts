/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { providers } from "../../shared/maestro-whatsapp.ts";
import { filename, Mailbox } from "../maestro-wa/inbox.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const target = { id: z.uuid(), revision: z.int().nonnegative() };
const operation = z.discriminatedUnion("action", [
  z.strictObject({ ...target, action: z.literal("reply"), text: z.string().trim().min(1).max(4000) }),
  z.strictObject({ ...target, action: z.literal("assign"), owner: z.string().max(200) }),
  z.strictObject({ ...target, action: z.literal("take"), human: z.boolean() }),
  z.strictObject({ action: z.literal("simulate"), provider: z.enum(providers) }),
  z.strictObject({ action: z.literal("echo") }),
]);
function simulate(provider: (typeof providers)[number]) {
  const box = new Mailbox(":memory:");
  const line = { id: "test", allowed: ["+12025550101", "+12025550102"], number: "+12025550100", provider };
  box.register(line);
  box.check(line, true, true);
  box.ingest(line, [
    {
      kind: "received",
      peer: "+12025550102",
      external: "test1",
      body: "Oi! Como funciona o atendimento?",
      at: Date.now() - 40000,
    },
    {
      kind: "received",
      peer: "+12025550101",
      external: "test2",
      body: "Olá! Vocês têm horário amanhã às 15h30?",
      at: Date.now() - 5000,
    },
  ]);
  return { box, line, touched: Date.now() };
}
export function whatsAppRoutes(data: string, simulationOnly = false): RouteHandler {
  const file = join(data, filename);
  const demos = new Map<string, ReturnType<typeof simulate>>();
  return async ({ method, path, url, auth, req, res, json, readBody, maestroMember }) => {
    if (path !== "/api/maestro/whatsapp") return PASS;
    if (!maestroMember && !ownerOrAdmin(auth)) return json(res, 403, { error: "Owner access required" });
    res.setHeader("cache-control", "no-store");
    if (method !== "GET" && method !== "POST") return json(res, 405, { error: "Use GET or POST" });
    const parsed = method === "POST" ? operation.safeParse(await readBody(req, 32768)) : undefined;
    if (parsed && !parsed.success) return json(res, 400, { error: "Invalid operation" });
    const op = parsed?.data;
    for (const [key, d] of demos)
      if (d.touched < Date.now() - 1800000) {
        d.box.close();
        demos.delete(key);
      }
    let demo = url.searchParams.get("demo");
    if (op?.action === "simulate") {
      if (demos.size >= 20) {
        const first = demos.keys().next().value!;
        demos.get(first)!.box.close();
        demos.delete(first);
      }
      demo = randomUUID();
      demos.set(demo, simulate(op.provider));
    }
    const fixture = demo !== null ? demos.get(demo) : undefined;
    if (demo !== null && !fixture) return json(res, 410, { error: "Simulation expired" });
    if (fixture) {
      fixture.touched = Date.now();
      fixture.box.check(fixture.line, true, true);
    }
    if (!fixture && (simulationOnly || !existsSync(file)))
      return op
        ? json(res, 409, { error: "Offline" })
        : json(res, 200, { lines: [], contacts: [], messages: [], selected: "", more: false });
    const box = fixture?.box ?? new Mailbox(file, false);
    try {
      const selected = url.searchParams.get("contact") ?? "";
      if (op?.action === "echo") {
        if (!fixture) return json(res, 400, { error: "Simulation only" });
        const peer = box.view(selected).contacts.find((c) => c.id === selected)?.peer;
        if (!peer) return json(res, 400, { error: "Select a conversation" });
        box.ingest(fixture.line, [
          { kind: "app", external: randomUUID(), peer, body: "Vou conferir a agenda pra você.", at: Date.now() },
        ]);
      } else if (op && op.action !== "simulate" && !box.change(op, !!fixture)) {
        return json(res, 409, { error: "Refresh the conversation" });
      }
      const limit = Math.min(1000, Math.max(50, parseInt(url.searchParams.get("limit") ?? "") || 50));
      return json(res, 200, { ...box.view(selected, limit), demo: demo ?? undefined });
    } finally {
      if (!fixture) box.close();
    }
  };
}
