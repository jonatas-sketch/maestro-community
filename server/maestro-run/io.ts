/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, rmdirSync, rmSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import type { Hook, Model } from "../../shared/maestro-flows.ts";
import type { Execution } from "../../shared/maestro-operations.ts";

function http(socketPath: string, path: string, data?: string, timeout = 2500): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = request({
      socketPath, path, agent: false, method: data ? "POST" : "GET",
      headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(timeout),
    }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
        if (body.length > 65536) res.destroy(new Error("Response too large"));
      });
      res.once("error", reject);
      res.once("end", () => {
        if (res.statusCode === 200 || res.statusCode === 202) resolve(body);
        else reject(new Error("Local service unavailable"));
      });
    });
    req.once("error", reject);
    req.end(data);
  });
}

// HTTP over a private Unix socket. The receiver accepts only the exact pending events.
export function localHooks(receive: (id: string, body: string) => void, dir = tmpdir()) {
  const socket = join(dir, "hooks.sock");
  const pending = new Map<string, string>();
  let started: Promise<unknown> | undefined;
  const server = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("error", () => res.destroy());
    req.on("data", (part) => {
      body += part;
      if (body.length > 4096) req.destroy();
    });
    req.once("end", () => {
      const id = pending.get(req.url + body);
      if (req.method !== "POST" || !id) return res.writeHead(400).end();
      try {
        receive(id, body);
        res.writeHead(202).end(id);
      } catch {
        res.writeHead(500).end();
      }
    });
  });
  return {
    async deliver(run: Execution, destination: Hook) {
      if (!started) {
        rmSync(socket, { force: true });
        server.listen(socket);
        server.unref();
        started = once(server, "listening").catch((err) => { started = undefined; throw err; });
      }
      await started;
      const { id, target, channel, kind, at, route, script } = run;
      const path = "/" + destination;
      const receipt = destination === "events" ? id : id + "/" + destination;
      const payload = JSON.stringify(destination === "audit"
        ? { id, target, at, route, situation: run.plan?.situation, bot: run.plan?.bot, model: run.plan?.model }
        : { id, target, channel, kind, at, route, script, deadlines: run.deadlines, owners: run.owners });
      pending.set(path + payload, receipt);
      try {
        if (await http(socket, path, payload) !== receipt) throw new Error("Missing acknowledgement");
      } finally {
        pending.delete(path + payload);
      }
    },
    close() { if (server.listening) server.close(); },
  };
}

const completion = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().trim().min(1) }) })).min(1),
  usage: z.object({ prompt_tokens: z.int().nonnegative(), completion_tokens: z.int().nonnegative() }),
});

const executable = process.env.MAESTRO_TEAM_LLAMA ?? "/Applications/Ollama.app/Contents/Resources/llama-server";
function modelFile(model: Model) {
  if (model === "qwen2.5:0.5b") return process.env.MAESTRO_SMALL_MODEL;
  if (model === "qwen2.5:3b") return process.env.MAESTRO_LOCAL_MODEL;
}
export function available(model: Model = "qwen2.5:3b") {
  const file = modelFile(model);
  return !!file && existsSync(executable) && existsSync(file);
}

// Caller serializes access and verifies freshness again after generation. No cloud fallback.
export async function infer(run: Execution, context: string[]) {
  const model = run.plan?.model ?? "qwen2.5:3b";
  const internal = run.kind !== "message";
  const actor = run.plan?.actor;
  const system = [
    actor ? "Você é o assistente local da área " + JSON.stringify([actor.name, actor.section, actor.title]) + ". Priorize sua especialidade." : "",
    "Responda em português brasileiro, no máximo duas frases. Não invente informações ou ações.",
    internal ? "Dê uma sugestão prática de próximo passo para esta tarefa interna." :
      "Responda ao cliente com cordialidade. Se faltarem dados, faça uma pergunta objetiva. Nunca confirme preço, prazo, agendamento ou pagamento.",
    internal && run.script ? "Dados do quadro (tasks=total,open=abertas,late=atrasadas,review=em revisão) " + JSON.stringify(run.script) : "",
    internal && run.deadlines ? "Prazos do quadro " + JSON.stringify(run.deadlines) : "",
    internal && run.owners ? "Responsáveis " + JSON.stringify(run.owners) : "",
  ].join(" ");
  const input = context.length && !internal ? [...context, "Cliente: " + run.text].join("\n") : run.text;
  return complete(model, system, input);
}

export async function chatReply(actor: import("../../shared/maestro-flows.ts").Profile, context: string[], text: string) {
  const system = [
    "Você responde em um grupo de trabalho. Perfil local", JSON.stringify([actor.name, actor.section, actor.title]),
    "Responda à última mensagem em português brasileiro, em até três frases. Use o histórico apenas como contexto.",
    "Você não pode executar ações, acessar sistemas ou contatar outras pessoas. Não invente informações.",
  ].join(" ");
  const input = [...context, "Mensagem atual: " + text.slice(0, 900)].join("\n");
  return complete("qwen2.5:3b", system, input);
}

let previous = Promise.resolve();
function complete(model: Model, system: string, input: string) {
  const turn = previous.then(() => runModel(model, system, input));
  previous = turn.then(() => {}, () => {});
  return turn;
}

async function runModel(model: Model, system: string, input: string) {
  const file = modelFile(model);
  if (!file || !available(model)) throw new Error("Local model missing");
  const sock = join(process.env.MAESTRO_NATIVE === "1" ? mkdtempSync(join(tmpdir(), "mll-")) : tmpdir(), "model.sock");
  rmSync(sock, { force: true });
  const child = spawn(executable, [
    "-m", file, "--alias", model, "--host", sock, "--device", "none", "--offline", "--no-webui",
    "--no-warmup", "--log-disable", "-t", "4", "-ngl", "0", "-np", "1", "-c", "2048",
  ], { stdio: "ignore", env: { HOME: process.env.HOME, TMPDIR: tmpdir(), PATH: "/usr/bin:/bin", LANG: "en_US.UTF-8" } });
  let stopped = false;
  const done = new Promise<void>((resolve) => {
    const end = () => { stopped = true; resolve(); };
    child.once("error", end);
    child.once("exit", end);
  });
  try {
    for (let i = 0; ; i++) {
      if (stopped || i >= 100) throw new Error("Local model failed to start");
      if (existsSync(sock)) {
        const health = await http(sock, "/health", undefined, 500).catch(() => "");
        if (health) break;
      }
      await sleep(100);
    }
    const raw = await http(sock, "/v1/chat/completions", JSON.stringify({
      model, messages: [{ role: "system", content: system }, { role: "user", content: input }],
      max_tokens: 128, temperature: 0, stream: false,
    }), 25000);
    const { choices, usage } = completion.parse(JSON.parse(raw));
    return {
      text: choices[0].message.content,
      ai: { model, input: usage.prompt_tokens, output: usage.completion_tokens },
    };
  } finally {
    if (!stopped) {
      child.kill("SIGTERM");
      await Promise.race([done, sleep(1200)]);
      if (!stopped) { child.kill("SIGKILL"); await done; }
    }
    rmSync(sock, { force: true });
    if (process.env.MAESTRO_NATIVE === "1") rmdirSync(dirname(sock));
  }
}
