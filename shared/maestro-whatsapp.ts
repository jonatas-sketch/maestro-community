/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
export const providers = ["whatsmiau", "telnyx", "meta"] as const;
export type Provider = (typeof providers)[number];
export type Line = { number: string; provider: Provider; mode: "offline" | "readOnly" | "ready" | "offboarded" };
export type Contact = {
  id: string;
  line: string;
  peer: string;
  owner: string;
  human: boolean;
  revision: number;
  until: number;
  last: string;
  updated: number;
  pending: boolean;
  allowed: boolean;
};
export type Message = {
  id: number;
  body: string;
  at: number;
  state:
    | "received"
    | "app"
    | "queued"
    | "sending"
    | "accepted"
    | "delivered"
    | "read"
    | "failed"
    | "unknown"
    | "cancelled"
    | "attachment"
    | "removed"
    | "simulated";
};
export type Inbox = {
  lines: Line[];
  contacts: Contact[];
  messages: Message[];
  selected: string;
  more: boolean;
  demo?: string;
};
export type Action = { id: string; revision: number } & (
  { action: "assign"; owner: string } | { action: "take"; human: boolean } | { action: "reply"; text: string }
);
