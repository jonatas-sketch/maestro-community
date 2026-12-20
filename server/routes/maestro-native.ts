/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { NativeDesk } from "../../shared/maestro-native.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { maestroModule } from "./maestro.ts";
import { whatsAppRoutes } from "./maestro-whatsapp.ts";
import { PASS, type RouteHandler } from "./pass.ts";

const name = z.string().trim().min(1).max(80);
const origin = z.string().max(512).refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return value === url.origin && (url.protocol === "https:" ||
    (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)));
});
const place = z.strictObject({ name, origin });
const manifest = z.strictObject({ name, spaces: z.array(place).max(100) });

export function nativeDeskConfig(raw?: string): NativeDesk {
  const descriptor = manifest.parse(raw === undefined ? { name: "Maestro", spaces: [] } : JSON.parse(raw));
  if (new Set(descriptor.spaces.map((s) => s.origin)).size !== descriptor.spaces.length) throw Error("Duplicate workspace");
  return descriptor;
}

export function nativeRoutes(data: string): RouteHandler[] {
  const settings = nativeDeskConfig(process.env.MAESTRO_WORKSPACES);
  const describe: RouteHandler = async ({ path, method, res, json, auth }) => {
    if (path !== "/api/maestro/native") return PASS;
    res.setHeader("cache-control", "private, no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Owner access required" });
    if (method !== "GET") return json(res, 405, { error: "Use GET" });
    return json(res, 200, settings);
  };
  const sockets = mkdtempSync(join(tmpdir(), "mst-"));
  process.once("exit", () => {
    try { rmdirSync(sockets); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Maestro socket directory still in use");
    }
  });
  return [describe, maestroModule(data, sockets).route, whatsAppRoutes(data, true)];
}
