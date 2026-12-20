/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { Select } from "../Select";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CirclePlay,
  Clapperboard,
  Clock3,
  Columns3,
  Folder,
  Hash,
  ListPlus,
  MessageSquare,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { groupDisplayName } from "@/lib/group-name";
import { useShowThreads } from "@/lib/thread-preferences";
import { api, ApiError } from "@/state/api";
import { openThread } from "@/state/thread-navigation";
import { useOptionalStoreRef } from "@/state/store-ref";
import { BotAvatar } from "../Avatar";
import { stages, undecided, type Company, type PortfolioChange, type Project, type Card, type Portfolio, type Stage } from "../../../shared/maestro";
import { fold, localDay, m, nameOf, orderedCards, type Directory, type Section } from "./work";
import { Companies, CompanyForm } from "./Companies";
import { FlowFields } from "./FlowFields";
import { PolicyFields, policyLabel } from "./PolicyFields";
import { Review } from "./Review";

const endpoint = "/api/maestro/projects";

function Status({ state }: { state: Stage }) {
  const Icon = { todo: CircleDashed, doing: CircleDot, review: Clock3, done: CircleCheck }[state];
  return (
    <span className={"mds-state mds-" + state}>
      <Icon />
      {m(state)}
    </span>
  );
}

function Badge({ date, stage }: { date: string; stage: Stage }) {
  if (!date) return <small>{m("noDate")}</small>;
  return (
    <small data-late={(stage !== "done" && date < localDay()) || undefined}>
      <CalendarDays />
      {date.split("-").reverse().join("/")}
    </small>
  );
}

export function Projects({
  data,
  page,
  indicate,
  leave,
}: {
  data: Directory | (Pick<import("../../../shared/maestro-access").Team, "bots" | "groups" | "people" | "rights"> & {
    current?: undefined; openRoom?: undefined; operate?: Directory["operate"];
  });
  page: "companies" | "projects" | "fromChat" | "roomProjects" | "roomCalendar" | "video" | "calendar";
  indicate: (area: Section | null) => void;
  leave: () => void;
}) {
  const { bots, groups, current } = data;
  const store = useOptionalStoreRef();
  const people = data.people ?? [];
  const canEdit = !("rights" in data) || data.rights.includes("manage");
  const canTask = !("rights" in data) || data.rights.includes("tasks");
  const threads = useShowThreads();
  const [board, load] = useState<Portfolio>();
  const [error, fail] = useState("");
  const [refresh, reload] = useState(0);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const [filter, search] = useState("");
  const [archived, archive] = useState(false);
  const [pid, select] = useState("");
  const [company, editCompany] = useState<Company>();
  const [filterCompany, byCompany] = useState("");
  const [project, editProject] = useState<Project>();
  const [original, setOriginal] = useState<Project | null>(null);
  function openProjectEditor(item: Project) {
    setOriginal(item);
    editProject(item);
  }
  const [card, editCard] = useState<Card>();
  const [schedule, period] = useState("allDates");
  const [scope, limit] = useState(page === "roomProjects" || page === "roomCalendar");
  const [view, setView] = useState(
    page === "roomCalendar" ? "calendar" : page === "fromChat" || page === "roomProjects" ? "projects" : page,
  );
  const [fromChat, requestLink] = useState(page === "fromChat");
  const first = useRef(page === "fromChat");

  const area = company ? "companies" : project ? "projects" : view;
  useEffect(() => {
    indicate(area);
    return () => indicate(null);
  }, [indicate, area]);

  const selectedGroup = groups.find((g) => g.id === current?.id);
  function freshProject(companyId = filterCompany): Project {
    return { id: crypto.randomUUID(), name: "", companyId: companyId || undefined, policy: undecided, group: selectedGroup?.id || "", archived: false };
  }
  function freshTask(projectId: string, stage: Stage = "todo", link = false): Card {
    return {
      id: crypto.randomUUID(),
      project: projectId,
      title: "",
      owner: !selectedGroup && current && bots.some((b) => b.id === current.id) ? current.id : "",
      date: "",
      stage,
      notes: "",
      source: link && current ? { room: current.id, thread: current.threadId } : undefined,
    };
  }
  useEffect(() => {
    const controller = new AbortController();
    api<Portfolio>(endpoint, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        load(result);
        if (first.current) {
          first.current = false;
          const live = result.projects.filter((p) => !p.archived);
          const target = selectedGroup ? live.find((p) => p.group === selectedGroup.id) : live[0];
          if (target) editCard(freshTask(target.id, "todo", true));
          else editProject(freshProject());
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) fail(m(cause instanceof ApiError && cause.status === 409 ? "legacyChanged" : "offline"));
      });
    return () => controller.abort();
  }, [refresh]);

  async function save(next: PortfolioChange, ok?: () => void) {
    if (busy.current || !(next.kind === "card" ? canTask : canEdit)) return;
    busy.current = true;
    setSaving(true);
    fail("");
    try {
      const { operationFailed, ...latest } = await api<Portfolio & { operationFailed?: boolean }>(endpoint + "/changes", { method: "POST", body: JSON.stringify(next), timeoutMs: 15000 });
      load(latest);
      ok?.();
      if (operationFailed) fail(m("runStartFailure"));
    } catch (cause) {
      fail(m(cause instanceof ApiError && cause.body?.error === "Original portfolio changed" ? "legacyChanged" :
        cause instanceof ApiError && cause.status === 409 ? "conflict" :
        cause instanceof ApiError && cause.status === 422 ? "nameConflict" : "failed"));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  const companies = board?.companies ?? [];
  const parentOf = (item: Project) => companies.find((c) => c.id === item.companyId);
  const writeProject = (after: Project, done: () => void) => save({
    kind: "project", after,
    before: project ? original : board?.projects.find((p) => p.id === after.id) ?? null,
    parent: parentOf(after) ?? null,
  }, done);
  const writeCard = (after: Card, done?: () => void) => save({
    kind: "card", after, before: board?.cards.find((c) => c.id === after.id) ?? null,
  }, done);
  function reset() {
    fail("");
    editCompany(undefined);
    editCard(undefined);
    editProject(undefined);
    setOriginal(null);
    requestLink(false);
  }
  const alert = error && (
    <div className="mds-error" role="alert">
      {error}
      {(error === m("conflict") || !board) && (
        <button
          className="mds-btn"
          onClick={() => {
            reset();
            load(undefined);
            reload(refresh + 1);
          }}
        >
          {m("reload")}
        </button>
      )}
    </div>
  );
  if (!board) return alert || <p role="status">{m("loading")}</p>;
  const scoped = board.projects.filter((p) => (!filterCompany || p.companyId === filterCompany) &&
    (!scope || !selectedGroup || p.group === selectedGroup.id));
  const projects = scoped.filter((p) => !p.archived);
  const roomFilter = scope && selectedGroup && (
    <button className="mds-btn" onClick={() => limit(false)}>
      <Hash />
      {groupDisplayName(selectedGroup)} · {m("allProjects")}
    </button>
  );
  const focused = projects.find((p) => p.id === pid);
  const cards = orderedCards(board.cards, projects, pid);
  const titleOf = (p: Project) => [parentOf(p)?.name, p.name].filter(Boolean).join(" · ");
  const roomName = (group: string) => {
    const g = groups.find((g) => g.id === group);
    return !group ? m("noLink") : g ? groupDisplayName(g) : m("gone");
  };
  const botName = (owner: string) => {
    const b = bots.find((b) => b.id === owner);
    const person = people.find((p) => "person:" + p.id === owner);
    return !owner ? m("noOwner") : person ? person.name : b ? nameOf(b) : m("gone");
  };
  function openSource(ref: NonNullable<Card["source"]>) {
    if (!store) return;
    const state = store.state();
    const rows = [...state.bots, ...state.groups];
    if (
      !rows.some(
        (r) => r.id === ref.room && (r.threadId === ref.thread || r.tasks?.some((t) => t.threadId === ref.thread)),
      )
    ) {
      fail(m("sourceMissing"));
      return;
    }
    if (!openThread(store.dispatch, { botId: ref.room, threadId: ref.thread }, state, threads)) {
      fail(m("sourceMissing"));
      return;
    }
    if (ref.message) store.dispatch({ type: "focusMessage", threadId: ref.thread, messageId: ref.message });
    leave();
  }
  function goto(id: string, area: "projects" | "calendar" | "video" = "projects") {
    reset();
    setView(area);
    select(id);
    search("");
    archive(false);
  }
  const actions = (
    <div className="mds-actions">
      <button className="mds-btn" type="button" onClick={reset} disabled={saving}>
        {m("cancel")}
      </button>
      <button className="mds-primary" disabled={saving} type="submit">
        <Check />
        {m(saving ? "saving" : "save")}
      </button>
    </div>
  );
  if (company) {
    const before = companies.find((c) => c.id === company.id) ?? null;
    return (
      <CompanyForm company={company} editing={!!before} projects={board.projects} submit={(after) => {
        if (companies.some((c) => c.id !== after.id && fold(c.name) === fold(after.name))) {
          fail(m("companyExists"));
          return;
        }
        void save({ kind: "company", before, after }, () => {
          editCompany(undefined);
          if (project) editProject({ ...project, companyId: after.id });
        });
      }}>
        {alert}
        <div className="mds-actions">
          <button type="button" className="mds-btn" disabled={saving} onClick={() => { editCompany(undefined); fail(""); }}>{m("cancel")}</button>
          <button className="mds-primary" disabled={saving} type="submit"><Check aria-hidden />{m(saving ? "saving" : "save")}</button>
        </div>
      </CompanyForm>
    );
  }
  if (view === "companies" && !project) {
    return <>
      {alert}
      <Companies operate={data.operate} companies={companies} projects={board.projects} edit={editCompany}
        open={(c) => { byCompany(c.id); goto(""); }}
        create={(c) => editProject(freshProject(c.id))} />
    </>;
  }
  const projectPicker = (id: string, update: (value: string) => void, all: boolean) => (
    <Select value={id} aria-label={m("project")} onChange={(e) => update(e.target.value)}>
      {all && <option value="">{m("allProjects")}</option>}
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {titleOf(p)}
        </option>
      ))}
    </Select>
  );
  if (project) {
    const exists = board.projects.some((p) => p.id === project.id);
    return (
      <form
        className="mds-form mds-registration"
        onSubmit={(e) => {
          e.preventDefault();
          if (!project.name.trim()) return;
          if (board.projects.some((p) => p.id !== project.id && p.companyId === project.companyId && fold(p.name) === fold(project.name))) {
            fail(m("exists"));
            return;
          }
          void writeProject(project, () => {
            if (filterCompany && project.companyId !== filterCompany) byCompany("");
            if (project.group !== selectedGroup?.id) limit(false);
            goto(project.archived ? "" : project.id);
            if (fromChat && !project.archived) editCard(freshTask(project.id, "todo", true));
          });
        }}
      >
        <h2>{m(exists ? "editProject" : "newProject")}</h2>
        <label>
          {m("projectName")}
          <input
            autoFocus
            dir="auto"
            value={project.name}
            required
            maxLength={100}
            pattern=".*\S.*"
            onChange={(e) => editProject({ ...project, name: e.target.value })}
          />
        </label>
        <div className="mds-company-pair">
          <label>
            {m("company")}
            <Select aria-label={m("company")} value={project.companyId ?? ""} onChange={(e) => {
              const companyId = e.target.value || undefined;
              const policy = project.policy ?? undecided;
              editProject({ ...project, companyId, policy: companyId ? policy : {
                support: policy.support === "inherit" ? "pending" : policy.support,
                automation: policy.automation === "inherit" ? "pending" : policy.automation,
              } });
            }}>
              <option value="">{m("noCompany")}</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </label>
          <button type="button" className="mds-btn" onClick={() => {
            fail("");
            editCompany({ id: crypto.randomUUID(), name: "", policy: undecided });
          }}><Plus aria-hidden />{m("newCompany")}</button>
        </div>
        <label>
          {m("projectGroup")}
          <Select value={project.group} onChange={(e) => editProject({ ...project, group: e.target.value })}>
            <option value="">{m("noLink")}</option>
            {project.group && !groups.some((g) => g.id === project.group) && (
              <option value={project.group}>{m("gone")}</option>
            )}
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {groupDisplayName(g)}
              </option>
            ))}
          </Select>
        </label>
        <PolicyFields value={project.policy ?? undecided} parent={parentOf(project)}
          change={(policy) => editProject({ ...project, policy })} />
        <FlowFields policy={project.policy ?? undecided} parent={parentOf(project)} value={project.flows}
          change={(flows) => editProject({ ...project, flows })} />
        {exists && (
          <label className="mds-check">
            <input
              type="checkbox"
              checked={project.archived}
              onChange={(e) => editProject({ ...project, archived: e.target.checked })}
            />
            {m("archive")}
          </label>
        )}
        {alert}
        {actions}
      </form>
    );
  }
  if (card) {
    if (!canTask) return <div className="mds-form">
      <button className="mds-btn" onClick={reset}><ArrowLeft />{m("back")}</button>
      <h2>{card.title}</h2><Status state={card.stage} />
      <p>{botName(card.owner)} · <Badge date={card.date} stage={card.stage} /></p>
      <p dir="auto">{card.notes}</p>
      {card.clip?.cues.map((cue, i) => <p key={i}>{cue.at}s · {cue.text}</p>)}
    </div>;
    const editing = board.cards.some((c) => c.id === card.id);
    const origin = card.source;
    const local = origin && current?.id === origin.room && current.threadId === origin.thread;
    const messages = local ? current.messages.filter((msg) => msg.kind === "text" && msg.text?.trim()).slice(-50) : [];
    return (
      <form
        className="mds-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!card.title.trim()) return;
          void writeCard(card, () => {
            reset();
            if (view === "projects") goto(card.project);
          });
        }}
      >
        <h2>{m(editing ? "editCard" : "newCard")}</h2>
        <label>
          {m("task")}
          <input
            required
            autoFocus
            maxLength={200}
            pattern=".*\S.*"
            value={card.title}
            onChange={(e) => editCard({ ...card, title: e.target.value })}
          />
        </label>
        <div className="mds-pair">
          <label>
            {m("project")}
            {projectPicker(card.project, (value) => editCard({ ...card, project: value }), false)}
          </label>
          <label>
            {m("owner")}
            <Select value={card.owner} onChange={(e) => editCard({ ...card, owner: e.target.value })}>
              <option value="">{m("noOwner")}</option>
              {people.map((p) => <option key={p.id} value={"person:" + p.id}>{m("human")} · {p.name}</option>)}
              {card.owner && !people.some((p) => "person:" + p.id === card.owner) && !bots.some((b) => b.id === card.owner) && <option value={card.owner}>{m("gone")}</option>}
              {bots.map((b) => (
                <option key={b.id} value={b.id}>
                  {nameOf(b)}
                </option>
              ))}
            </Select>
          </label>
          <label>
            {m("status")}
            <Select value={card.stage} onChange={(e) => editCard({ ...card, stage: e.target.value as Stage })}>
              {stages.map((s) => (
                <option key={s} value={s}>
                  {m(s)}
                </option>
              ))}
            </Select>
          </label>
          <label>
            {m("due")}
            <input type="date" value={card.date} onChange={(e) => editCard({ ...card, date: e.target.value })} />
          </label>
        </div>
        {(current || origin) && (
          <label className="mds-check">
            <input
              type="checkbox"
              checked={!!origin}
              onChange={(e) =>
                editCard({
                  ...card,
                  source: e.target.checked && current ? { room: current.id, thread: current.threadId } : undefined,
                })
              }
            />
            {origin
              ? m("origin") + " · " + ([...bots, ...groups].find((r) => r.id === origin.room)?.name || m("gone"))
              : m("context")}
          </label>
        )}
        {local && origin && messages.length > 0 && (
          <label>
            {m("message")}
            <Select
              value={origin.message || ""}
              onChange={(e) => {
                const msg = messages.find((x) => x.id === e.target.value);
                editCard({
                  ...card,
                  title: card.title || msg?.text?.trim().slice(0, 100) || "",
                  source: { ...origin, message: msg?.id },
                });
              }}
            >
              <option value="">{m("whole")}</option>
              {messages.map((msg) => (
                <option key={msg.id} value={msg.id}>
                  {msg.text?.slice(0, 95)}
                </option>
              ))}
            </Select>
          </label>
        )}
        {editing && origin && store && (
          <button type="button" className="mds-btn" onClick={() => openSource(origin)}>
            <MessageSquare />
            {m("origin")}
          </button>
        )}
        <label>
          {m("notes")}
          <textarea
            maxLength={5000}
            rows={3}
            value={card.notes}
            onChange={(e) => editCard({ ...card, notes: e.target.value })}
          />
        </label>
        <details open={view === "video" || !!card.clip}>
          <summary>
            <Clapperboard />
            {m("video")}
          </summary>
          <Review clip={card.clip} change={(clip) => editCard({ ...card, clip })} />
        </details>
        <small>{m("manually")}</small>
        {alert}
        {actions}
      </form>
    );
  }
  const add = () => editProject(freshProject());
  const newCard = (stage: Stage = "todo") => editCard(freshTask(pid || projects[0].id, stage));
  const cardItem = (c: Card, list = false) => {
    const bot = "rights" in data ? undefined : data.bots.find((b) => b.id === c.owner);
    return (
      <button
        data-maestro-card={c.id}
        key={c.id}
        className={list ? "mds-row" : "mds-card"}
        draggable={canTask && !list && !saving}
        onDragStart={(e) => e.dataTransfer.setData("application/x-maestro", c.id)}
        onClick={() => {
          fail("");
          editCard(c);
        }}
      >
        <span className="mds-cardtitle">
          {list && <small>{projects.filter((p) => p.id === c.project).map(titleOf)}</small>}
          <b>{c.title}</b>
          {c.clip && (
            <small>
              <Clapperboard />
              {c.clip.name} · {c.clip.cues.length}
            </small>
          )}
        </span>
        {list && <Status state={c.stage} />}
        <span className="mds-owner">
          {bot && <BotAvatar bot={bot} state="happy" size={23} animated={false} />}
          <small>{botName(c.owner)}</small>
        </span>
        <Badge date={c.date} stage={c.stage} />
      </button>
    );
  };
  const addButton = (projects.length ? canTask : canEdit) && (
    <button className="mds-primary" onClick={() => (projects.length ? newCard() : add())}>
      <Plus />
      {m(projects.length ? "newCard" : "newProject")}
    </button>
  );
  if (view === "calendar" || view === "video") {
    const video = view === "video";
    const next = new Date();
    next.setDate(next.getDate() + 7);
    const shown = video
      ? cards.filter((c) => fold(c.title + " " + c.clip?.name).includes(fold(filter)))
      : cards.filter(
          (c) =>
            schedule === "allDates" ||
            (schedule === "overdue"
              ? c.date && c.date < localDay() && c.stage !== "done"
              : c.date >= localDay() && c.date < localDay(next)),
        );
    return (
      <>
        {alert}
        <div className="mds-heading">
          <h2>{m(view)}</h2>
          {addButton}
        </div>
        <div className="mds-toolbar">
          {roomFilter}
          {projectPicker(pid, select, true)}
          {video ? (
            <input
              type="search"
              value={filter}
              onChange={(e) => search(e.target.value)}
              placeholder={m("task")}
              aria-label={m("task")}
            />
          ) : (
            <Select aria-label={m("due")} value={schedule} onChange={(e) => period(e.target.value)}>
              <option value="allDates">{m("allDates")}</option>
              <option value="thisWeek">{m("thisWeek")}</option>
              <option value="overdue">{m("overdue")}</option>
            </Select>
          )}
          {focused && (
            <button className="mds-btn" onClick={() => goto(pid)}>
              <Columns3 />
              {m("board")}
            </button>
          )}
        </div>
        {video && !!shown.length && <p>{m("selectTask")}</p>}
        {!shown.length && <p className="mds-empty">{m(!projects.length ? "newFirst" : video ? "empty" : "noCards")}</p>}
        {shown.map((c) => cardItem(c, true))}
      </>
    );
  }
  if (focused) {
    return (
      <>
        {alert}
        <div className="mds-toolbar">
          <button className="mds-btn" onClick={() => goto("")}>
            <ArrowLeft />
            {m("projects")}
          </button>
          {data.openRoom && focused.group && groups.some((g) => g.id === focused.group) && (
            <button className="mds-btn" onClick={() => data.openRoom?.(focused.group)}>
              <Hash />
              {roomName(focused.group)}
            </button>
          )}
          <button className="mds-btn" onClick={() => goto(pid, "calendar")}>
            <CalendarDays />
            {m("calendar")}
          </button>
        </div>
        <div className="mds-heading">
          <h2>{focused.name}</h2>
          {data.operate && !focused.archived && <button className="mds-btn" onClick={() => data.operate?.("project/" + focused.id)}>
            <CirclePlay aria-hidden />{m("tryRules")}
          </button>}
          {canEdit && <button
            aria-label={m("editProject")}
            title={m("editProject")}
            className="mds-icon"
            onClick={() => openProjectEditor(focused)}
          >
            <Pencil />
          </button>}
          {addButton}
        </div>
        <p>{[parentOf(focused)?.name, policyLabel(focused.policy, parentOf(focused))].filter(Boolean).join(" · ")}</p>
        <div className="mds-board">
          {stages.map((stage) => {
            const column = cards.filter((c) => c.stage === stage);
            return (
              <section
                key={stage}
                data-stage={stage}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes("application/x-maestro")) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const item = cards.find((c) => c.id === e.dataTransfer.getData("application/x-maestro"));
                  if (item && item.stage !== stage) void writeCard({ ...item, stage });
                }}
              >
                <h3>
                  <Status state={stage} />
                  <small>{column.length}</small>
                </h3>
                {column.map((c) => cardItem(c))}
                {canTask && <button disabled={saving} className="mds-add" onClick={() => newCard(stage)}>
                  <Plus />
                  {m("newCard")}
                </button>}
              </section>
            );
          })}
        </div>
      </>
    );
  }
  const shown = scoped.filter(
    (p) => p.archived === archived && fold([p.name, parentOf(p)?.name, roomName(p.group)].join(" ")).includes(fold(filter)),
  );
  return (
    <>
      {alert}
      <div className="mds-heading">
        <h2>{m("projects")}</h2>
        {canEdit && <button className="mds-primary" onClick={add}>
          <Plus />
          {m("newProject")}
        </button>}
      </div>
      <div className="mds-toolbar">
        {roomFilter}
        {!!companies.length && (
          <Select aria-label={m("company")} value={filterCompany} onChange={(e) => byCompany(e.target.value)}>
            <option value="">{m("allCompanies")}</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}
        <label className="mds-find">
          <Search />
          <input
            placeholder={m("project")}
            type="search"
            aria-label={m("project")}
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button aria-pressed={archived} className="mds-btn" onClick={() => archive(!archived)}>
          <Folder />
          {m("archived")}
        </button>
        {current && (
          <button
            className="mds-btn"
            onClick={() => {
              if (!projects.length || (selectedGroup && !projects.some((p) => p.group === selectedGroup.id))) {
                requestLink(true);
                add();
                return;
              }
              editCard(freshTask((projects.find((p) => p.group === selectedGroup?.id) || projects[0]).id, "todo", true));
            }}
          >
            <ListPlus />
            {m("fromChat")}
          </button>
        )}
      </div>
      {!shown.length && <p className="mds-empty">{m(filter ? "empty" : archived ? "noneArchived" : filterCompany ? "noCompanyProjects" : "newFirst")}</p>}
      <div className="mds-list">
        {shown.map((p) => {
          const tasks = board.cards.filter((c) => c.project === p.id);
          const count = tasks.filter((c) => c.stage === "done").length;
          return (
            <section key={p.id}>
              <small>
                <Hash />
                {roomName(p.group)}
              </small>
              <small>{[parentOf(p)?.name, policyLabel(p.policy, parentOf(p))].filter(Boolean).join(" · ")}</small>
              <button disabled={archived && !canEdit} onClick={() => (archived ? openProjectEditor(p) : goto(p.id))}>
                <b>{p.name}</b>
                <ArrowRight />
              </button>
              <span>
                <small>
                  {count} / {tasks.length} {m("complete")}
                </small>
                <small>
                  {tasks.filter((c) => c.stage === "review").length} · {m("review")}
                </small>
              </span>
              <progress value={count} max={tasks.length || 1} />
              <div>
                {archived ? canEdit && (
                  <button
                    className="mds-btn"
                    onClick={() =>
                      void writeProject({ ...p, archived: false }, () =>
                        goto(p.id),
                      )
                    }
                  >
                    {m("restore")}
                  </button>
                ) : (
                  <>
                    <button className="mds-btn" onClick={() => goto(p.id)}>
                      <Columns3 />
                      {m("board")}
                    </button>
                    <button className="mds-btn" onClick={() => goto(p.id, "calendar")}>
                      <CalendarDays />
                      {m("calendar")}
                    </button>
                  </>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
