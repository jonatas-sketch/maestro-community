/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { Portfolio } from "../../shared/maestro.ts";
import { targets, type Execution, type Operation, type RunView, type Target, type Ticket } from "../../shared/maestro-operations.ts";
import { messageSituation, plan, type Profile } from "../../shared/maestro-flows.ts";
import { byRule, calculate, localMessage } from "./actions.ts";
import { available, chatReply, infer, localHooks } from "./io.ts";

const dailyLimit = 30;
const keyOf = (t: Target) => JSON.stringify([t.key, t.parent ?? null]);
export class Rejected extends Error {}
type Services = { ready: typeof available; generate: typeof infer; chat?: typeof chatReply; delay: number };

// Only a local rehearsal: one fictitious contact per channel and target.
// SQLite owns ordering, durable event identities and human control across server restarts.
export function openEngine(file: string, read: () => Portfolio, dir: string,
  services: Services = { ready: available, generate: infer, delay: 500 }, roster: () => Profile[] = () => []) {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      seq INTEGER PRIMARY KEY, id TEXT UNIQUE, scope TEXT, channel TEXT, kind TEXT, input TEXT, value TEXT
    );
    CREATE INDEX IF NOT EXISTS scope_seq ON runs(scope,seq);
    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT, channel TEXT, status TEXT, last TEXT, subject TEXT,
      UNIQUE(scope,channel)
    );
    CREATE TABLE IF NOT EXISTS chat_calls (at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    UPDATE runs SET value=json_set(value,'$.status','interrupted') WHERE json_extract(value,'$.status')='running';
  `);
  const hooks = localHooks((id, body) => {
    db.prepare("INSERT INTO receipts VALUES (?,?) ON CONFLICT(id) DO NOTHING").run(id, body);
  }, dir);
  const pending = new Map<string, { run: Execution; target: Target }>();
  let queue = Promise.resolve();
  function count() {
    const start = new Date().setHours(0, 0, 0, 0);
    const row = db.prepare(`SELECT sum(json_extract(value,'$.calls')) n FROM runs
      WHERE json_extract(value,'$.at')>=?`).get(start);
    const chat = db.prepare("SELECT count(*) n FROM chat_calls WHERE at>=?").get(start);
    return Number(row?.n ?? 0) + Number(chat?.n ?? 0);
  }
  function save(run: Execution) {
    db.prepare("UPDATE runs SET value=? WHERE id=?").run(JSON.stringify(run), run.id);
  }
  function current(run: Execution, target: Target) {
    if (run.status !== "running") return false;
    const updated = targets(read()).find((t) => t.key === target.key);
    if (!isDeepStrictEqual(target, updated)) return false;
    if (run.kind !== "message") return true;
    const last = db.prepare(`SELECT id FROM runs WHERE scope=? AND channel=?
      AND kind IN ('message','take','answer','close') ORDER BY seq DESC LIMIT 1`).get(keyOf(target), run.channel);
    return last?.id === run.id;
  }
  function stopOld(board: Portfolio) {
    const all = targets(board);
    for (const { run, target } of pending.values()) {
      if (!isDeepStrictEqual(target, all.find((t) => t.key === target.key))) {
        run.status = "stale";
        save(run);
      }
    }
  }
  function view(target: Target): RunView {
    const scope = keyOf(target);
    const history = db.prepare("SELECT value FROM runs WHERE scope=? ORDER BY seq DESC LIMIT 40").all(scope);
    const tickets = db.prepare("SELECT id,channel,status,last,subject FROM tickets WHERE scope=? ORDER BY id").all(scope);
    return { history: history.map((row) => JSON.parse(String(row.value))), tickets: tickets as Ticket[],
      aiReady: services.ready(), today: count(), limit: dailyLimit };
  }
  function recent(run: Execution, target: Target) {
    if (run.kind !== "message") return [];
    const rows = db.prepare(`SELECT value FROM runs WHERE scope=? AND channel=?
      AND seq < (SELECT seq FROM runs WHERE id=?) AND kind NOT IN ('work','card')
      ORDER BY seq DESC LIMIT 2`).all(keyOf(target), run.channel, run.id);
    const turns: string[] = [];
    for (const row of rows) {
      const item: Execution = JSON.parse(String(row.value));
      if (item.kind !== "message" || item.route !== run.route || item.ticket !== run.ticket ||
        !isDeepStrictEqual(item.policy, run.policy) || item.plan?.bot !== run.plan?.bot || run.at - item.at > 600000 ||
        !["finished", "running", "stale"].includes(item.status)) break;
      const reply = item.reply ? "\nAssistente: " + item.reply.slice(0, 120) : "";
      turns.unshift("Cliente: " + item.text.slice(0, 180) + reply);
    }
    return turns;
  }
  async function generate(run: Execution, target: Target) {
    if (!current(run, target)) return;
    if (count() >= dailyLimit) { run.error = "aiLimit"; return; }
    if (!services.ready(run.plan?.model)) { run.error = "aiError"; return; }
    run.calls = 1;
    save(run);
    try {
      const context = recent(run, target);
      const out = await services.generate(run, context);
      run.ai = { ...out.ai, previous: context.length };
      if (!current(run, target)) return;
      if (run.route === "deskQueue") run.suggestion = out.text;
      else if (run.route === "botReply") run.reply = out.text;
      else run.result = out.text;
    } catch {
      run.error = "aiError";
    }
  }
  async function finish(run: Execution, target: Target) {
    const flow = run.plan;
    if (!flow) throw new Error("Missing execution plan");
    const message = run.kind === "message";
    if (message) await new Promise((resolve) => setTimeout(resolve, services.delay));
    if (!current(run, target)) { run.status = "stale"; return; }
    const rule = message ? byRule(run.text) : "";
    const human = run.route === "deskQueue";
    const ai = flow.model !== "off" && !rule && !(human && flow.situation === "handoff");
    for (const destination of flow.webhooks) {
      if (!current(run, target)) { run.status = "stale"; return; }
      run.destinations ??= {};
      try {
        await hooks.deliver(run, destination);
        run.destinations[destination] = "received";
        run.hook ??= "received";
      } catch {
        run.destinations[destination] = "failed";
        run.hook = "failed";
        run.error = "hookError";
      }
    }
    if (ai) {
      // Only inference is serialized. New messages and human actions always get through.
      const turn = queue.then(() => generate(run, target));
      queue = turn.catch(() => {});
      await turn;
    }
    if (!current(run, target)) {
      delete run.reply;
      delete run.suggestion;
      delete run.result;
      run.status = "stale";
      return;
    }
    if (message && !human && !ai) run.reply = rule || "Recebi sua mensagem. Pode me contar mais detalhes?";
    if (human && rule) run.suggestion = rule;
    run.status = run.error ? "failed" : "finished";
  }
  function accept(op: Operation, board: Portfolio, target: Target) {
    const scope = keyOf(target);
    const old = db.prepare("SELECT input,scope FROM runs WHERE id=?").get(op.id);
    if (old) {
      if (old.scope !== scope || !isDeepStrictEqual(JSON.parse(String(old.input)), op)) throw new Rejected();
      return false;
    }
    const policy = target.policy;
    const run: Execution = { ...op, at: Date.now(), policy, calls: 0, status: "finished", route: "held" };
    const ticket = db.prepare("SELECT * FROM tickets WHERE scope=? AND channel=?").get(scope, op.channel);
    const disabled = policy.support === "pending" || policy.support === "none";
    if (op.kind === "message") {
      run.text = localMessage(op);
      run.plan = plan(policy, messageSituation(run.text), target.flows);
    } else if (op.kind === "work" || op.kind === "card") {
      run.plan = plan(policy, op.trigger ?? "work", target.flows);
    }
    const flow = run.plan;
    db.exec("BEGIN IMMEDIATE");
    try {
      if (op.kind === "message") {
        if (disabled) run.status = "blocked";
        else {
          const desk = !!ticket || policy.support === "helpdesk" || (policy.support === "hybrid" && flow?.situation === "handoff");
          run.route = desk ? "deskQueue" : "botReply";
          if (desk) {
            db.prepare(`INSERT INTO tickets(scope,channel,status,last,subject) VALUES (?,?,'waiting',?,?)
              ON CONFLICT(scope,channel) DO UPDATE SET last=excluded.last,subject=excluded.subject`)
              .run(scope, op.channel, op.id, run.text);
            run.ticket = Number(db.prepare("SELECT id FROM tickets WHERE scope=? AND channel=?").get(scope, op.channel)?.id);
          }
          if (ticket?.status !== "taken") run.status = "running";
        }
      } else if (op.kind === "work" || op.kind === "card") {
        if (!flow || (flow.model === "off" && !flow.scripts.length && !flow.webhooks.length)) run.status = "blocked";
        else {
          run.route = "internalRun";
          run.status = "running";
        }
      } else if (op.kind === "take" && !op.ticket && !ticket && policy.support === "hybrid") {
        const latest = db.prepare(`SELECT id,kind,value FROM runs WHERE scope=? AND channel=?
          AND kind NOT IN ('work','card') ORDER BY seq DESC LIMIT 1`).get(scope, op.channel);
        if (!latest || latest.id !== op.last || latest.kind !== "message") throw new Rejected();
        const previous: Execution = JSON.parse(String(latest.value));
        if (previous.route !== "botReply") throw new Rejected();
        const row = db.prepare("INSERT INTO tickets(scope,channel,status,last,subject) VALUES (?,?,'taken',?,?)")
          .run(scope, op.channel, op.id, previous.text);
        run.ticket = Number(row.lastInsertRowid);
        run.route = "taken";
      } else {
        if (!ticket || ticket.id !== op.ticket || ticket.last !== op.last || (disabled && op.kind !== "close")) throw new Rejected();
        if (op.kind === "close") {
          db.prepare("DELETE FROM tickets WHERE id=?").run(ticket.id);
          run.route = "closed";
        } else {
          if ((op.kind === "take") !== (ticket.status === "waiting")) throw new Rejected();
          db.prepare("UPDATE tickets SET status='taken',last=? WHERE id=?").run(op.id, ticket.id);
          if (op.kind === "answer") {
            run.route = "humanReply";
            run.reply = op.text;
          } else run.route = "taken";
        }
      }
      if (run.status === "running" && flow) {
        if (flow.bot !== "maestro") {
          flow.actor = roster().find((b) => b.id === flow.bot);
          if (!flow.actor) { run.status = "failed"; run.error = "missingActor"; }
        }
        if (run.status === "running") calculate(board, run, new Date());
      }
      db.prepare("INSERT INTO runs(id,scope,channel,kind,input,value) VALUES (?,?,?,?,?,?)")
        .run(op.id, scope, op.channel, op.kind, JSON.stringify(op), JSON.stringify(run));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    if (run.status === "running") {
      pending.set(op.id, { run, target });
      void finish(run, target).catch(() => {
        run.status = "failed";
        run.error = "runError";
      }).finally(() => {
        pending.delete(op.id);
        save(run);
      }).catch(() => console.error("Maestro could not save the local run"));
    }
    return true;
  }
  function converse(actor: Profile, context: string[], text: string, allowed: () => boolean) {
    const turn = queue.then(async () => {
      if (!allowed()) return { error: "cancelled" } as const;
      if (count() >= dailyLimit) return { error: "limit" } as const;
      if (!services.ready("qwen2.5:3b")) return { error: "unavailable" } as const;
      db.prepare("INSERT INTO chat_calls VALUES (?)").run(Date.now());
      const output = await (services.chat ?? chatReply)(actor, context, text);
      return { text: output.text };
    });
    queue = turn.then(() => {}, () => {});
    return turn;
  }
  return { accept, view, stopOld, converse, close() { hooks.close(); db.close(); } };
}
