/** The projects a bot watches besides its own (its roster and status snapshots): the Add and Reset bot dialogs' and the
 * Settings tab's checklist, searched by name and host, those linked as it opens first. Its repository's other checkouts are ticked for good ("same repo"). */
import { useMemo, useState } from "react";
import { Laptop, Search, Server } from "lucide-react";
import { monitoredProjects } from "./hqConfig";
import { hostText, placeText } from "./names";
import type { Host, Project, Workspace } from "./types";
import { projectKey } from "./workspaces";

export function LinkedProjects({
  project,
  allProjects,
  workspaces,
  hosts,
  linked,
  disabled,
  className,
  onChange,
}: {
  project: Project;
  allProjects: Project[];
  workspaces: Workspace[];
  hosts: Host[];
  /** The linked projects' keys (`projectKey`). */
  linked: string[];
  disabled?: boolean;
  className?: string;
  onChange: (linked: string[]) => void;
}) {
  const pKey = projectKey(project);
  const auto = useMemo(
    () => monitoredProjects(project, allProjects, workspaces, linked).autoKeys,
    [project, allProjects, workspaces, linked],
  );
  const [first] = useState(linked);
  const [query, setQuery] = useState("");
  const others = useMemo(() => {
    const top = (p: Project) => (first.includes(projectKey(p)) || auto.has(projectKey(p)) ? 0 : 1);
    return allProjects
      .filter((p) => !p.stale && projectKey(p) !== pKey)
      .sort((a, b) => top(a) - top(b) || a.name.localeCompare(b.name) || (a.host ?? "").localeCompare(b.host ?? ""));
  }, [allProjects, pKey, first, auto]);
  const hostLabelOf = (p: Project) => {
    if (!p.host) return "local";
    const found = hosts.find((h) => h.serverId === p.host);
    return found ? hostText(found) : hostText(p);
  };
  if (!others.length) return null;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = others.filter((p) => {
    const text = `${p.name} ${hostLabelOf(p)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const count = others.filter((p) => auto.has(projectKey(p)) || linked.includes(projectKey(p))).length;
  return (
    <fieldset className={`hq-link-fieldset${className ? ` ${className}` : ""}`}>
      <legend>Linked projects (monitored across hosts)</legend>
      <p className="hq-field-note">Sessions in linked projects appear in this bot’s roster and status snapshots.</p>
      <div className="hq-link-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search projects to link"
          placeholder="Search projects or hosts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Esc clears the search first; empty, it's the dialog's.
            if (e.key !== "Escape" || !query) return;
            e.preventDefault();
            e.stopPropagation();
            setQuery("");
          }}
        />
        <span aria-live="polite">{count} linked</span>
      </div>
      <div className="hq-link-list">
        {!found.length && <p className="hq-field-note hq-link-none">No projects match “{query.trim()}”.</p>}
        {found.map((p) => {
          const pk = projectKey(p);
          const isAuto = auto.has(pk);
          return (
            <label key={pk} className={`hq-link-row${isAuto ? " auto" : ""}`}>
              <input
                type="checkbox"
                disabled={disabled || isAuto}
                checked={isAuto || linked.includes(pk)}
                onChange={() => onChange(linked.includes(pk) ? linked.filter((k) => k !== pk) : [...linked, pk])}
              />
              <span className="hq-link-name">{placeText(p.name, "Project")}</span>
              <span className="hq-link-host">
                {p.host ? <Server size={10} aria-hidden="true" /> : <Laptop size={10} aria-hidden="true" />}
                {hostLabelOf(p)}
              </span>
              {isAuto && <span className="hq-link-tag">same repo</span>}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
