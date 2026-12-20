/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { Portfolio, PortfolioChange } from "../../shared/maestro.ts";
import { cardSituation } from "../../shared/maestro-flows.ts";
import { profiles } from "./resources.ts";
import { targets } from "../../shared/maestro-operations.ts";
import { providers } from "../../shared/maestro-whatsapp.ts";
import type { RouteContext } from "../routes/pass.ts";
import { openEngine, Rejected } from "./engine.ts";

const command = z.strictObject({
  id: z.uuid(), target: z.string().max(64), channel: z.enum(["local", ...providers]),
  kind: z.enum(["message","work","take","answer","close"]),
  text: z.string().trim().max(600), ticket: z.int().positive().optional(), last: z.uuid().optional(),
  revision: z.int().nonnegative(),
}).refine((op) => {
  if (op.kind === "work" || op.kind === "message")
    return !op.ticket && !op.last && !!op.text && (op.kind !== "work" || op.channel === "local");
  return !!op.last && (op.kind === "take" || !!op.ticket) && (op.kind === "answer" ? !!op.text : !op.text);
});

export function localOperations(data: string, read: () => Portfolio, dir = tmpdir()) {
  let instance: ReturnType<typeof openEngine> | undefined;
  function engine() {
    return instance ??= openEngine(join(data, "maestro-operations.sqlite"), read, dir, undefined, () => profiles(data));
  }
  return {
    converse(...args: Parameters<ReturnType<typeof openEngine>["converse"]>) {
      return engine().converse(...args);
    },
    async handle({ method, req, res, json, url, readBody }: RouteContext) {
      if (method !== "GET" && method !== "POST") return json(res, 405, { error: "Invalid method" });
      const parsed = method === "POST" ? command.safeParse(await readBody(req, 8192)) : undefined;
      if (parsed && !parsed.success) return json(res, 400, { error: "Invalid operation" });
      const board = read();
      const id = parsed?.data?.target ?? url.searchParams.get("target");
      const target = targets(board).find((t) => t.key === id);
      if (!target) return json(res, 404, { error: "Invalid scope" });
      if (parsed?.data) {
        const { revision, ...op } = parsed.data;
        if (revision !== board.revision) return json(res, 409, { error: "Reload the portfolio" });
        try {
          engine().accept(op, board, target);
        } catch (error) {
          if (error instanceof Rejected) return json(res, 409, { error: "Reload the operation" });
          throw error;
        }
      }
      return json(res, 200, { ...engine().view(target), revision: board.revision });
    },
    changed(edit: PortfolioChange, board: Portfolio) {
      if (edit.kind !== "card") {
        instance?.stopOld(board);
        return;
      }
      const target = targets(board).find((t) => t.key === "project/" + edit.after.project);
      const enabled = target?.policy.automation;
      if (!target || !Array.isArray(enabled) || !enabled.length) return;
      engine().accept({
        id: randomUUID(), target: target.key, channel: "local", kind: "card",
        text: edit.after.title, stage: edit.after.stage, trigger: cardSituation(edit.after.stage, edit.before?.stage),
      }, board, target);
    },
  };
}
