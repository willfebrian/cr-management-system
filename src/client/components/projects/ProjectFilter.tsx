import React, { useEffect, useState } from "react";
import { ChevronDown, FolderKanban } from "lucide-react";
import type { ProjectRow } from "../../../shared/projectTypes.js";
import { fetchProjects } from "../../api/projectApi.js";

/** value: Project id, "none" for Issues outside a Project, or undefined for all. */
export function ProjectFilter({ value, onChange }: { value?: string; onChange: (value?: string) => void }) {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  useEffect(() => {
    let active = true;
    fetchProjects({ pageSize: 100 }).then(({ rows }) => { if (active) setProjects(rows); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  return <label className={`project-filter${value ? " is-active" : ""}`}>
    <FolderKanban size={15} aria-hidden="true" />
    <select aria-label="Filter Issues by Project" value={value || ""} onChange={event => onChange(event.target.value || undefined)}>
      <option value="">All Projects</option>
      <option value="none">No Project</option>
      {projects.filter(project => project.projectStatus !== "cancelled").map(project =>
        <option key={project.id} value={String(project.id)}>{project.projectKey} · {project.projectName}</option>)}
    </select>
    <ChevronDown size={14} aria-hidden="true" />
  </label>;
}
