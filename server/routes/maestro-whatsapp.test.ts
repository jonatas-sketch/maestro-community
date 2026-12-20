/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { Inbox } from "../../shared/maestro-whatsapp.ts";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { json, readBody } from "../harness/http.ts";
import { whatsAppRoutes } from "./maestro-whatsapp.ts";
import { Mailbox, filename } from "../maestro-wa/inbox.ts";

const cleanup: Array<() => void> = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()?.();
});
async function preview() {
  const data = mkdtempSync(join(tmpdir(), "maestro-"));
  cleanup.push(() => rmSync(data, { recursive: true, force: true }));
  const route = whatsAppRoutes(data);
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
    read: (body?: object, params = "") =>
      fetch(
        "http://127.0.0.1:" + addr.port + "/api/maestro/whatsapp?" + params,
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
it("limits access, never creates a live store during simulations and rejects invalid demo IDs", async () => {
  const { data, read } = await preview();
  expect((await read(undefined, "restricted")).status).toBe(403);
  expect((await read({ action: "simulate", provider: "meta" }, "restricted")).status).toBe(403);
  const result = (await (await read({ action: "simulate", provider: "meta" })).json()) as Inbox;
  expect(result.contacts.length).toBe(2);
  expect((await read({ action: "echo" }, "demo=bad")).status).toBe(410);
  const { id, revision } = result.contacts[0];
  const op = { action: "reply", id, revision, text: "simulação" };
  expect((await read(op)).status).toBe(409);
  const response = await read(op, "demo=" + result.demo + "&contact=" + id);
  expect(((await response.json()) as Inbox).messages.at(-1)?.state).toBe("simulated");
  expect(((await (await read()).json()) as Inbox).lines).toEqual([]);
  expect(existsSync(join(data, filename))).toBe(false);
});
it("separates actual pilot spaces and checks the latest revision and recipient on disk", async () => {
  const { data, read } = await preview();
  const second = await preview();
  const line = { id: "test", number: "+12025550100", provider: "meta" as const, allowed: ["+12025550101"] };
  const box = new Mailbox(join(data, filename));
  cleanup.push(() => box.close());
  box.register(line);
  box.check(line, true, true);
  box.ingest(line, [{ kind: "received", peer: line.allowed[0], at: Date.now(), external: "1", body: "test" }]);
  const result = (await (await read()).json()) as Inbox;
  const { id, revision } = result.contacts[0];
  const op = { action: "reply", id, revision, text: "response" };
  expect((await second.read(op)).status).toBe(409);
  expect((await read({ ...op, peer: "+12025550103" })).status).toBe(400);
  expect((await read({ action: "echo" })).status).toBe(400);
  expect((await read({ action: "assign", owner: "agent", id, revision })).status).toBe(200);
  expect((await read(op)).status).toBe(409);
  expect((await read({ ...op, revision: revision + 1 })).status).toBe(200);
  expect(box.next(line)).toMatchObject({ body: "response", peer: line.allowed[0] });
  expect(box.next(line)).toBeUndefined();
});
