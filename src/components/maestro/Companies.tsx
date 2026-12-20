/* Modified for Maestro Community. See CHANGES.md and NOTICE. */
import { useState, type ReactNode } from "react";
import { ArrowRight, Building2, CirclePlay, FolderPlus, Pencil, Plus, Search } from "lucide-react";
import { type Company, type Project, resolvePolicy, undecided } from "../../../shared/maestro";
import { fold, m } from "./work";
import { FlowFields } from "./FlowFields";
import { PolicyFields, policyLabel } from "./PolicyFields";

export function CompanyForm({ company, projects, editing, submit, children }: {
  company: Company;
  projects: Project[];
  editing: boolean;
  submit: (value: Company) => void;
  children: ReactNode;
}) {
  const [value, set] = useState(company);
  const links = projects.filter((p) => p.companyId === value.id &&
    (p.policy?.support === "inherit" || p.policy?.automation === "inherit"));
  return (
    <form className="mds-form mds-registration" onSubmit={(e) => {
      e.preventDefault();
      if (value.name.trim()) submit({ ...value, name: value.name.trim() });
    }}>
      <h2>{m(editing ? "editCompany" : "newCompany")}</h2>
      <label>{m("companyName")}
        <input autoFocus dir="auto" required pattern=".*\S.*" maxLength={100} value={value.name}
          onChange={(e) => set({ ...value, name: e.target.value })} />
      </label>
      <PolicyFields value={value.policy} change={(policy) => set({ ...value, policy: resolvePolicy(policy) })} />
      <FlowFields policy={value.policy} value={value.flows} change={(flows) => set({ ...value, flows })} />
      {!!links.length && <div className="mds-impact">
        <b>{m("linkedProjects")} · {links.length}</b>
        {links.map((p) => <small key={p.id}>{p.name} · {policyLabel(p.policy, value)}</small>)}
      </div>}
      {children}
    </form>
  );
}

export function Companies({ companies, projects, edit, open, create, operate }: {
  operate?: (target: string) => void;
  companies: Company[];
  projects: Project[];
  edit: (c: Company) => void;
  open: (c: Company) => void;
  create: (c: Company) => void;
}) {
  const [query, search] = useState("");
  const shown = companies.filter((c) => fold(c.name).includes(fold(query)));
  return (
    <>
      <div className="mds-heading">
        <h2>{m("companies")}</h2>
        <button className="mds-primary" onClick={() => edit({ id: crypto.randomUUID(), name: "", policy: undecided })}>
          <Plus aria-hidden />{m("newCompany")}
        </button>
      </div>
      {!companies.length ? <p className="mds-empty">{m("companyIntro")}</p> :
        <div className="mds-toolbar">
          <label className="mds-find">
            <Search aria-hidden />
            <input type="search" dir="auto" placeholder={m("companySearch")} aria-label={m("companySearch")}
              value={query} onChange={(e) => search(e.target.value)} />
          </label>
        </div>}
      {!shown.length && !!companies.length && <p className="mds-empty">{m("empty")}</p>}
      <div className="mds-list">
        {shown.map((c) => (
          <section key={c.id} data-maestro-company={c.id}>
            <small><Building2 aria-hidden />{m("projects")} · {projects.filter((p) => p.companyId === c.id && !p.archived).length}</small>
            <button onClick={() => open(c)}><b dir="auto">{c.name}</b><ArrowRight aria-hidden /></button>
            <small>{policyLabel(c.policy)}</small>
            <div>
              {operate && <button className="mds-btn" onClick={() => operate("company/" + c.id)}><CirclePlay aria-hidden />{m("tryRules")}</button>}
              <button className="mds-btn" onClick={() => edit(c)}><Pencil aria-hidden />{m("editCompany")}</button>
              <button className="mds-btn" onClick={() => create(c)}><FolderPlus aria-hidden />{m("newProject")}</button>
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
