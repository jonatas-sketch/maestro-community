/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { Select } from "../Select";
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  FolderKanban,
  Hash,
  Inbox,
  Layers3,
  ListPlus,
  MessageCircle,
  MessagesSquare,
  Moon,
  Network,
  PanelsTopLeft,
  Plug,
  Plus,
  Search,
  Settings,
  Settings2,
  Sun,
  Users,
  Workflow,
  X,
  type LucideIcon,
} from "lucide-react";
import { groupDisplayName } from "@/lib/group-name";
import { nativeDesk, previewName } from "@/lib/maestro-preview";
import { applySkin, readSkin, subscribeSkin } from "@/lib/skins";
import { useShowThreads } from "@/lib/thread-preferences";
import { closeInbox, openInbox, useInboxPanel } from "@/state/inbox";
import { openBotThread } from "@/state/thread-navigation";
import { openBot, type Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useStoreSelector } from "@/state/store-select";
import { BotAvatar } from "../Avatar";
import { openBotSettings } from "../bot-panel/panel-link";
import { NewRoomPanel } from "../SidebarNewRoomPanel";
import { Operations, type Selection } from "./Operations";
import { WhatsApp } from "./WhatsApp";
import { Projects } from "./Projects";
import { fold, m, nameOf, sections, type Directory, type Page, type Section } from "./work";
import "./desk.css";
import "./registration.css";

const panelIcons: Record<Section, LucideIcon> = {
  groups: Hash,
  team: Users,
  companies: Building2,
  projects: FolderKanban,
  calendar: CalendarDays,
  video: Clapperboard,
  draft: MessageCircle,
  operations: Workflow,
};
import { DeskContext } from "./RoomTools";

export function DeskHeader({ close }: { close: () => void }) {
  const show = useContext(DeskContext);
  function open(page: Page) {
    close();
    show(page);
  }
  return (
    <div data-maestro-preview="">
      <div className="mds-place">
        <button onClick={() => open("workspace")} aria-label={m("workspace")}>
          <img src="/maestro.svg" width={34} height={34} alt="" />
          <span>
            <b>{previewName}</b>
            <small>{m("nativeMode")}</small>
          </span>
          <ChevronDown size={15} />
        </button>
      </div>
      <div className="mds-links">
        <button onClick={() => open("groups")}>
          <Hash />
          {m("groups")}
        </button>
        <button onClick={() => open("team")}>
          <Users />
          {m("team")}
        </button>
        <button onClick={() => open("companies")}>
          <Building2 aria-hidden />
          {m("companies")}
        </button>
        <button onClick={() => open("projects")}>
          <FolderKanban />
          {m("projects")}
        </button>
      </div>
    </div>
  );
}

function Face({ bot }: { bot: Bot }) {
  return (
    <span className="mds-face">
      <BotAvatar bot={bot} state="happy" size={38} animated={false} />
    </span>
  );
}
function botsForHistory(data: Directory, selected: string) {
  return selected ? data.bots.find(b => b.id === selected) : undefined;
}
function DirectoryPage({
  team,
  data,
  create,
  map,
}: {
  team: boolean;
  data: Directory;
  create: () => void;
  map: () => void;
}) {
  const [query, search] = useState("");
  const [area, filter] = useState("");
  const [history, inspect] = useState("");
  const current = botsForHistory(data, history);
  const label = m(team ? "search" : "groupSearch");
  const { bots, groups, openRoom } = data;
  const areas = [...new Set(bots.map((b) => b.section).filter((s): s is string => !!s))];
  const people = bots.filter(
    (b) => (!area || b.section === area) && fold([b.name, b.title, b.section].join(" ")).includes(fold(query)),
  );
  const rooms = groups.filter((g) => fold(groupDisplayName(g)).includes(fold(query)));
  if (current && nativeDesk) {
    const tasks = current.tasks?.filter(task => fold(task.title || "").includes(fold(query))) ?? [];
    return <>
      <div className="mds-heading">
        <button className="mds-btn" onClick={() => { inspect(""); search(""); }}>{m("team")}</button>
        <h2>{current.name} · {m("native")}</h2>
      </div>
      <div className="mds-toolbar">
        <label className="mds-find"><Search /><input type="search" value={query} aria-label={m("searchHistory")}
          placeholder={m("searchHistory")} onChange={e => search(e.target.value)} /></label>
      </div>
      <div className="mds-list">
        {!tasks.length && <p className="mds-empty">{m("empty")}</p>}
        {tasks.map(task => <button className="mds-row mds-group" key={task.threadId}
          onClick={() => openRoom(current.id, false, task.threadId)}>
          <MessagesSquare /><span><b>{task.title || m("native")}</b>
          <small>{new Date(task.createdAt).toLocaleString()}</small></span>
          {task.threadId === current.threadId && <Check />}<ChevronRight />
        </button>)}
      </div>
    </>;
  }
  return (
    <>
      <div className="mds-heading">
        <h2>{m(team ? "team" : "groups")}</h2>
        {team && (
          <button className="mds-btn" onClick={map}>
            <Network />
            {m("map")}
          </button>
        )}
        <button className="mds-primary" onClick={create}>
          <Plus />
          {m(team ? "newBot" : "newGroup")}
        </button>
      </div>
      <div className="mds-toolbar">
        <label className="mds-find">
          <Search />
          <input
            placeholder={label}
            aria-label={label}
            value={query}
            onChange={(e) => search(e.target.value)}
            type="search"
          />
        </label>
        {team && areas.length > 0 && (
          <Select value={area} aria-label={m("department")} onChange={(e) => filter(e.target.value)}>
            <option value="">{m("all")}</option>
            {areas.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </Select>
        )}
      </div>
      {team ? (
        <>
          {people.length === 0 && <p className="mds-empty">{m("empty")}</p>}
          {[...new Set(people.map((b) => b.section || ""))].map((s) => (
            <section key={s}>
              <h3>{s || previewName}</h3>
              {people
                .filter((b) => (b.section || "") === s)
                .map((b) => (
                  <div key={b.id} className="mds-row">
                    <button className="mds-person" onClick={() => openRoom(b.id, true)}>
                      <Face bot={b} />
                      <span>
                        <b>{nameOf(b)}</b>
                        <small>
                          {b.busy
                            ? m("busy")
                            : b.title && b.title !== nameOf(b)
                              ? b.title
                              : b.modelSelection?.model || b.section}
                        </small>
                      </span>
                    </button>
                    <button
                      className="mds-icon"
                      title={m("profile")}
                      aria-label={m("profile") + " · " + b.name}
                      onClick={() => openRoom(b.id, true)}
                    >
                      <Settings2 />
                    </button>
                    {nativeDesk && !!b.tasks?.length && <button className="mds-btn" aria-label={m("native") + " · " + b.name}
                      onClick={() => { search(""); inspect(b.id); }}><MessagesSquare />{b.tasks.length}</button>}
                    <button className="mds-btn" aria-label={m("talk") + " · " + b.name} onClick={() => openRoom(b.id)}>
                      <MessageCircle />
                      <span>{m("talk")}</span>
                    </button>
                  </div>
                ))}
            </section>
          ))}
        </>
      ) : (
        <>
          {!rooms.length && <p className="mds-empty">{m(groups.length ? "empty" : "noGroup")}</p>}
          {rooms.map((g) => (
            <button key={g.id} className="mds-row mds-group" onClick={() => openRoom(g.id)}>
              <span className="mds-hash">
                <Hash />
              </span>
              <span>
                <b>{groupDisplayName(g)}</b>
                <small>
                  {g.memberIds.length} {m("members")}
                  {g.section && " · " + g.section}
                  {g.unread && " · " + m("unread")}
                </small>
              </span>
              <span className="mds-pile">
                {bots
                  .filter((b) => g.memberIds.includes(b.id))
                  .slice(0, 4)
                  .map((b) => (
                    <Face key={b.id} bot={b} />
                  ))}
              </span>
              <ChevronRight />
            </button>
          ))}
        </>
      )}
    </>
  );
}

function Workspaces() {
  if (nativeDesk) return <>
    <h2>{m("workspaces")}</h2>
    <div className="mds-spaces">
      <div className="mds-place-option"><Check /><b>{nativeDesk.name}</b><small>{m("local")}</small></div>
      {nativeDesk.spaces.filter(s => s.origin !== location.origin).map(s =>
        <a key={s.origin} href={s.origin + "/"} referrerPolicy="no-referrer"><Layers3 /><b>{s.name}</b><ArrowRight /></a>)}
    </div>
    <p>{m("nativeSpaces")}</p>
  </>;
  return null;
}

function Draft({ text, change }: { text: string; change: (v: string) => void }) {
  const [status, set] = useState("");
  return (
    <>
      <h3>{m("waManual")}</h3>
      <p>{m("noSend")}</p>
      <label className="mds-field">
        {m("draftLabel")}
        <textarea
          rows={3}
          maxLength={4000}
          value={text}
          onChange={(e) => {
            change(e.target.value);
            set("");
          }}
        />
      </label>
      <div className="mds-actions">
        <small role="status">{status}</small>
        <button
          className="mds-btn"
          onClick={() => {
            change("");
            set("");
          }}
        >
          {m("clear")}
        </button>
        <button
          disabled={!text.trim()}
          className="mds-primary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              set(m("copied"));
            } catch {
              set(m("copyError"));
            }
          }}
        >
          {m("copy")}
        </button>
      </div>
    </>
  );
}

function Sheet({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return createPortal(
    <dialog
      className="mds"
      ref={ref}
      aria-label={"Maestro · " + previewName}
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

export function DeskFrame({
  children,
  hideDrawer,
  hidden,
}: {
  children: ReactNode;
  hideDrawer: () => void;
  hidden: boolean;
}) {
  if (!previewName) return <>{children}</>;
  return (
    <MaestroDesk hideDrawer={hideDrawer} hidden={hidden}>
      {children}
    </MaestroDesk>
  );
}

function MaestroDesk({ children, hideDrawer, hidden }: { children: ReactNode; hideDrawer: () => void; hidden: boolean }) {
  const [page, show] = useState<Page | null>(null);
  const [selection, select] = useState<Selection>({ target: "", channel: "local" });
  const [draft, setDraft] = useState("");
  const [subpage, indicate] = useState<Section | null>(null);
  const [visit, revisit] = useState(0);
  const store = useStoreRef();
  const threads = useShowThreads();
  const inbox = useInboxPanel();
  const mode = useStoreSelector((s) => s.activeView);
  const bots = useStoreSelector((s) => s.bots);
  const groups = useStoreSelector((s) => s.groups);
  const selected = useStoreSelector((s) => s.selectedId);
  const skin = useSyncExternalStore(subscribeSkin, readSkin);
  const dark = ["graphite", "midnight", "classic-midnight", "foundry", "dusk", "halloween", "diwali", "aurora"].includes(
    skin,
  );
  const { dispatch } = store;
  const close = () => show(null);
  const leave = () => {
    close();
    hideDrawer();
    closeInbox();
  };
  const fork = useStoreSelector((s) => s.forkPanel);
  const room = mode === "chat" ? [...groups, ...bots].find((x) => x.id === selected) : undefined;
  function operate(next: Selection) {
    select(next);
    show("operations");
  }
  const data: Directory = {
    operate: nativeDesk ? (target) => operate({ target, channel: "local" }) : undefined,
    bots: bots.filter((b) => !b.hidden && !b.movedTo),
    groups: groups.filter((g) => !g.dm),
    current:
      room && fork && fork.ownerId === room.id ? { ...room, messages: fork.messages, threadId: fork.threadId } : room,
    openRoom(id, settings, threadId) {
      const bot = bots.find((b) => b.id === id);
      leave();
      if (bot && threadId) openBotThread(dispatch, bot, threadId, threads);
      else if (bot && settings) openBotSettings(dispatch, "overview", { botId: bot.id });
      else if (bot) openBot(dispatch, bot, threads);
      else dispatch({ type: "select", id });
    },
  };
  const rail: [
    keyof typeof panelIcons | "feed" | "native" | "inbox" | "fromChat" | "auto" | "apps" | "settings" | "light" | "dark",
    LucideIcon,
    () => void,
    boolean?,
  ][] = [
    [
      "native",
      MessagesSquare,
      () => {
        leave();
        dispatch({ type: "select", id: selected });
      },
      mode === "chat" && !inbox.open,
    ],
    [
      "inbox",
      Inbox,
      () => {
        close();
        hideDrawer();
        if (inbox.open) closeInbox();
        else openInbox();
      },
      inbox.open,
    ],
    ["groups", Hash, () => show("groups")],
    ["team", Users, () => show("team")],
    ["companies", Building2, () => show("companies")],
    ["projects", FolderKanban, () => show("projects")],
    ["calendar", CalendarDays, () => show("calendar")],
    ["fromChat", ListPlus, () => show("fromChat")],
    [
      "auto",
      Workflow,
      () => {
        leave();
        dispatch({ type: "showRoutines", view: "list" });
      },
      mode === "routines",
    ],
    ["video", Clapperboard, () => show("video")],
    ["draft", MessageCircle, () => show("draft")],
    [
      "apps",
      Plug,
      () => {
        leave();
        dispatch({ type: "togglePlugins", open: true });
      },
    ],
    [
      dark ? "light" : "dark",
      dark ? Sun : Moon,
      () => {
        close();
        applySkin(dark ? "daylight" : "graphite");
      },
    ],
    [
      "settings",
      Settings,
      () => {
        leave();
        dispatch({ type: "toggleAppSettings", open: true });
      },
    ],
  ];
  const shortcuts = rail.filter(([key]) => key !== "fromChat" || data.current);
  const area = subpage ?? page;
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    tabs.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [area]);
  function switchTab(key: Section) {
    if (page === key && area !== key) revisit((n) => n + 1);
    show(key);
  }
  return (
    <DeskContext.Provider value={show}>
      {children}
      <nav hidden={hidden} className="mds-rail" aria-label="Maestro">
        {shortcuts.map(([key, Icon, open, active]) => (
          <button
            type="button"
            key={key}
            title={m(key)}
            aria-label={m(key)}
            data-maestro-action={key}
            onClick={open}
            aria-pressed={active}
          >
            <Icon size={19} />
          </button>
        ))}
      </nav>
      {page === "newGroup" ? (
        createPortal(<NewRoomPanel onClose={close} />, document.body)
      ) : (
        page && (
          <Sheet close={close}>
            <header className="mds-bar">
              <button className="mds-switch" onClick={() => show("workspace")}>
                <img alt="" width={28} height={28} src="/maestro.svg" />
                {previewName}
                <ChevronDown />
              </button>
              <button className="mds-icon" aria-label={m("more")} onClick={() => show("more")}>
                <PanelsTopLeft />
              </button>
              <button className="mds-icon" aria-label={m("close")} onClick={close}>
                <X />
              </button>
            </header>
            <div ref={tabs} className="mds-tabs">
              {sections.filter((key) => key !== "operations" || nativeDesk).map((key) => {
                const Icon = panelIcons[key];
                return (
                  <button key={key} aria-pressed={key === area} onClick={() => switchTab(key)}>
                    <Icon />
                    {m(key)}
                  </button>
                );
              })}
            </div>
            <div className="mds-body">
              {page === "workspace" ? (
                <Workspaces />
              ) : page === "more" ? (
                <div className="mds-spaces">
                  {shortcuts.map(([key, Icon, open]) => (
                    <button key={key} onClick={open}>
                      <Icon />
                      {m(key)}
                    </button>
                  ))}
                </div>
              ) : page === "operations" ? (
                (nativeDesk) && <Operations selection={selection} select={select} register={() => show("companies")} />
              ) : page === "draft" ? (
                <WhatsApp bots={data.bots} operate={nativeDesk ? (channel) => operate({ ...selection, channel }) : undefined}>
                  <Draft text={draft} change={setDraft} />
                </WhatsApp>
              ) : page === "groups" || page === "team" ? (
                <>
                <DirectoryPage
                  key={page}
                  team={page === "team"}
                  data={data}
                  map={() => {
                    leave();
                    dispatch({ type: "showTeamMap" });
                  }}
                  create={() => {
                    leave();
                    if (page === "team") dispatch({ type: "newBot" });
                    else show("newGroup");
                  }}
                />
                </>
              ) : (
                <Projects key={page + visit} page={page} indicate={indicate} data={data} leave={leave} />
              )}
            </div>
          </Sheet>
        )
      )}
    </DeskContext.Provider>
  );
}
