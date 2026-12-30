import React from "react";
import { Check, FolderKanban } from "lucide-react";
import { CR_DOCUMENT_KINDS, type CrDocumentKind, type DocumentCoverage, type ProjectReference } from "../../../shared/crDocuments.js";

export function ProjectBadge({ project, onOpen }: { project: ProjectReference; onOpen?: (project: ProjectReference) => void }) {
  const content = <><FolderKanban size={13} aria-hidden="true" /><strong>{project.key}</strong><span>{project.name}</span></>;
  const title = `${project.key} · ${project.name}`;
  return onOpen
    ? <button type="button" className="project-badge" title={`Open Project ${title}`} onClick={event => { event.stopPropagation(); onOpen(project); }}>{content}</button>
    : <span className="project-badge" title={title}>{content}</span>;
}

const shortLabel: Record<CrDocumentKind, string> = { cr_user: "User", cr_transport: "Trans.", uat: "UAT" };

/** Which document types are archived; partial counts appear when an Issue has several CRs. */
export function DocumentCoverageBadges({ coverage }: { coverage?: DocumentCoverage | null }) {
  if (!coverage?.total) return <>-</>;
  return <span className="document-coverage">
    {(Object.keys(CR_DOCUMENT_KINDS) as CrDocumentKind[]).map(kind => {
      const count = coverage[kind];
      const state = count === 0 ? "missing" : count < coverage.total ? "partial" : "complete";
      const description = `${CR_DOCUMENT_KINDS[kind]}: ${state === "missing" ? "no document yet" : state === "partial" ? `${count} of ${coverage.total} CRs` : "archived"}`;
      return <span key={kind} className={`is-${state}`} title={description} aria-label={description}>
        {state === "complete" && <Check size={11} aria-hidden="true" />}{shortLabel[kind]}{state === "partial" && ` ${count}/${coverage.total}`}
      </span>;
    })}
  </span>;
}
