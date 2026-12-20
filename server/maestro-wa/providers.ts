/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import type { Event } from "./inbox.ts";

type Fields = Record<string, unknown>;
const obj = (x: unknown): Fields => (x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {});
const list = (x: unknown) => (Array.isArray(x) ? x.map(obj) : []);
const str = (x: unknown) => (typeof x === "string" ? x : "");
const phone = (x: unknown) => {
  const s = str(x) || str(obj(x).phone_number);
  return /^\+?[1-9]\d{6,14}$/.test(s) ? "+" + s.replace(/^\+/, "") : "";
};
const jid = (x: unknown) => phone(str(x).match(/^(\d+)(?::\d+)?@s\.whatsapp\.net$/)?.[1]);
const media = [
  "audio",
  "voice",
  "image",
  "video",
  "sticker",
  "document",
  "contacts",
  "location",
  "audioMessage",
  "imageMessage",
  "videoMessage",
  "documentMessage",
  "stickerMessage",
];
function event(message: Fields, peer: string, app: boolean, external: string, alias?: string): Event[] {
  const type = str(message.type);
  const body = str(obj(message.text).body) || str(obj(message[type]).caption);
  if (!peer || !external || !(type === "text" ? !!body : media.includes(type))) return [];
  return [
    {
      kind: app ? "app" : type === "text" ? "received" : "attachment",
      external,
      alias,
      peer,
      at: Number(message.timestamp) * 1000,
      body: body.slice(0, 16384),
    },
  ];
}

type Source =
  | { provider: "whatsmiau"; instance: string }
  | { provider: "telnyx"; waba: string; profile: string; number: string }
  | { provider: "meta"; waba: string; phoneId: string };

export function parseEvents(line: Source, input: unknown): Event[] {
  const root = obj(input);
  if (line.provider === "whatsmiau") {
    const d = obj(root.data),
      k = obj(d.key),
      msg = obj(d.message);
    if (
      root.instance !== line.instance ||
      root.event !== "messages.upsert" ||
      typeof k.fromMe !== "boolean" ||
      (!k.fromMe && d.status !== "received")
    )
      return [];
    const text = str(msg.conversation) || str(obj(msg.extendedTextMessage).text);
    return event(
      { ...msg, type: text ? "text" : d.messageType, text: { body: text }, timestamp: d.messageTimestamp },
      jid(k.remoteJid),
      k.fromMe,
      str(k.id),
    );
  }
  if (line.provider === "telnyx") {
    const data = obj(root.data),
      p = obj(data.payload),
      b = obj(p.body);
    if (data.event_type === "whatsapp.account.update" && p.waba_id === line.waba && p.event === "ACCOUNT_OFFBOARDED")
      return [{ kind: "offboard" }];
    if (p.type !== "WHATSAPP" || p.messaging_profile_id !== line.profile) return [];
    const to = phone(Array.isArray(p.to) ? p.to[0] : p.to),
      from = phone(p.from);
    const external = str(b.foreign_id) || str(b.id) || str(p.id);
    if (
      data.event_type === "message.echo" &&
      p.origin === "whatsapp_business_app" &&
      p.direction === "outbound" &&
      from === line.number
    )
      return event(b, to, true, external, str(b.id));
    if (data.event_type === "message.finalized" && from === line.number && p.direction === "outbound" && str(p.id)) {
      const state = obj(Array.isArray(p.to) ? p.to[0] : p.to).status;
      if (state === "delivered" || state === "read" || state === "failed")
        return [{ kind: "status", state, external: str(p.id) }];
    }
    if (
      data.event_type !== "message.received" ||
      p.direction !== "inbound" ||
      to !== line.number ||
      p.origin === "whatsapp_business_app"
    )
      return [];
    if (b.type === "revoke" || b.type === "edit") {
      const mutation = obj(b[b.type]);
      return [
        {
          kind: b.type === "edit" ? "edit" : "remove",
          peer: from,
          external: str(mutation.original_message_id),
          body: b.type === "edit" ? str(obj(obj(mutation.message).text).body) : "",
        },
      ];
    }
    return event(b, from, false, external, str(b.id));
  }
  const events: Event[] = [];
  if (root.object !== "whatsapp_business_account") return [];
  for (const entry of list(root.entry)) {
    if (entry.id !== line.waba) continue;
    for (const change of list(entry.changes)) {
      const value = obj(change.value);
      if (obj(value.metadata).phone_number_id !== line.phoneId) continue;
      if (change.field === "messages") {
        for (const s of list(value.statuses)) {
          if (str(s.id) && (s.status === "delivered" || s.status === "read" || s.status === "failed"))
            events.push({ kind: "status", state: s.status, external: str(s.id) });
        }
        for (const row of list(value.messages)) {
          if (!row.group_id) events.push(...event(row, phone(row.from), false, str(row.id)));
        }
      } else if (change.field === "smb_message_echoes") {
        for (const row of list(value.message_echoes))
          events.push(...event(row, phone(row.to ?? row.recipient_id), true, str(row.id)));
      }
    }
  }
  return events;
}
