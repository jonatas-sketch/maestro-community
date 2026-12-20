/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CirclePlay, Headphones, ListChecks, MessageCircle, RefreshCw, Send, Sparkles } from "lucide-react";
import { api, ApiError } from "@/state/api";
import { Select } from "../Select";
import { providers } from "../../../shared/maestro-whatsapp";
import type { Portfolio } from "../../../shared/maestro";
import { targets, type Channel, type Execution, type Operation, type RunView, type Target, type Ticket } from "../../../shared/maestro-operations";
import { hookTitle, modelTitle, situationTitle } from "./FlowFields";
import { hooks } from "../../../shared/maestro-flows";
import { policyLabel } from "./PolicyFields";
import { m } from "./work";
import "./operations.css";

export type Selection = { target: string; channel: Channel };
type Props = { allowBots?: boolean; allowSupport?: boolean; selection: Selection; select: (next: Selection) => void; register: () => void };
type Action = Pick<Operation, "kind" | "text" | "channel" | "ticket" | "last">;
const endpoint = "/api/maestro/operations";
const channels = ["local", ...providers] as const;
const label = (channel: Channel) => ({ local: m("runLocal"), whatsmiau: "WhatsMiau", telnyx: "Telnyx", meta: "Meta" })[channel];

function History({ run }: { run: Execution }) {
  const { status, script, ai, hook } = run;
  const title = run.kind === "card" && run.stage ? m("runTaskSaved") + " · " + m(run.stage) : run.kind === "work" ? m("runWork") : label(run.channel);
  const output = run.reply || run.suggestion || run.result;
  return (
    <article data-state={status}>
      <div className="mds-runline">
        <b>{m(run.route)}{run.ticket && " #" + run.ticket}</b>
        <span>{m(status === "failed" ? "runFailed" : status)}</span>
      </div>
      <small>{title} · {new Date(run.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "medium" })}</small>
      {run.plan && <small>{situationTitle(run.plan.situation)} · {run.plan.actor?.name || (run.plan.bot === "maestro" ? "Maestro" : m("gone"))} · {modelTitle(run.plan.model)}</small>}
      {run.text && run.kind !== "answer" && <div dir="auto">{run.text}</div>}
      {output && <div className="mds-output">
        <small>{m(run.suggestion ? "runDraft" : run.result ? "runResult" : run.kind === "answer" ? "humanReply" : "runBot")}</small>
        <div dir="auto">{output}</div>
      </div>}
      {run.kind === "message" && !run.reply && status === "finished" && <small>{m("runNoReply")}</small>}
      {script && <div className="mds-figures">
        <small>{m("runScript")}</small>
        {([[m("runTotal"), script.tasks], [m("runOpen"), script.open], [m("runLate"), script.late],
          [m("review"), script.review]] as const).map(([key, n]) => <span key={key}>{key} <b>{n}</b></span>)}
      </div>}
      {run.deadlines && <div className="mds-figures">
        <small>{m("flowDates")}</small>
        <span>{m("flowToday")} <b>{run.deadlines.today}</b></span>
        <span>{m("runLate")} <b>{run.deadlines.overdue}</b></span>
        <span>{m("noDate")} <b>{run.deadlines.withoutDate}</b></span>
      </div>}
      {run.owners && <div className="mds-figures">
        <small>{m("flowOwners")}</small>
        <span>{m("flowAssigned")} <b>{run.owners.assigned}</b></span>
        <span>{m("flowUnassigned")} <b>{run.owners.unassigned}</b></span>
      </div>}
      {hooks.map((id) => run.destinations?.[id] && <small key={id}>{hookTitle(id)} · {run.destinations[id] === "received" ? m("runReceipt") + " · HTTP 202" : m("runNoReceipt")}</small>)}
      {!run.destinations && hook && <small>{hook === "received" ? m("runReceipt") + " · HTTP 202" : m("runNoReceipt")} · {run.id.slice(0, 8)}</small>}
      <small>{m("runUsage")} · {run.calls}{ai && " · " + ai.model + " · " + (ai.input + ai.output) + " tokens"}</small>
      {!!ai?.previous && <small>{m("runPrevious")} · {ai.previous}</small>}
      {run.error && <div role="alert">{m(run.error)}</div>}
      <details>
        <summary>{m("runEvent")}</summary>
        <small>{policyLabel(run.policy)}</small>
        <small>{run.id}</small>
      </details>
    </article>
  );
}

function Helpdesk({ ticket, send, disabled, off }: {
  ticket: Ticket; send: (action: Action) => Promise<boolean>; disabled: boolean; off: boolean;
}) {
  const [text, write] = useState("");
  const [last, mark] = useState(ticket.last);
  const review = text && last !== ticket.last;
  const ref = { channel: ticket.channel, ticket: ticket.id, last: ticket.last };
  return <section className="mds-ticket">
    <div className="mds-runline">
      <Headphones aria-hidden /><b>{m("runTicket")} #{ticket.id} · {label(ticket.channel)}</b>
      <small>{m(ticket.status === "waiting" ? "runWaiting" : "runMine")}</small>
    </div>
    <div dir="auto">{ticket.subject}</div>
    <small>{m(off ? "runNoDesk" : "runAssist")}</small>
    {!off && ticket.status === "taken" && <textarea rows={2} maxLength={600} dir="auto" aria-label={m("runReply")}
      placeholder={m("runReply")} value={text} onChange={(e) => { if (!text) mark(ticket.last); write(e.target.value); }} disabled={disabled} />}
    {review && <div role="alert">{m("runIncoming")}
      <button className="mds-btn" onClick={() => mark(ticket.last)}>{m("runReviewed")}</button>
    </div>}
    <div className="mds-choices">
      {!off && (ticket.status === "waiting" ?
        <button className="mds-primary" disabled={disabled} onClick={() => void send({ ...ref, kind: "take", text: "" })}>{m("waTake")}</button> :
        <button className="mds-primary" disabled={disabled || !!review || !text.trim()} onClick={async () => {
          if (await send({ ...ref, kind: "answer", text })) write("");
        }}><Send aria-hidden />{m("runAnswer")}</button>)}
      <button className="mds-btn" disabled={disabled} onClick={() => void send({ ...ref, kind: "close", text: "" })}>
        <Check aria-hidden />{m("runEnd")}
      </button>
    </div>
  </section>;
}

function Console({ target, revision, channel, change, reload, allowBots, allowSupport }: {
  allowBots: boolean; allowSupport: boolean;
  target: Target; revision: number; channel: Channel; change: (c: Channel) => void; reload: () => void;
}) {
  const [view, update] = useState<RunView>();
  const [work, mode] = useState(!allowSupport);
  const [text, write] = useState("");
  const [problem, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [again, refresh] = useState(0);
  const lock = useRef(false);
  const sequence = useRef(0);
  const off = ["pending", "none"].includes(target.policy.support);
  const enabled = target.policy.automation;
  const last = view?.history.find((item) => item.channel === channel && item.kind !== "work" && item.kind !== "card");
  useEffect(() => {
    const controller = new AbortController();
    const id = ++sequence.current;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (lock.current) return;
      try {
        const res = await api<RunView & { revision: number }>(endpoint + "?target=" + encodeURIComponent(target.key),
          { signal: controller.signal });
        if (sequence.current !== id || controller.signal.aborted) return;
        if (revision !== res.revision) { fail(m("runChanged")); return; }
        update(res);
        timer = setTimeout(read, res.history.some((run) => run.status === "running") ? 400 : 5000);
      } catch {
        if (sequence.current === id && !controller.signal.aborted) fail(m("runProblem"));
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [target.key, revision, again]);

  async function send(action: Action) {
    if (lock.current || !view || problem) return false;
    lock.current = true;
    sequence.current++;
    setBusy(true);
    const id = crypto.randomUUID();
    try {
      const submit = () => api<RunView>(endpoint, { method: "POST", timeoutMs: 12000,
        body: JSON.stringify({ ...action, id, revision, target: target.key }) });
      const result = await submit().catch((err) => {
        if (err instanceof ApiError) throw err;
        return submit();
      });
      update(result);
      return true;
    } catch (error) {
      fail(m(error instanceof ApiError && error.status === 409 ? "runStale" : "runProblem"));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
      refresh((n) => n + 1);
    }
  }

  const disabled = busy || !view || !!problem;
  const takeover = target.policy.support === "hybrid" && last?.route === "botReply" &&
    !view?.tickets.some((t) => t.channel === channel);
  return <>
    {problem && <div className="mds-runline" role="alert">{problem}
      <button className="mds-btn" onClick={reload}><RefreshCw aria-hidden />{m("waSync")}</button>
    </div>}
    <div className="mds-console">
      <div>
        {allowBots && <section className="mds-policy mds-compose">
          <div className="mds-choices">
            {allowSupport && <button type="button" className="mds-btn" aria-pressed={!work} disabled={busy}
              onClick={() => { if (work) write(""); mode(false); }}><MessageCircle aria-hidden />{m("runText")}</button>}
            <button type="button" className="mds-btn" aria-pressed={work} disabled={busy}
              onClick={() => { if (!work) write(""); mode(true); }}><ListChecks aria-hidden />{m("runWork")}</button>
          </div>
          {work ? <small>{m("runTaskHint")}</small> :
            <label className="mds-field">{m("runChannel")}
              <Select value={channel} aria-label={m("runChannel")} disabled={busy} onChange={(e) => change(e.target.value as Channel)}>
                {channels.map((c) => <option key={c} value={c}>{label(c)}</option>)}
              </Select>
            </label>}
          <textarea rows={3} dir="auto" maxLength={600} value={text} disabled={busy}
            aria-label={m(work ? "runPrompt" : "runPlaceholder")} placeholder={m(work ? "runPrompt" : "runPlaceholder")}
            onChange={(e) => write(e.target.value)} />
          {!work && <div className="mds-choices mds-samples">
            {(["runGreet", "runPerson"] as const).map((key) =>
              <button key={key} disabled={busy} onClick={() => write(m(key))}>{m(key)}</button>)}
          </div>}
          {work ? <small>{m(enabled === "pending" || !enabled.length ? "runNoTask" : "runTools")}</small> :
            <small>{m(off ? "runNoAction" : "runPromptHelp")}</small>}
          <div className="mds-choices">
            <button className="mds-primary" disabled={disabled || !text.trim()} onClick={async () => {
              if (await send({ kind: work ? "work" : "message", text: text.trim(), channel: work ? "local" : channel })) write("");
            }}><CirclePlay aria-hidden />{m(work ? "runNow" : "runSend")}</button>
            {!work && takeover && <button className="mds-btn" disabled={disabled} onClick={() =>
              void send({ kind: "take", text: "", channel, last: last.id })}><Headphones aria-hidden />{m("waTake")}</button>}
          </div>
        </section>}
        {!allowBots && allowSupport && <div className="mds-compose">
          <label className="mds-field">{m("runChannel")}
            <Select value={channel} disabled={busy} onChange={(e) => change(e.target.value as Channel)}>
              {channels.map((c) => <option key={c} value={c}>{label(c)}</option>)}
            </Select>
          </label>
          {takeover && <button className="mds-btn" disabled={disabled} onClick={() =>
            void send({ kind: "take", text: "", channel, last: last.id })}><Headphones aria-hidden />{m("waTake")}</button>}
          {!takeover && !view?.tickets.length && <p>{m("noTickets")}</p>}
        </div>}
        {allowSupport && view?.tickets.map((ticket) => <Helpdesk key={ticket.id} {...{ ticket, disabled, send, off }} />)}
        {view && <div className="mds-usage">
          <Sparkles aria-hidden /><small>{m("runCalls")} · {view.today}/{view.limit} · {view.aiReady ? m("flowLocal") : m("runOffline")}</small>
        </div>}
      </div>
      <section className="mds-log">
        <div className="mds-runline"><b>{m("runLog")}</b>
          <button className="mds-icon" disabled={busy} aria-label={m("waSync")} onClick={reload}><RefreshCw /></button>
        </div>
        {view?.history.map((item) => <History key={item.id} run={item} />)}
        {!view?.history.length && <p>{m(view ? "runFirst" : "loading")}</p>}
      </section>
    </div>
  </>;
}

export function Operations({ selection, select, register, allowBots = true, allowSupport = true }: Props) {
  const [board, set] = useState<Portfolio>();
  const [error, fail] = useState(false);
  const [again, refresh] = useState(0);
  function reload() { set(undefined); fail(false); refresh((n) => n + 1); }
  useEffect(() => {
    const controller = new AbortController();
    api<Portfolio>("/api/maestro/projects", { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) set(result); })
      .catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, [again]);
  if (error) return <div role="alert">{m("offline")}<button className="mds-btn" onClick={reload}>{m("waSync")}</button></div>;
  if (!board) return <p>{m("loading")}</p>;
  const list = targets(board);
  const target = selection.target ? list.find((t) => t.key === selection.target) : list[0];
  if (!target && list.length) return <div role="alert">{m("runStale")}
    <button className="mds-btn" onClick={() => select({ ...selection, target: "" })}>{m("waSync")}</button>
  </div>;
  return <div className="mds-ops">
    <div className="mds-heading"><h2>{m("operations")}</h2><small>{m("runScope")}</small></div>
    {!target ? <>
      <p>{m("runFirstCompany")}</p>
      <button className="mds-primary" onClick={register}>{m("companies")}<ArrowRight aria-hidden /></button>
    </> : <>
      <div className="mds-runhead">
        <label className="mds-field">{m("runTarget")}
          <Select value={target.key} aria-label={m("runTarget")} onChange={(e) => select({ ...selection, target: e.target.value })}>
            {list.map((t) => <option value={t.key} key={t.key}>{m(t.key.startsWith("company/") ? "company" : "project")} · {t.title}</option>)}
          </Select>
        </label>
        <div><small>{m("runPolicy")}</small><b>{policyLabel(target.policy)}</b></div>
      </div>
      <Console key={target.key} {...{ target, reload, allowBots, allowSupport }} revision={board.revision} channel={selection.channel}
        change={(channel) => select({ target: target.key, channel })} />
    </>}
  </div>;
}
