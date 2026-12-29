import { useEffect, useMemo, useState } from "react";
import { Loader2, ChevronDown, ChevronRight } from "lucide-react";
import { fetchObjectChange, type ReleaseObjectResult, type ReleaseResult } from "../../api/transportReleaseApi";
import type { ObjectChangeBaseline, ObjectChangeReview as Review, ObjectChangeVersion } from "../../../shared/objectChangeTypes";
import { transportObjectLabel } from "../../../shared/transportObjectLabels";

export function changeObjectKey(object: ReleaseObjectResult) {
  return JSON.stringify([object.trkorr, object.pgmid, object.objectType, object.objectName]);
}

type ReviewState = Record<string, Review | undefined>;

export function useObjectChangeReview(result: ReleaseResult, enabled: boolean) {
  const [reviews, setReviews] = useState<ReviewState>({});
  const [selectedKey, setSelectedKey] = useState("");
  const [baseline, setBaseline] = useState<ObjectChangeBaseline>("sap");
  const [alternative, setAlternative] = useState<Review>();
  const [retry, setRetry] = useState(0);
  const objects = result.tasks.flatMap(task => task.objects || []);
  const selected = objects.find(object => changeObjectKey(object) === selectedKey);

  function requestObject(object: ReleaseObjectResult, comparisonBaseline: ObjectChangeBaseline) {
    return fetchObjectChange({ trkorr: result.trkorr, targetSystem: result.targetSystem, task: object.trkorr, pgmid: object.pgmid, objectType: object.objectType, objectName: object.objectName, baseline: comparisonBaseline });
  }

  function failed(cause: unknown, comparisonBaseline: ObjectChangeBaseline): Review {
    return { status: "error", kind: "properties", baseline: comparisonBaseline, summary: "Comparison failed", message: cause instanceof Error ? cause.message : "Unable to read the SAP object comparison." };
  }

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setReviews({});
    setBaseline("sap");
    setAlternative(undefined);
    const queue = result.tasks.flatMap(task => task.objects || []);
    setSelectedKey(current => queue.some(object => changeObjectKey(object) === current) ? current : queue[0] ? changeObjectKey(queue[0]) : "");
    let next = 0;
    const worker = async () => {
      while (!cancelled && next < queue.length) {
        const object = queue[next++];
        const key = changeObjectKey(object);
        let review: Review;
        try { review = await requestObject(object, "sap"); }
        catch (cause) { review = failed(cause, "sap"); }
        if (!cancelled) setReviews(current => ({ ...current, [key]: review }));
      }
    };
    void Promise.all([worker(), worker(), worker()]);
    return () => { cancelled = true; };
  }, [enabled, result, retry]);

  useEffect(() => {
    if (!enabled || !selected || baseline === "sap") return;
    let cancelled = false;
    setAlternative(undefined);
    void requestObject(selected, baseline).then(review => {
      if (!cancelled) setAlternative(review);
    }, cause => { if (!cancelled) setAlternative(failed(cause, baseline)); });
    return () => { cancelled = true; };
  }, [enabled, result, selectedKey, baseline, retry]);

  function select(object: ReleaseObjectResult) {
    setSelectedKey(changeObjectKey(object));
    setBaseline("sap");
    setAlternative(undefined);
  }

  return { reviews, selected, selectedKey, baseline, setBaseline: (value: ObjectChangeBaseline) => { setAlternative(undefined); setBaseline(value); }, select, review: baseline === "sap" ? reviews[selectedKey] : alternative, close: () => setSelectedKey(""), retry: () => setRetry(value => value + 1) };
}

export function ObjectChangeButton({ object, review, selected, onClick }: { object: ReleaseObjectResult; review?: Review; selected: boolean; onClick: () => void }) {
  return <button type="button" className={`cr-object-change-button ${review?.status === "baseline_unavailable" || review?.status === "error" ? "cr-object-change-warning" : ""}`} aria-pressed={selected} onClick={onClick} aria-label={`Review changes for ${object.objectName}`}>
    {!review ? <><Loader2 size={13} className="spin" /> Loading changes</> : review.status === "changed" && (review.added || review.removed)
      ? <><span className="cr-object-change-add">+{review.added || 0}</span><span className="cr-object-change-remove">−{review.removed || 0}</span> lines <ChevronRight size={13} /></>
      : <>{review.summary}<ChevronRight size={13} /></>}
  </button>;
}

function VersionCard({ title, version, emptyLabel = "Unavailable" }: { title: string; version?: ObjectChangeVersion; emptyLabel?: string }) {
  return <div className="cr-object-change-version"><small>{title}{version ? ` · ${version.label}` : ""}</small><strong>{version?.version ? `Version ${version.version}` : version ? version.system : emptyLabel}</strong>{version && <small>{[version.system, version.transport, version.date].filter(Boolean).join(" · ")}</small>}</div>;
}

type FormTreeNode = { name: string; path: string; children: Map<string, FormTreeNode>; caption?: string; nodeType?: string; changes: number };

function FormTreeRow({ node, selected, onSelect, root = false }: { node: FormTreeNode; selected: string; onSelect: (path: string) => void; root?: boolean }) {
  const [open, setOpen] = useState(root);
  return <li>
    <div className={`cr-object-form-tree-row${selected === node.path ? " selected" : ""}`}>
      {node.children.size ? <button type="button" className="cr-object-form-expand" aria-label={`${open ? "Collapse" : "Expand"} ${node.name}`} aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button> : <span className="cr-object-form-leaf" />}
      <button type="button" className="cr-object-form-select" aria-pressed={selected === node.path} title={[node.path, node.nodeType, node.caption].filter(Boolean).join(" · ")} onClick={() => onSelect(node.path)}><span>{node.name}</span>{node.caption && node.caption !== node.name && <small>{node.caption}</small>}{node.changes > 0 && <small className="cr-object-form-change-count">{node.changes}</small>}</button>
    </div>
    {open && node.children.size > 0 && <ul>{[...node.children.values()].map(child => <FormTreeRow key={child.path} node={child} selected={selected} onSelect={onSelect} />)}</ul>}
  </li>;
}

function FormChangeTree({ review }: { review: Review }) {
  const properties = review.properties || [];
  const roots = useMemo(() => {
    const result = new Map<string, FormTreeNode>();
    for (const property of properties) {
      let children = result;
      const parts = property.section.split(" / ");
      for (let i = 0; i < parts.length; i++) {
        const name = parts[i];
        let node = children.get(name);
        if (!node) { node = { name, path: parts.slice(0, i + 1).join(" / "), children: new Map(), changes: 0 }; children.set(name, node); }
        if (review.status === "changed" || review.status === "new") node.changes++;
        if (i === parts.length - 1) { node.caption = property.nodeCaption; node.nodeType = property.nodeType; }
        children = node.children;
      }
    }
    return result;
  }, [properties, review.status]);
  const [selected, setSelected] = useState("");
  const [limit, setLimit] = useState(50);
  const selectedPath = selected || roots.values().next().value?.path || "";
  const visible = properties.filter(property => property.section === selectedPath || property.section.startsWith(`${selectedPath} / `));
  return <div className="cr-object-form-layout">
    <div className="cr-object-form-tree"><strong>Form structure</strong><ul>{[...roots.values()].map(node => <FormTreeRow key={node.path} node={node} root selected={selectedPath} onSelect={path => { setSelected(path); setLimit(50); }} />)}</ul></div>
    <div className="cr-object-form-detail"><strong>{selectedPath || "Select a form node"}</strong><table className="cr-release-table"><thead><tr><th>Property</th><th>Before</th><th>After</th></tr></thead><tbody>{visible.slice(0, limit).map((property, index) => <tr key={`${property.section}-${property.property}-${index}`}><td><small>{property.section === selectedPath ? "" : property.section.slice(selectedPath.length + 3)}</small>{property.property}</td><td className={review.status === "changed" ? "cr-object-property-before" : ""}>{property.before ?? "—"}</td><td className={review.status === "changed" || review.status === "new" ? "cr-object-property-after" : ""}>{property.after ?? "—"}</td></tr>)}</tbody></table>{visible.length > limit && <button type="button" className="secondary" onClick={() => setLimit(value => value + 50)}>Show more ({visible.length - limit} remaining)</button>}</div>
  </div>;
}

export function ObjectChangeReview({ object, review, baseline, onBaselineChange, onClose, onRetry }: { object: ReleaseObjectResult; review?: Review; baseline: ObjectChangeBaseline; onBaselineChange: (baseline: ObjectChangeBaseline) => void; onClose: () => void; onRetry: () => void }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  useEffect(() => { setExpanded(null); }, [object, review]);
  const sections = new Map<string, NonNullable<Review["properties"]>>();
  for (const property of review?.properties || []) {
    const section = sections.get(property.section) || [];
    section.push(property);
    sections.set(property.section, section);
  }
  return <section className="cr-object-change-review" aria-label="Object Change Review" aria-live="polite">
    <header className="cr-object-change-header"><div><strong>Object Change Review</strong><small>{object.objectName} · {transportObjectLabel(object.pgmid, object.objectType)}</small></div><button type="button" className="secondary" onClick={onClose}>Close</button></header>
    <div className="cr-object-change-body">
      <div className="cr-object-change-toolbar"><strong>{review?.kind === "source" ? "Source code comparison" : review?.kind === "form" ? "Form structure comparison" : review?.kind === "customizing" ? "Customizing comparison" : "Object properties"}</strong><label>Comparison baseline <select value={baseline} onChange={event => onBaselineChange(event.target.value as ObjectChangeBaseline)}><option value="sap">SAP Version Management</option><option value="snapshot">Previous release snapshot</option><option value="QA">Target system (QA)</option><option value="PRD">Target system (PRD)</option></select></label></div>
      {!review ? <div className="cr-object-change-loading"><Loader2 size={16} className="spin" /> Reading SAP object versions…</div> : <>
        <div className="cr-object-change-versions"><VersionCard title="Before" version={review.before} emptyLabel={review.status === "new" ? "Object did not have a previous version" : undefined} /><VersionCard title="After" version={review.after} /></div>
        <div className={`cr-object-change-summary ${review.status === "baseline_unavailable" || review.status === "error" ? "cr-object-change-warning" : ""}`}><strong>{review.summary}</strong>{review.message && <p>{review.message}</p>}{review.status === "error" && <button type="button" className="secondary" onClick={onRetry}>Retry Comparison</button>}</div>
        {Boolean(review.lines?.length) && <div className="cr-object-diff" role="table" aria-label="Source code differences"><div className="cr-object-diff-line cr-object-diff-head" role="row"><span>Old</span><span>New</span><span></span><span>Source code</span></div>{review.lines!.map((line, index) => <div className={`cr-object-diff-line cr-object-diff-${line.kind}`} role="row" key={`${line.before}-${line.after}-${index}`}><span>{line.before ?? ""}</span><span>{line.after ?? ""}</span><span>{line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}</span><code>{line.text}</code></div>)}</div>}
        {review.kind === "form" && Boolean(review.properties?.length) ? <FormChangeTree key={`${changeObjectKey(object)}-${JSON.stringify(review.before)}`} review={review} /> : sections.size > 0 && <div className="cr-object-change-properties">{[...sections].map(([section, properties]) => <section className="cr-object-change-property-section" key={section}><button type="button" className="cr-object-property-heading" onClick={() => setExpanded(expanded === section ? null : section)} aria-expanded={sections.size === 1 || expanded === section}>{section}<span>{properties.length} {review.status === "baseline_unavailable" ? "properties" : "changes"}<ChevronRight size={13} /></span></button>{(sections.size === 1 || expanded === section) && <table className="cr-release-table"><thead><tr><th>Property</th><th>Before</th><th>After</th></tr></thead><tbody>{properties.map((property, index) => <tr key={`${property.property}-${index}`}><td>{property.property}</td><td className={review.status === "changed" ? "cr-object-property-before" : ""}>{property.before ?? "—"}</td><td className={review.status === "changed" || review.status === "new" ? "cr-object-property-after" : ""}>{property.after ?? "—"}</td></tr>)}</tbody></table>}</section>)}</div>}
      </>}
    </div>
  </section>;
}
