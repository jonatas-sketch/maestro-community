/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { useEffect, useState } from "react";
import { Check, ChevronDown, RotateCcw, Workflow } from "lucide-react";
import { nativeDesk } from "@/lib/maestro-preview";
import { api } from "@/state/api";
import { Select } from "../Select";
import { resolvePolicy, type Company, type ProjectPolicy } from "../../../shared/maestro";
import {
  combine, custom, hooks, models, plan, scripts, situations, type Flow, type Flows,
  type Model, type Resources, type Situation,
} from "../../../shared/maestro-flows";
import { fold, m } from "./work";
import "./flows.css";

const scriptNames = { summary: "runScript", deadlines: "flowDates", owners: "flowOwners" } as const;
const hookNames = { events: "flowEvents", audit: "flowAudit" } as const;
export const hookTitle = (key: keyof typeof hookNames) => m(hookNames[key]);
export const modelTitle = (id: Model) => id === "off" ? m("policyAiOff") : id === "qwen2.5:0.5b" ? "Qwen 2.5 · 0.5B" : "Qwen 2.5 · 3B";
const labels = {
  greeting: "flowGreeting", question: "flowQuestion", handoff: "flowHandoff", work: "runWork",
  created: "flowCreated", changed: "flowChanged", review: "flowReview", completed: "flowDone",
} as const;
export const situationTitle = (id: Situation) => m(labels[id]);
type Props = {
  policy: ProjectPolicy; parent?: Company; value?: Flows; change: (next?: Flows) => void;
};

function Editor({ policy, parent, value, change }: Props) {
  const [selected, choose] = useState<Situation>("question");
  const [query, search] = useState("");
  const [resources, set] = useState<Resources>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Resources>("/api/maestro/resources", { signal: controller.signal }).then(set)
      .catch(() => { if (!controller.signal.aborted) fail(true); });
    return () => controller.abort();
  }, []);
  const effective = resolvePolicy(policy, parent?.policy);
  const own = value?.[selected];
  const resolved = plan(effective, selected, combine(value, parent?.flows));
  const options = resources?.bots ?? [];
  const author = options.find((b) => b.id === resolved.bot);
  const matched = options.filter((p) => p.id === resolved.bot || fold([p.name, p.title, p.section].join(" ")).includes(fold(query)));
  const message = selected === "greeting" || selected === "question" || selected === "handoff";
  const silent = message && (effective.support === "none" || effective.support === "pending");
  const manual = effective.automation === "pending" ? [] : effective.automation;
  const desk = effective.support === "helpdesk" || (selected === "handoff" && effective.support === "hybrid");
  const rule = selected === "greeting" || (selected === "handoff" && desk);
  const standard = parent ? "inherit" : "flowDefault";
  function update<K extends keyof Flow>(field: K, next?: Flow[K]) {
    change(custom(value, selected, field, next));
  }
  function revert() {
    const copy = { ...value };
    delete copy[selected];
    change(Object.keys(copy).length ? copy : undefined);
    search("");
  }
  function heading(field: keyof Flow) {
    return <div className="mds-flow-line">
      <b>{m(field === "bot" ? "flowBot" : field === "model" ? "flowModel" : field)}</b>
      {own?.[field] === undefined ? <small>{m(parent ? "flowInherited" : "flowAuto")}</small> :
        <button type="button" onClick={() => update(field)}><RotateCcw aria-hidden />{m(standard)}</button>}
    </div>;
  }
  if (failed) return <div role="alert">{m("flowUnavailable")}</div>;
  if (!resources) return <p>{m("loading")}</p>;
  return <div className="mds-flow-layout">
    <div className="mds-flow-menu" role="group" aria-label={m("flowWhen")}>
      {situations.map((key) => <button key={key} type="button" aria-pressed={selected === key}
        data-flow={key} onClick={() => { choose(key); search(""); }}>
        <span>{situationTitle(key)}</span>
        <small>{m(value?.[key] ? "flowOwn" : parent ? "flowInherited" : "flowAuto")}</small>
      </button>)}
    </div>
    <div className="mds-flow-fields" key={selected}>
      <div className="mds-flow-title">
        <b>{situationTitle(selected)}</b>
        {own && <button type="button" onClick={revert}><RotateCcw aria-hidden />{m("flowReset")}</button>}
      </div>
      <small>{m(silent ? "runNoAction" : !message ? "flowInternal" : desk ? "flowDesk" : "flowReply")}</small>
      <section>
        {heading("bot")}
        {options.length > 6 && <input type="search" value={query} autoComplete="off" placeholder={m("flowSearch")}
          aria-label={m("flowSearch")} onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />}
        <Select value={resolved.bot} aria-label={m("flowBot")} onChange={(e) => update("bot", e.target.value)}>
          <option value="maestro">Maestro</option>
          {!author && resolved.bot !== "maestro" && <option value={resolved.bot}>{m("gone")}</option>}
          {matched.map((p) => <option value={p.id} key={p.id}>{[p.section, p.name].filter(Boolean).join(" · ")}</option>)}
        </Select>
        {query && !matched.some((p) => fold([p.name, p.section, p.title].join(" ")).includes(fold(query))) && <small>{m("empty")}</small>}
        {author?.title && <small>{author.title}</small>}
      </section>
      <section>
        {heading("model")}
        <Select value={resolved.model} disabled={!manual.includes("ai")} aria-label={m("flowModel")}
          onChange={(e) => update("model", e.target.value as Model)}>
          {models.map((id) => <option key={id} value={id} disabled={!resources.models.includes(id)}>
            {modelTitle(id)}{!resources.models.includes(id) ? " · " + m("flowOffline") : ""}
          </option>)}
        </Select>
        {!manual.includes("ai") ? <small>{m("flowEnable")}</small> : rule && <small>{m("flowRule")}</small>}
      </section>
      <section>
        {heading("scripts")}
        <div className="mds-flow-chips">
          {scripts.map((id) => {
            const active = resolved.scripts.includes(id);
            return <button type="button" className="mds-btn" disabled={!manual.includes("scripts")}
              aria-pressed={active} key={id} onClick={() => update("scripts", scripts.filter((s) =>
                s === id ? !active : resolved.scripts.includes(s)))}>
              {active && <Check aria-hidden />}{m(scriptNames[id])}
            </button>;
          })}
        </div>
        {!manual.includes("scripts") && <small>{m("flowEnable")}</small>}
      </section>
      <section>
        {heading("webhooks")}
        <div className="mds-flow-chips">
          {hooks.map((id) => {
            const active = resolved.webhooks.includes(id);
            return <button type="button" className="mds-btn" disabled={!manual.includes("webhooks")} aria-pressed={active}
              key={id} onClick={() => update("webhooks", hooks.filter((h) => h === id ? !active : resolved.webhooks.includes(h)))}>
              {active && <Check aria-hidden />}{hookTitle(id)}
            </button>;
          })}
        </div>
        <small>{m(manual.includes("webhooks") ? "flowHookHelp" : "flowEnable")}</small>
      </section>
    </div>
  </div>;
}

export function FlowFields(props: Props) {
  const [expanded, open] = useState(false);
  if (!nativeDesk) return null;
  const count = Object.keys(props.value ?? {}).length;
  return <div className="mds-flows">
    <button className="mds-flow-toggle" type="button" aria-expanded={expanded} aria-label={m("flows")}
      onClick={() => open(!expanded)}>
      <Workflow aria-hidden /><span>{m("flows")}<small>{m("flowCustom")} · {count}/{situations.length}</small></span>
      <ChevronDown aria-hidden />
    </button>
    {expanded && <>
      <small>{m(nativeDesk ? "nativeFlows" : props.parent ? "flowInheritance" : "flowIntro")}</small>
      <Editor {...props} />
    </>}
  </div>;
}
