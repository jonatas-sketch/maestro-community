/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { RouteHandler } from "./pass.ts";
import { nativeRoutes } from "./maestro-native.ts";

export function mountMaestro(routes: RouteHandler[], _data: string, _port: number): void {
  if (process.env.MAESTRO_NATIVE !== "1") return;
  if (process.env.MAESTRO_PREVIEW === "1" || process.env.MAESTRO_ACCESS || process.env.MAESTRO_TEAM_ROOT)
    throw new Error("Cannot combine native and preview identities");
  routes.push(...nativeRoutes(_data));
}
