/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { Action, Contact, Inbox, Line, Message, Provider } from "../../shared/maestro-whatsapp.ts";

export type Identity = { number: string; provider: Provider; id: string; allowed?: string[] };
export type Event =
  | { kind: "offboard" }
  | { kind: "status"; external: string; state: "delivered" | "read" | "failed" }
  | { kind: "edit" | "remove"; external: string; peer: string; body: string }
  | { kind: "received" | "app" | "attachment"; external: string; peer: string; body: string; at: number; alias?: string };
const openWindow = 86400000;
export const filename = "maestro-whatsapp.sqlite";
const online =
  "CASE WHEN blocked=1 THEN 'offboarded' WHEN checked < ? THEN 'offline' WHEN writable=1 THEN 'ready' ELSE 'readOnly' END";
const waiting = "state IN ('queued','sending','unknown')";
export class Mailbox {
  db: DatabaseSync;
  constructor(path: string, initialize = true) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout=2000; PRAGMA foreign_keys=ON");
    if (initialize)
      this.db.exec(`
   CREATE TABLE IF NOT EXISTS lines(number TEXT PRIMARY KEY,provider TEXT NOT NULL,route TEXT UNIQUE NOT NULL,checked INTEGER DEFAULT 0,writable INTEGER DEFAULT 0,blocked INTEGER DEFAULT 0,allowlist TEXT DEFAULT '[]');
   CREATE TABLE IF NOT EXISTS contacts(id TEXT PRIMARY KEY,line TEXT REFERENCES lines(number),peer TEXT NOT NULL,owner TEXT DEFAULT '',human INTEGER DEFAULT 0,revision INTEGER DEFAULT 0,until INTEGER DEFAULT 0, updated INTEGER DEFAULT 0, UNIQUE(line,peer));
   CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,contact TEXT REFERENCES contacts(id),external TEXT,alias TEXT,state TEXT NOT NULL,body TEXT NOT NULL,at INTEGER NOT NULL, UNIQUE(contact,external));
   CREATE INDEX IF NOT EXISTS by_contact ON messages(contact,at DESC,id DESC);
   CREATE INDEX IF NOT EXISTS by_state ON messages(state);
  `);
  }
  close() {
    this.db.close();
  }
  atomic<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  register(line: Identity) {
    this.db
      .prepare("INSERT INTO lines(number,provider,route) VALUES(?,?,?) ON CONFLICT(number) DO NOTHING")
      .run(line.number, line.provider, line.id);
    if (!this.matches(line)) throw Error("Line already linked to another route");
  }
  matches(line: Identity) {
    return !!this.db
      .prepare("SELECT 1 FROM lines WHERE number=? AND provider=? AND route=?")
      .get(line.number, line.provider, line.id);
  }
  check(line: Identity, connected: boolean, writable: boolean) {
    this.db
      .prepare("UPDATE lines SET checked=?,writable=?,allowlist=? WHERE number=? AND route=? AND provider=?")
      .run(
        connected ? Date.now() : 0,
        +writable,
        JSON.stringify(line.allowed ?? []),
        line.number,
        line.id,
        line.provider,
      );
  }
  mode(number: string) {
    return this.db.prepare("SELECT " + online + " mode FROM lines WHERE number=?").get(Date.now() - 90000, number)?.mode;
  }
  private cancel(id: string) {
    this.db.prepare("UPDATE messages SET state='cancelled' WHERE contact=? AND state='queued'").run(id);
  }
  ingest(line: Identity, events: Event[]) {
    this.atomic(() => {
      if (!this.matches(line)) throw Error("Wrong provider");
      for (const e of events) {
        if (e.kind === "offboard") {
          this.db.prepare("UPDATE lines SET blocked=1 WHERE number=?").run(line.number);
          this.db
            .prepare(
              "UPDATE messages SET state='cancelled' WHERE state='queued' AND contact IN (SELECT id FROM contacts WHERE line=?)",
            )
            .run(line.number);
          continue;
        }
        if (e.kind === "status") {
          this.db
            .prepare(
              "UPDATE messages SET state=? WHERE external=? AND contact IN (SELECT id FROM contacts WHERE line=?) AND (state='accepted' OR (state='delivered' AND ?='read'))",
            )
            .run(e.state, e.external, line.number, e.state);
          continue;
        }
        if (!/^\+[1-9]\d{6,14}$/.test(e.peer) || e.peer === line.number || !e.external) continue;
        if (!("at" in e)) {
          const row = this.db.prepare("SELECT id FROM contacts WHERE line=? AND peer=?").get(line.number, e.peer);
          if (!row) continue;
          const changed = this.db
            .prepare(
              "UPDATE messages SET body=?,state=CASE WHEN ?='remove' THEN 'removed' ELSE state END WHERE contact=? AND (external=? OR alias=?) AND state IN ('received','attachment')",
            )
            .run(e.body, e.kind, row.id, e.external, e.external);
          if (changed.changes) {
            this.cancel(String(row.id));
            this.db.prepare("UPDATE contacts SET revision=revision+1 WHERE id=?").run(row.id);
          }
          continue;
        }
        if (!Number.isSafeInteger(e.at) || e.at < 1 || e.at > Date.now() + 60000) continue;
        this.db
          .prepare("INSERT OR IGNORE INTO contacts(id,line,peer) VALUES(?,?,?)")
          .run(randomUUID(), line.number, e.peer);
        const id = String(
          this.db.prepare("SELECT id FROM contacts WHERE line=? AND peer=?").get(line.number, e.peer)!.id,
        );
        const inserted = this.db
          .prepare("INSERT OR IGNORE INTO messages(contact,external,alias,state,body,at) VALUES(?,?,?,?,?,?)")
          .run(id, e.external, e.alias ?? null, e.kind, e.body, e.at);
        if (!inserted.changes) continue;
        // A reply approved against an earlier version of this conversation is no longer safe to dispatch.
        this.cancel(id);
        this.db
          .prepare(
            "UPDATE contacts SET updated=max(updated,?),revision=revision+1,human=max(human,?),until=max(until,?) WHERE id=?",
          )
          .run(e.at, +(e.kind === "app"), e.kind === "app" ? 0 : Math.min(e.at, Date.now()) + openWindow, id);
      }
    });
  }
  change(action: Action, simulation = false) {
    return this.atomic(() => {
      const c = this.db.prepare("SELECT * FROM contacts WHERE id=? AND revision=?").get(action.id, action.revision);
      if (!c) return false;
      if (action.action === "reply") {
        const now = Date.now();
        if (
          !this.db
            .prepare("SELECT 1 FROM lines,json_each(lines.allowlist) WHERE lines.number=? AND value=?")
            .get(c.line, c.peer)
        )
          return false;
        if (
          !action.text.trim() ||
          action.text.length > 4000 ||
          Number(c.until) <= now ||
          this.mode(String(c.line)) !== "ready" ||
          this.db.prepare("SELECT 1 FROM messages WHERE contact=? AND " + waiting).get(c.id)
        )
          return false;
        this.db
          .prepare("INSERT INTO messages(contact,state,body,at) VALUES(?,?,?,?)")
          .run(c.id, simulation ? "simulated" : "queued", action.text.trim(), now);
        this.db.prepare("UPDATE contacts SET updated=?,human=1 WHERE id=?").run(now, c.id);
      } else {
        this.cancel(action.id);
        if (action.action === "assign") this.db.prepare("UPDATE contacts SET owner=? WHERE id=?").run(action.owner, c.id);
        else this.db.prepare("UPDATE contacts SET human=? WHERE id=?").run(+action.human, c.id);
      }
      this.db.prepare("UPDATE contacts SET revision=revision+1 WHERE id=?").run(c.id);
      return true;
    });
  }
  next(line: Identity) {
    return this.atomic(() => {
      if (!this.matches(line) || this.mode(line.number) !== "ready") return;
      const now = Date.now();
      this.db
        .prepare(
          "UPDATE messages SET state='cancelled' WHERE state='queued' AND (at<? OR contact IN (SELECT id FROM contacts WHERE until<=?))",
        )
        .run(now - 90000, now);
      const row = this.db
        .prepare(
          "SELECT m.id,m.body,c.peer FROM messages m JOIN contacts c ON c.id=m.contact WHERE c.line=? AND m.state='queued' ORDER BY m.id LIMIT 1",
        )
        .get(line.number);
      if (!row) return;
      this.db.prepare("UPDATE messages SET state='sending' WHERE id=?").run(row.id);
      return row as { id: number; body: string; peer: string };
    });
  }
  finish(id: number, receipt?: string) {
    this.atomic(() => {
      // Some paired devices echo the same provider ID before the send request finishes.
      if (receipt)
        this.db
          .prepare(
            "DELETE FROM messages WHERE state='app' AND external=? AND contact=(SELECT contact FROM messages WHERE id=? AND state='sending')",
          )
          .run(receipt, id);
      const result = this.db
        .prepare("UPDATE OR IGNORE messages SET state=?,external=? WHERE id=? AND state='sending'")
        .run(receipt ? "accepted" : "unknown", receipt || null, id);
      if (!result.changes) this.db.prepare("UPDATE messages SET state='unknown' WHERE id=? AND state='sending'").run(id);
    });
  }
  view(selected = "", limit = 50): Inbox {
    const lines = this.db
      .prepare("SELECT number,provider," + online + " mode FROM lines")
      .all(Date.now() - 90000) as Line[];
    const contacts = this.db
      .prepare(
        `SELECT c.*,EXISTS(SELECT 1 FROM lines,json_each(lines.allowlist) WHERE lines.number=c.line AND value=c.peer) allowed,
   (SELECT body FROM messages WHERE contact=c.id ORDER BY at DESC,id DESC LIMIT 1) AS last,
   EXISTS(SELECT 1 FROM messages WHERE contact=c.id AND ${waiting}) pending
   FROM contacts c ORDER BY updated DESC,id`,
      )
      .all()
      .map((row) => ({ ...row, allowed: !!row.allowed, human: !!row.human, pending: !!row.pending })) as Contact[];
    const id = contacts.find((c) => c.id === selected)?.id ?? contacts[0]?.id ?? "";
    const recent = this.db
      .prepare("SELECT id,at,body,state FROM messages WHERE contact=? ORDER BY at DESC,id DESC LIMIT ?")
      .all(id, limit + 1) as Message[];
    return { lines, contacts, selected: id, messages: recent.slice(0, limit).reverse(), more: recent.length > limit };
  }
}
