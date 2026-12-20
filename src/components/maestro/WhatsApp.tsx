/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { Select } from "../Select";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  CirclePlay,
  Cloud,
  Link2,
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  Smartphone,
} from "lucide-react";
import { api } from "@/state/api";
import { providers, type Inbox, type Provider, type Action } from "../../../shared/maestro-whatsapp";
import { m, nameOf, type Directory } from "./work";

const info = {
  whatsmiau: { icon: QrCode, title: "WhatsMiau", subtitle: "waWhats", note: "waWhatsInfo" },
  telnyx: { icon: Smartphone, title: "Telnyx", subtitle: "waTel", note: "waTelInfo" },
  meta: { icon: Cloud, title: "Meta", subtitle: "waMeta", note: "waMetaInfo" },
} as const;
const modeNames = { ready: "waReady", offline: "waOffline", readOnly: "waRead", offboarded: "waDisabled" } as const;
const states = {
  received: "waReceived",
  app: "waApp",
  queued: "waQueued",
  sending: "waSending",
  accepted: "waAccepted",
  delivered: "waDelivered",
  read: "waSeen",
  failed: "waFailed",
  unknown: "waUnknown",
  cancelled: "waCancelled",
  attachment: "waAttachment",
  removed: "waRemoved",
  simulated: "waSimulated",
} as const;
type Operation = Action | { action: "simulate"; provider: Provider } | { action: "echo" };
type Query = { demo?: string; contact?: string; limit?: number };
const endpoint = "/api/maestro/whatsapp";
export function WhatsApp({ bots, children, operate }: { operate?: (provider: Provider) => void; bots: Pick<Directory["bots"][number], "id" | "name">[]; children: ReactNode }) {
  const [provider, select] = useState<Provider>("telnyx");
  const [data, show] = useState<Inbox>();
  const [setup, configure] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState(false);
  const [drafts, write] = useState<Record<string, string>>({});
  const [review, confirm] = useState<{ id: string; revision: number; text: string }>();
  const seq = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const [query, choose] = useState<Query>({});
  const load = useCallback(async (q: Query, operation?: Operation, silent = false) => {
    const serial = ++seq.current;
    if (!silent) wait(true);
    try {
      const url = new URLSearchParams();
      if (q.demo) url.set("demo", q.demo);
      if (q.contact) url.set("contact", q.contact);
      if (q.limit) url.set("limit", String(q.limit));
      const result = await api<Inbox>(
        endpoint + "?" + url,
        operation ? { method: "POST", body: JSON.stringify(operation), timeoutMs: 10000 } : { timeoutMs: 10000 },
      );
      if (seq.current !== serial) return;
      if (operation?.action === "simulate") configure(false);
      if (operation?.action === "reply") write((old) => ({ ...old, [operation.id]: "" }));
      if (!silent) confirm(undefined);
      if (!silent || (!q.contact && result.selected))
        choose({ demo: result.demo, contact: result.selected, limit: q.limit });
      show(result);
      fail(false);
    } catch {
      if (serial === seq.current) {
        fail(true);
        confirm(undefined);
      }
    } finally {
      if (seq.current === serial) wait(false);
    }
  }, []);
  useEffect(() => {
    void load({});
    return () => {
      seq.current++;
    };
  }, [load]);
  useEffect(() => {
    if (!data || busy || error || data.demo || setup) return;
    const timer = setTimeout(() => {
      if (!document.hidden) void load(query, undefined, true);
    }, 7000);
    const refresh = () => {
      if (!document.hidden) {
        clearTimeout(timer);
        void load(query, undefined, true);
      }
    };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [data, query, load, busy, error, setup]);
  const contact = data?.contacts.find((c) => c.id === data.selected);
  const line = data?.lines.find((l) => l.number === contact?.line);
  const last = data?.messages.at(-1)?.id;
  useEffect(() => {
    const el = bottom.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [contact?.id, last, setup]);
  const draft = contact ? (drafts[contact.id] ?? "") : "";
  const blocked =
    contact && line
      ? line.mode !== "ready"
        ? m(modeNames[line.mode])
        : !contact.allowed
          ? m("waReadContact")
          : contact.pending
            ? m("waWait")
            : contact.until <= Date.now()
              ? m("waTimeout")
              : ""
      : "";
  const current = contact && { id: contact.id, revision: contact.revision };
  const stale = review && (review.id !== contact?.id || review.revision !== contact?.revision);
  const selection = !data?.lines.length || setup;
  return (
    <>
      <div className="mds-heading">
        <h2>WhatsApp</h2>
        {data?.demo ? (
          <button disabled={busy} className="mds-btn" onClick={() => void load({})}>
            <ArrowLeft />
            {m("waExit")}
          </button>
        ) : data?.lines.length ? (
          <button
            className="mds-btn"
            disabled={busy}
            onClick={() => {
              confirm(undefined);
              configure(!setup);
            }}
          >
            <Link2 />
            {m(setup ? "waReturn" : "waPicker")}
          </button>
        ) : data && !error ? (
          <small>{m("channel")}</small>
        ) : null}
        <button
          className="mds-icon"
          disabled={busy}
          title={m("waSync")}
          aria-label={m("waSync")}
          onClick={() => void load(query)}
        >
          <RefreshCw />
        </button>
      </div>
      {error && <p role="alert">{m("waError")}</p>}
      {!data && !error && <p>{m("loading")}</p>}
      {data && selection && (
        <>
          <div className="mds-wa-options" role="group" aria-label={m("waChoose")}>
            {providers.map((key) => {
              const { icon: Icon, title, subtitle } = info[key];
              return (
                <button key={key} aria-pressed={key === provider} onClick={() => select(key)}>
                  <span className="mds-hash">
                    <Icon />
                  </span>
                  <span>
                    <b>{title}</b>
                    <small>{m(subtitle)}</small>
                  </span>
                  {provider === key && <Check />}
                </button>
              );
            })}
          </div>
          <div className="mds-wa-about">
            <div>
              <b>{info[provider].title}</b>
              <p>{m(info[provider].note)}</p>
            </div>
            <button
              className="mds-primary"
              disabled={busy}
              onClick={() => void load({}, { action: "simulate", provider })}
            >
              <CirclePlay />
              {m("waTest")}
            </button>
          </div>
          {operate && <button className="mds-btn" onClick={() => operate(provider)}>
            <CirclePlay aria-hidden />{m("tryRules")} · {info[provider].title}
          </button>}
          <small>{m("waOne")}</small>
          {children}
        </>
      )}
      {data && !selection && (
        <>
          {data.demo && <p className="mds-wa-demo">{m("waSim")}</p>}
          <div className="mds-toolbar">
            {data.lines.map((l) => (
              <small key={l.number}>
                {info[l.provider].title} · {l.number} · {m(modeNames[l.mode])}
              </small>
            ))}
          </div>
          {contact && line && current ? (
            <div className="mds-wa-layout">
              <div className="mds-wa-peers" aria-label={m("waContacts")}>
                {data.contacts.map((c) => (
                  <button
                    key={c.id}
                    disabled={busy}
                    className="mds-row"
                    aria-pressed={c.id === contact.id}
                    onClick={() => void load({ contact: c.id, demo: data.demo })}
                  >
                    <MessageCircle />
                    <span>
                      <b>{c.peer}</b>
                      <small>
                        {c.line} · {m(c.human ? "waHuman" : "waTeam")}
                      </small>
                      <small>{c.last}</small>
                    </span>
                  </button>
                ))}
              </div>
              <section className="mds-wa-chat">
                <div className="mds-toolbar">
                  <Select
                    aria-label={m("waOwner")}
                    value={contact.owner}
                    disabled={busy || error}
                    onChange={(e) => void load(query, { ...current, action: "assign", owner: e.target.value })}
                  >
                    <option value="">{m("waUnassigned")}</option>
                    {bots.map((bot) => (
                      <option key={bot.id} value={bot.id}>
                        {nameOf(bot)}
                      </option>
                    ))}
                  </Select>
                  <button
                    className="mds-btn"
                    disabled={busy || error}
                    onClick={() => void load(query, { ...current, action: "take", human: !contact.human })}
                  >
                    {m(contact.human ? "waRelease" : "waTake")}
                  </button>
                  {data.demo && (
                    <button className="mds-btn" disabled={busy} onClick={() => void load(query, { action: "echo" })}>
                      <Smartphone />
                      {m("waEcho")}
                    </button>
                  )}
                </div>
                <small>{m("waHelp")}</small>
                <div className="mds-wa-history" ref={bottom}>
                  {data.more && (query.limit ?? 50) < 1000 && (
                    <button
                      className="mds-btn"
                      disabled={busy}
                      onClick={() => void load({ ...query, limit: (query.limit ?? 50) + 50 })}
                    >
                      {m("waEarlier")}
                    </button>
                  )}
                  {data.messages.map((row) => (
                    <div key={row.id} data-incoming={["received", "attachment", "removed"].includes(row.state)}>
                      <span dir="auto">{row.body}</span>
                      <small>
                        {m(states[row.state])} ·{" "}
                        {new Date(row.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
                      </small>
                    </div>
                  ))}
                </div>
                {blocked && <p role="status">{blocked}</p>}
                {stale && <p role="status">{m("waNew")}</p>}
                {review && !stale && !blocked ? (
                  <div className="mds-wa-confirm">
                    <small>
                      {info[line.provider].title} · {line.number}
                    </small>
                    <b>
                      {m("waTo")} · {contact.peer}
                    </b>
                    <p dir="auto">{review.text}</p>
                    <div className="mds-actions">
                      <button className="mds-btn" onClick={() => confirm(undefined)}>
                        {m("waBack")}
                      </button>
                      <button
                        className="mds-primary"
                        disabled={busy || error}
                        onClick={() => void load(query, { ...review, action: "reply" })}
                      >
                        <Send />
                        {m(data.demo ? "waMockSend" : "waApprove")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <label className="mds-field">
                      {m("waReply")} · {contact.peer}
                      <textarea
                        value={draft}
                        maxLength={4000}
                        rows={2}
                        disabled={busy}
                        onChange={(e) => {
                          write({ ...drafts, [contact.id]: e.target.value });
                          confirm(undefined);
                        }}
                      />
                    </label>
                    <div className="mds-actions">
                      <button
                        className="mds-primary"
                        disabled={busy || error || !!blocked || !draft.trim()}
                        onClick={() => confirm({ ...current, text: draft.trim() })}
                      >
                        {m("waReview")}
                      </button>
                    </div>
                  </>
                )}
              </section>
            </div>
          ) : (
            <p>{m("waEmpty")}</p>
          )}
        </>
      )}
    </>
  );
}
