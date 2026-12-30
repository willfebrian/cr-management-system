import React, { useEffect, useState } from "react";
import { FolderKanban, Search } from "lucide-react";
import type { ProjectReference } from "../../../shared/crDocuments.js";
import type { IssueProjectAssignment, ProjectRow } from "../../../shared/projectTypes.js";
import { assignIssueProject, fetchProjects } from "../../api/projectApi.js";
import { UIModal } from "../common/UIModal.js";

export type AssignableIssue = { id: number; key: string; name: string; project?: ProjectReference | null };

type AssignProjectDialogProps = {
  issue: AssignableIssue;
  onClose: () => void;
  onAssigned: (result: IssueProjectAssignment) => void;
};

export function AssignProjectDialog({ issue, onClose, onAssigned }: AssignProjectDialogProps) {
  const current = issue.project || null;
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<ProjectRow[] | null>(null);
  const [choice, setChoice] = useState<number | null>(current?.id ?? null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      fetchProjects({ q: query.trim(), pageSize: 100 })
        .then(({ rows }) => { if (active) { setProjects(rows.filter(project => project.projectStatus !== "cancelled")); setError(""); } })
        .catch(reason => { if (active) { setProjects([]); setError(reason instanceof Error ? reason.message : String(reason)); } });
    }, query ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query]);

  async function save() {
    setSaving(true);
    setError("");
    try {
      onAssigned(await assignIssueProject(issue.id, choice));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setSaving(false);
    }
  }

  const removing = Boolean(current) && choice === null;
  return <UIModal
    isOpen
    onClose={() => { if (!saving) onClose(); }}
    title={current ? "Change Project" : "Assign to Project"}
    subtitle={`${issue.key} · ${issue.name}`}
    icon={<FolderKanban size={20} />}
    confirmText={removing ? "Remove from Project" : current ? "Move Issue" : "Assign"}
    confirmDisabled={choice === (current?.id ?? null)}
    confirmLoading={saving}
    onConfirm={save}
  >
    <div className="assign-project">
      <label className="assign-project-search">
        <Search size={15} aria-hidden="true" />
        <input type="search" autoFocus value={query} aria-label="Search Projects" placeholder="Search Project number or name" onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="assign-project-options" role="radiogroup" aria-label="Project">
        {current && <Option checked={choice === null} onSelect={() => setChoice(null)} title="No Project" detail={`Take this Issue out of ${current.key}`} />}
        {(projects || []).map(project => <Option
          key={project.id}
          checked={choice === project.id}
          onSelect={() => setChoice(project.id)}
          title={`${project.projectKey} · ${project.projectName}`}
          detail={`${project.projectStatus.replace(/_/g, " ")} · ${project.issueCount} ${project.issueCount === 1 ? "Issue" : "Issues"} · ${project.ownerName}`}
          current={project.id === current?.id}
        />)}
        {projects === null && <p>Loading Projects…</p>}
        {projects?.length === 0 && !error && <p>{query ? "No matching Projects." : "No Projects yet. Create one from the Project menu."}</p>}
      </div>
      <p className="assign-project-note">{removing
        ? "Documents shared by the whole Project will no longer appear on this Issue. Its own documents stay."
        : "Documents shared by the whole Project will also appear on this Issue."}</p>
      {error && <p className="assign-project-error" role="alert">{error}</p>}
    </div>
  </UIModal>;
}

function Option({ checked, onSelect, title, detail, current }: { checked: boolean; onSelect: () => void; title: string; detail: string; current?: boolean }) {
  return <label className={checked ? "is-selected" : undefined}>
    <input type="radio" name="assign-project" checked={checked} onChange={onSelect} />
    <span><strong>{title}</strong><small>{detail}</small></span>
    {current && <em>Current</em>}
  </label>;
}
