/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { Check, Code2, Sparkles, Webhook } from "lucide-react";
import {
  resolvePolicy, supportModes, tools, undecided, type Company, type Policy, type ProjectPolicy,
} from "../../../shared/maestro";
import { nativeDesk } from "@/lib/maestro-preview";
import { m } from "./work";

const supportHints = {
  pending: "pendingHint", none: "noneHint", bots: "botHint", helpdesk: "deskHint", hybrid: "hybridHint",
} as const;
const icons = { webhooks: Webhook, scripts: Code2, ai: Sparkles };
const hints = { webhooks: "webhookHint", scripts: "scriptHint", ai: "aiHint" } as const;

export function automationLabel(value: Policy["automation"]) {
  return value === "pending" ? m("pending") : value.length ? value.map(m).join(" + ") : m("manual");
}

export function policyLabel(policy: ProjectPolicy = undecided, company?: Company) {
  const resolved = resolvePolicy(policy, company?.policy);
  return m(resolved.support) + " · " + automationLabel(resolved.automation);
}

export function PolicyFields({ value, parent, change }: {
  value: ProjectPolicy;
  parent?: Company;
  change: (next: ProjectPolicy) => void;
}) {
  const resolved = resolvePolicy(value, parent?.policy);
  const own = Array.isArray(value.automation) ? value.automation : [];
  const support = (mode: ProjectPolicy["support"]) => (
    <button key={mode} type="button" className="ui-button ui-button-md" aria-pressed={value.support === mode}
      onClick={() => change({ ...value, support: mode })}>{m(mode)}</button>
  );
  function automation(mode: ProjectPolicy["automation"], label: string) {
    const checked = Array.isArray(mode)
      ? Array.isArray(value.automation) && !value.automation.length
      : value.automation === mode;
    return (
      <button type="button" className="ui-button ui-button-md" aria-pressed={checked}
        onClick={() => change({ ...value, automation: mode })}>{label}</button>
    );
  }
  return (
    <>
      {parent && <div className="mds-parent">
        <small>{m("companyDefault")} · {parent.name}</small>
        {policyLabel(parent.policy)}
      </div>}
      <fieldset className="mds-policy">
        <legend>{m("support")}</legend>
        <div className="mds-choices">
          {parent && support("inherit")}
          {supportModes.map(support)}
        </div>
        <small>{m(supportHints[resolved.support])}</small>
      </fieldset>
      <fieldset className="mds-policy">
        <legend>{m("auto")}</legend>
        <div className="mds-choices">
          {parent && automation("inherit", m("inherit"))}
          {automation("pending", m("pending"))}
          {automation([], m("manual"))}
        </div>
        <div className="mds-tools">
          {tools.map((tool) => {
            const Icon = icons[tool];
            const selected = own.includes(tool);
            return (
              <button type="button" className="ui-button ui-button-lg" key={tool} aria-pressed={selected}
                aria-label={m(tool)}
                onClick={() => change({
                  ...value, automation: tools.filter((item) => item === tool ? !selected : own.includes(item)),
                })}>
                <span><Icon size={16} aria-hidden />{m(tool)}{selected && <Check size={16} aria-hidden />}</span>
                <small>{m(hints[tool])}</small>
              </button>
            );
          })}
        </div>
        <small>{m("selectTools")}</small>
      </fieldset>
      <div role="status" className="mds-result">
        <b>{policyLabel(value, parent)}</b>
        {Array.isArray(resolved.automation) && !resolved.automation.includes("ai") && <span>{m("policyAiOff")}</span>}
        <small>{m(nativeDesk ? "nativeFlows" : "policyPreview")}</small>
      </div>
    </>
  );
}
