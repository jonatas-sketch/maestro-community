/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const page = join(root, "dist/index.html");
const server = join(root, "dist-server/index.js");
const { values, positionals } = parseArgs({
  allowPositionals: true, options: {
    workspace: { type: "string", default: "default" }, port: { type: "string", default: "19760" },
    help: { type: "boolean" }
  }
});
process.chdir(root);
if (values.help) {
  console.log("pnpm maestro:build\npnpm maestro [--workspace default] [--port 19760]\npnpm maestro:pair [--port 19760]");
  process.exit(0);
}
if (Number(process.versions.node.split(".")[0]) < 24) throw Error("Node 24+ required");
if (positionals.length === 1 && positionals[0] === "build") {
  for (const [command, args] of [[process.execPath, ["node_modules/vite/bin/vite.js", "build"]], [process.execPath, ["scripts/bundle-server.mjs"]]]) {
    const job = spawnSync(command, args, { stdio: "inherit" });
    if (job.error) throw job.error;
    if (job.status !== 0) process.exit(job.status ?? 1);
  }
  const html = readFileSync(page, "utf8");
  if (!html.includes('<html lang="en"')) throw Error("Missing Maestro HTML entry point");
  writeFileSync(page, html.replace('<html lang="en"', '<html data-maestro-native lang="en"'));
  process.exit(0);
}
const pairing = positionals.length === 1 && positionals[0] === "pair";
if ((!pairing && positionals.length) || !/^[a-z0-9][a-z0-9_-]{0,40}$/.test(values.workspace)) throw Error("Invalid workspace");
const port = Number(values.port);
if (!Number.isInteger(port) || port < 1024 || port > 65534) throw Error("Invalid port");
if (!existsSync(server) || !existsSync(page) || !readFileSync(page,"utf8").includes("data-maestro-native"))
  throw Error("Run pnpm maestro:build first.");
if (pairing) {
  if (!process.stdout.isTTY) throw Error("Open an interactive terminal to pair this browser.");
  const base = "http://127.0.0.1:" + port;
  const local = async (path, body) => {
    const response = await fetch(base + path, {
      method: body ? "POST" : "GET", headers: {"content-type":"application/json","x-openmausbot-cli":"1"},
      body: body && JSON.stringify(body), redirect:"error", signal:AbortSignal.timeout(6000),
    });
    if (!response.ok) throw Error("Cannot pair. Check the Maestro process and port.");
    return response.json();
  };
  const desk = await local("/api/maestro/native");
  if (typeof desk.name !== "string" || !Array.isArray(desk.spaces)) throw Error("Unexpected workspace");
  const pair = await local("/api/auth/pairing",{ label:"Maestro · Browser",ttlMs:120000 });
  if (!/^[A-Za-z0-9-]+$/.test(pair.code ?? "")) throw Error("Invalid pairing response");
  console.log("Maestro · " + desk.name + " · private owner link · 2 min\n" + base + "/pair#code=" + pair.code);
  process.exit(0);
}
process.umask(0o077);
const home = realpathSync(homedir());
const base = resolve(home, ".maestro-community");
const data = join(base, values.workspace);
for (const path of [base, data]) {
  if (!existsSync(path)) mkdirSync(path, {mode:0o700});
  const stat = lstatSync(path);
  if (!stat.isDirectory() || realpathSync(path) !== path || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077))))
    throw Error("Maestro needs a private directory owned by the current user");
}
const lock = join(data, "maestro-instance.sqlite");
if (existsSync(lock) && !lstatSync(lock).isFile()) throw Error("Invalid workspace lock");
const instance = new DatabaseSync(lock);
try {
  instance.exec("BEGIN EXCLUSIVE");
} catch (error) {
  instance.close();
  throw new Error("Cannot lock workspace. Check for another running Maestro.", {cause:error});
}
process.once("exit", () => instance.close());
for (const key of Object.keys(process.env)) if (/^(OMB_|OGB_|MAESTRO_)/.test(key) &&
  !["MAESTRO_LOCAL_MODEL","MAESTRO_SMALL_MODEL","MAESTRO_TEAM_LLAMA","MAESTRO_WORKSPACES"].includes(key)) delete process.env[key];
process.env.MAESTRO_WORKSPACES ??= JSON.stringify({name:values.workspace === "default" ? "Maestro" : values.workspace,spaces:[]});
Object.assign(process.env, {
  MAESTRO_NATIVE:"1", OMB_DATA_DIR:data, OMB_STATIC_DIR:join(root,"dist"),
  OMB_PORT:String(port), OMB_WEBHOOK_PORT:String(port+1), OMB_LAN:"0", OMB_DISABLE_ANNOUNCEMENTS:"1", OMB_DISABLE_MODEL_MANIFEST_FETCH:"1", DO_NOT_TRACK:"1", NODE_ENV:"production"
});
console.log("Maestro · http://127.0.0.1:" + port + "/");
console.log("First access · node scripts/maestro.mjs pair --port " + port + " (second terminal)");
await import("../dist-server/index.js");
