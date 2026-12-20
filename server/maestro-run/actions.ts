/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { Portfolio } from "../../shared/maestro.ts";
import type { Operation, Execution } from "../../shared/maestro-operations.ts";
import { parseEvents } from "../maestro-wa/providers.ts";

export function calculate(board: Portfolio, run: Execution, now: Date) {
  const { target } = run;
  const scripts = run.plan?.scripts;
  if (!scripts?.length) return;
  const day = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const scope = new Set(board.projects.filter((p) => !p.archived &&
    (target === "project/" + p.id || (p.companyId && target === "company/" + p.companyId))).map((p) => p.id));
  const all = board.cards.filter((card) => scope.has(card.project));
  const open = all.filter((card) => card.stage !== "done");
  const overdue = () => open.filter((card) => card.date && card.date < day).length;
  if (scripts.includes("summary")) run.script = {
    tasks: all.length, open: open.length, late: overdue(), review: open.filter((card) => card.stage === "review").length,
  };
  if (scripts.includes("deadlines")) run.deadlines = {
    today: open.filter((c) => c.date === day).length, overdue: overdue(), withoutDate: open.filter((c) => !c.date).length,
  };
  if (scripts.includes("owners")) {
    const assigned = open.filter((c) => c.owner).length;
    run.owners = { assigned, unassigned: open.length - assigned };
  }
}

export function byRule(text: string) {
  if (/^(hello|hi)[.,!? ]*$/i.test(text)) return "Hello! How can I help?";
  if (/^(oi|bom dia|ola|boa tarde|boa noite|oi tudo bem)[.,!? ]*$/i.test(text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))
    return "Olá! Em que posso ajudar?";
  if (/^(obrigad[ao]|valeu)[.,!? ]*$/i.test(text)) return "Por nada! Fico à disposição.";
  return "";
}

export function localMessage(op: Operation): string {
  if (op.channel === "local") return op.text;
  const peer = "+12025550101", number = "+12025550100", profile = "local", waba = "888888", phoneId = "777777";
  const timestamp = Math.floor(Date.now() / 1000);
  const row = { from: peer.slice(1), id: op.id, timestamp, type: "text", text: { body: op.text } };
  const events = op.channel === "meta"
    ? parseEvents({ provider: "meta", waba, phoneId },
      { object: "whatsapp_business_account", entry: [{ id: waba, changes: [{ field: "messages", value: {
        metadata: { phone_number_id: phoneId }, messages: [row],
      } }] }] })
    : op.channel === "telnyx"
      ? parseEvents({ provider: "telnyx", waba, profile, number }, { data: {
        event_type: "message.received", payload: { messaging_profile_id: profile, direction: "inbound",
          from: { phone_number: peer }, to: [{ phone_number: number }], type: "WHATSAPP", body: row },
      } })
      : parseEvents({ provider: "whatsmiau", instance: "local" },
        { event: "messages.upsert", instance: "local", data: { key: {
          fromMe: false, id: op.id, remoteJid: peer.slice(1) + "@s.whatsapp.net",
        }, messageTimestamp: timestamp, status: "received", message: { conversation: op.text } } });
  const first = events[0];
  if (first?.kind !== "received" || first.external !== op.id || first.peer !== peer || !first.body)
    throw new Error("Unrecognized local message");
  return first.body;
}
