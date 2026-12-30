import React, { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CloudUpload, Download, Eye, FileImage, FileText, Loader2, SlidersHorizontal, Upload, X } from "lucide-react";
import { CR_DOCUMENT_KINDS, CR_DOCUMENT_MAX_BYTES, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, groupCrDocuments, projectDocumentCoverage, type CrDocument, type CrDocumentKind, type ProjectDocument, type ProjectDocumentCr, type ProjectDocumentScope, type ProjectReference } from "../../../shared/crDocuments";
import { changeProjectDocumentScope, fetchCrDocumentPreview, fetchCrDocuments, uploadCrDocument } from "../../api";

type ListedDocument = CrDocument & Partial<ProjectDocument>;
type Transport = { sap_system_code?: string; trkorr: string };
const CrPdfPreview = lazy(() => import("./CrPdfPreview"));
const documentDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

/** Documents of a whole Project: one stored file can cover every CR or a selection of them. */
export function ProjectDocuments({ projectId, canUpload }: { projectId: number; canUpload: boolean }) {
  return <section className="cr-documents">
    <header className="cr-document-header">
      <h3><span className="cr-document-icon"><FileText size={18} aria-hidden="true" /></span>Project Documents</h3>
      <small>Upload once. The document appears on every CR and Issue it applies to.</small>
    </header>
    <CrDocumentList url={`/api/projects/${projectId}/documents`} canUpload={canUpload} />
  </section>;
}

export function CrDocuments({ transports, issueId, canUpload, onOpenProject }: {
  transports: Transport[];
  issueId?: number;
  canUpload: boolean;
  onOpenProject?: (project: ProjectReference) => void;
}) {
  const selectId = useId();
  const [selection, setSelection] = useState("");
  const options = transports.map(({ sap_system_code = "DEV", trkorr }) => ({
    label: `${trkorr} · ${sap_system_code}`,
    url: `${issueId === undefined ? "/api" : `/api/issues/${issueId}`}/cr/${encodeURIComponent(sap_system_code)}/${encodeURIComponent(trkorr)}/documents`
  }));
  const selected = options.find(option => option.url === selection) ?? options[0];

  return <section className="cr-documents">
    <header className="cr-document-header">
      <h3><span className="cr-document-icon"><FileText size={18} aria-hidden="true" /></span>CR Documents</h3>
      {options.length > 1 && <div className="cr-document-selector">
        <label htmlFor={selectId}>CR Transport</label>
        <select id={selectId} value={selected.url} onChange={event => setSelection(event.target.value)}>
          {options.map(({ url, label }) => <option key={url} value={url}>{label}</option>)}
        </select>
      </div>}
    </header>
    {selected
      ? <CrDocumentList key={selected.url} url={selected.url} canUpload={canUpload} onOpenProject={onOpenProject} />
      : <p>Link and save a CR transport to access its documents here.</p>}
  </section>;
}

/** The default follows how the forms are signed: CR User and UAT per Project, CR Transport per listed CR. */
const defaultScope = (kind: CrDocumentKind): ProjectDocumentScope => kind === "cr_transport" ? [] : "project";

function DocumentScopePicker({ crs, value, disabled, onChange }: {
  crs: ProjectDocumentCr[];
  value: ProjectDocumentScope;
  disabled?: boolean;
  onChange: (scope: ProjectDocumentScope) => void;
}) {
  const name = useId();
  const selected = value === "project" ? [] : value;
  return <fieldset className="document-scope" disabled={disabled}>
    <legend>Applies to</legend>
    <div className="document-scope-options">
      <label><input type="radio" name={name} checked={value === "project"} onChange={() => onChange("project")} /> Whole project <small>{crs.length} CRs, including Issues added later</small></label>
      <label><input type="radio" name={name} checked={value !== "project"} onChange={() => onChange([])} /> Selected CRs <small>{value === "project" ? "Choose the CRs listed on the form" : `${selected.length} selected`}</small></label>
    </div>
    {value !== "project" && <div className="document-scope-crs">
      {crs.map(cr => <label key={cr.key}>
        <input type="checkbox" checked={selected.includes(cr.key)}
          onChange={event => onChange(event.target.checked ? [...selected, cr.key] : selected.filter(key => key !== cr.key))} />
        <strong>{cr.trkorr}</strong><span title={cr.issueName}>{cr.issueKey} · {cr.issueName}</span>
      </label>)}
    </div>}
  </fieldset>;
}

function CrDocumentList({ url, canUpload, onOpenProject }: {
  url: string;
  canUpload: boolean;
  onOpenProject?: (project: ProjectReference) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const kindId = useId();
  const [documents, setDocuments] = useState<ListedDocument[]>([]);
  /** Only a Project returns its CRs; undefined means this list belongs to one CR. */
  const [crs, setCrs] = useState<ProjectDocumentCr[]>();
  const [scope, setScope] = useState<ProjectDocumentScope>([]);
  const [editing, setEditing] = useState<{ id: string; scope: ProjectDocumentScope; error?: string; saving?: boolean } | null>(null);
  const [draft, setDraft] = useState<File | null>(null);
  const [kind, setKind] = useState<CrDocumentKind>("cr_transport");
  const [dragging, setDragging] = useState(false);
  const [previewDocument, setPreviewDocument] = useState<CrDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [uploadedName, setUploadedName] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    fetchCrDocuments(url, controller.signal)
      .then(({ rows, crs }) => { if (!controller.signal.aborted) { setDocuments(rows); setCrs(crs); } })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, reload]);

  const groups = groupCrDocuments(documents);
  const coverage = crs && projectDocumentCoverage({ rows: documents as ProjectDocument[], crs });
  const uncovered = (kind: CrDocumentKind) => (crs || []).filter(cr => !documents.some(document => document.kind === kind && document.crKeys?.includes(cr.key)));
  const scopeMissing = Boolean(crs) && scope !== "project" && scope.length === 0;

  async function saveScope() {
    if (!editing || editing.saving) return;
    setEditing({ ...editing, saving: true, error: undefined });
    try {
      const { document } = await changeProjectDocumentScope(`${url}/${editing.id}`, editing.scope);
      setDocuments(current => current.map(item => item.id === document.id ? document : item));
      setEditing(null);
    } catch (error) {
      setEditing({ ...editing, saving: false, error: error instanceof Error ? error.message : "Could not save the change." });
    }
  }

  function chooseFile(file: File) {
    setUploadedName("");
    setUploadError("");
    setDraft(null);
    if (file.size > CR_DOCUMENT_MAX_BYTES) {
      setUploadError("File exceeds the 10 MB limit.");
      return;
    }
    if (!/\.pdf$/i.test(file.name) || !file.size
        || (file.type && file.type !== CR_DOCUMENT_UPLOAD_MEDIA_TYPE && file.type !== "application/octet-stream")) {
      setUploadError("Choose a PDF file.");
      return;
    }
    setDraft(file);
  }

  async function upload() {
    if (!draft || uploading) return;
    setUploadError("");
    setUploading(true);
    try {
      const { document } = await uploadCrDocument(url, draft, kind, crs && scope);
      setDocuments(current => [document, ...current]);
      setDraft(null);
      setUploadedName(document.filename);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  return <div className="cr-document-body">
    {canUpload && <>
      <div className="cr-document-selector cr-document-upload-kind">
        <label htmlFor={kindId}>Upload as</label>
        <div className="cr-document-select-control">
          <FileText size={16} aria-hidden="true" />
          <select id={kindId} value={kind} disabled={uploading} onChange={event => { const next = event.target.value as CrDocumentKind; setKind(next); setScope(defaultScope(next)); }}>
            {Object.entries(CR_DOCUMENT_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </div>
      </div>
      {crs && <DocumentScopePicker crs={crs} value={scope} disabled={uploading} onChange={setScope} />}
      <input id={inputId} aria-label="Choose CR document" ref={input} type="file" hidden
        accept={`${CR_DOCUMENT_UPLOAD_MEDIA_TYPE},.pdf`} disabled={uploading} onChange={event => {
          const file = event.currentTarget.files?.[0];
          if (file) chooseFile(file);
          event.currentTarget.value = "";
        }} />
      <div className={`cr-document-dropzone${dragging ? " is-dragging" : ""}${draft ? " has-file" : ""}`}
        onDragOver={event => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = uploading ? "none" : "copy";
          if (!uploading) setDragging(true);
        }}
        onDragLeave={event => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
        }}
        onDrop={event => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          setDragging(false);
          if (uploading) return;
          if (event.dataTransfer.files.length !== 1) {
            setUploadError("Choose one file at a time.");
            return;
          }
          chooseFile(event.dataTransfer.files[0]);
        }}>
        <span className="cr-document-icon cr-document-upload-icon" aria-hidden="true">
          {draft ? <FileText size={21} /> : <CloudUpload size={23} />}
        </span>
        <div className="cr-document-file-copy">
          <strong>{draft ? draft.name : "Drop a PDF here"}</strong>
          <small>{draft ? formatSize(draft.size) : "PDF only · up to 10 MB"}</small>
        </div>
        <div className="cr-document-actions">
          {draft ? <>
            <button type="button" className="cr-document-button" disabled={uploading} onClick={() => { setDraft(null); setUploadError(""); }}>
              <X size={15} aria-hidden="true" /> Remove
            </button>
            <button type="button" className="cr-document-button cr-document-primary" disabled={loading || uploading || Boolean(loadError) || scopeMissing} title={scopeMissing ? "Select at least one CR first." : undefined} onClick={() => void upload()}>
              {uploading ? <Loader2 className="cr-document-spinner" size={15} aria-hidden="true" /> : <Upload size={15} aria-hidden="true" />}
              {uploading ? "Uploading…" : "Upload"}
            </button>
          </> : (
            <button type="button" className="cr-document-button cr-document-primary" onClick={() => input.current?.click()}>Choose file</button>
          )}
        </div>
      </div>
      {uploadError && <p className="cr-document-feedback is-error" role="alert">{uploadError}</p>}
      {uploadedName && <p className="cr-document-feedback is-success" role="status"><CheckCircle2 size={15} aria-hidden="true" />{uploadedName} uploaded.</p>}
    </>}
    {loading ? <p className="cr-document-feedback" role="status">Loading documents…</p> : loadError ? (
      <div className="cr-document-empty">
        <p role="alert">{loadError}</p>
        <button type="button" className="cr-document-button" onClick={() => setReload(current => current + 1)}>Retry</button>
      </div>
    ) : groups.map(group => (
      <section key={group.label} className="cr-document-group" aria-label={`${group.label} documents`}>
        <h4>
          {group.label}
          <span className="cr-document-count">{group.documents.length}</span>
          {coverage && group.kind && <span className={`document-group-coverage${coverage[group.kind] === coverage.total ? " is-complete" : ""}`}>{coverage[group.kind]} of {coverage.total} CRs covered</span>}
        </h4>
        {coverage && group.kind && coverage[group.kind] > 0 && coverage[group.kind] < coverage.total &&
          <p className="document-uncovered">Missing for {uncovered(group.kind).map(cr => cr.trkorr).join(", ")}</p>}
        {group.documents.length === 0 ? <p className="cr-document-missing">No document yet</p> : <ul className="cr-document-list">
          {group.documents.map(document => {
            const fileUrl = `${url}/${document.id}`;
            const isPdf = document.mediaType === "application/pdf";
            return <li key={document.id}>
              <div className="cr-document-row">
                <span className="cr-document-icon" aria-hidden="true">{isPdf ? <FileText size={19} /> : <FileImage size={19} />}</span>
                <div className="cr-document-file-copy">
                  <button type="button" className="cr-document-filename" aria-haspopup="dialog" onClick={() => setPreviewDocument(document)}>
                    {document.filename}
                  </button>
                  <div className="cr-document-metadata">
                    <span>{formatSize(document.sizeBytes)}</span>
                    <time dateTime={document.createdAt}>{documentDate.format(new Date(document.createdAt))}</time>
                    <span>By {document.uploadedBy}</span>
                  </div>
                  {crs ? <span className="document-origin">{document.projectWide ? "Whole project" : document.crKeys?.map(key => key.split("/")[1]).join(", ")}</span>
                    : document.project ? <span className="document-origin">From {onOpenProject
                      ? <button type="button" onClick={() => onOpenProject(document.project!)}>{document.project.key}</button> : document.project.key} · {document.project.name} · applies to {document.crCount} CRs</span>
                    : document.crCount > 1 && <span className="document-origin">Shared with {document.crCount - 1} other {document.crCount === 2 ? "CR" : "CRs"}</span>}
                </div>
                <div className="cr-document-actions">
                  {crs && canUpload && <button type="button" className="cr-document-button" aria-expanded={editing?.id === document.id}
                    onClick={() => setEditing(editing?.id === document.id ? null : { id: document.id, scope: document.projectWide ? "project" : document.crKeys || [] })}>
                    <SlidersHorizontal size={15} aria-hidden="true" /> Applies to
                  </button>}
                  <button type="button" className="cr-document-button" aria-haspopup="dialog" onClick={() => setPreviewDocument(document)}>
                    <Eye size={15} aria-hidden="true" /> View
                  </button>
                  <a className="cr-document-button" href={`${fileUrl}?download=1`} aria-label={`Download ${document.filename}`}>
                    <Download size={15} aria-hidden="true" /> Download
                  </a>
                </div>
              </div>
              {crs && editing?.id === document.id && <div className="document-scope-editor">
                <DocumentScopePicker crs={crs} value={editing.scope} disabled={editing.saving} onChange={next => setEditing({ ...editing, scope: next })} />
                {editing.error && <p className="cr-document-feedback is-error" role="alert">{editing.error}</p>}
                <div className="cr-document-actions">
                  <button type="button" className="cr-document-button" disabled={editing.saving} onClick={() => setEditing(null)}>Cancel</button>
                  <button type="button" className="cr-document-button cr-document-primary" disabled={editing.saving || (editing.scope !== "project" && !editing.scope.length)} onClick={() => void saveScope()}>{editing.saving ? "Saving…" : "Save"}</button>
                </div>
              </div>}
            </li>;
          })}
        </ul>}
      </section>
    ))}
    {previewDocument && <CrDocumentPreviewDialog
      document={previewDocument} documents={groups.flatMap(group => group.documents)} url={url}
      onSelect={setPreviewDocument} onClose={() => setPreviewDocument(null)}
    />}
  </div>;
}

function CrDocumentPreviewDialog({ document, documents, url, onSelect, onClose }: {
  document: CrDocument;
  documents: CrDocument[];
  url: string;
  onSelect: (file: CrDocument) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const index = documents.findIndex(file => file.id === document.id);
  const fileUrl = `${url}/${document.id}`;
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} className="cr-document-dialog" aria-labelledby={titleId}
    onKeyDown={event => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="cr-document-dialog-header">
      <button type="button" className="cr-document-button" onClick={onClose}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to documents
      </button>
      <div className="cr-document-file-copy">
        <h4 id={titleId}>{document.filename}</h4>
        <small>{document.kind ? CR_DOCUMENT_KINDS[document.kind] : "Type not assigned"} · {formatSize(document.sizeBytes)}</small>
      </div>
      <a className="cr-document-button" href={`${fileUrl}?download=1`} aria-label={`Download ${document.filename}`}>
        <Download size={15} aria-hidden="true" /> Download
      </a>
    </header>
    <CrDocumentPreviewContent key={fileUrl} fileUrl={fileUrl} document={document} />
    {documents.length > 1 && <nav className="cr-document-dialog-footer" aria-label="Browse documents">
      <button type="button" className="cr-document-button" disabled={index <= 0} onClick={() => onSelect(documents[index - 1])}>
        <ChevronLeft size={16} aria-hidden="true" /> Previous document
      </button>
      <span aria-live="polite">{index + 1} of {documents.length}</span>
      <button type="button" className="cr-document-button" disabled={index >= documents.length - 1} onClick={() => onSelect(documents[index + 1])}>
        Next document <ChevronRight size={16} aria-hidden="true" />
      </button>
    </nav>}
  </dialog>;
}

function CrDocumentPreviewContent({ fileUrl, document }: { fileUrl: string; document: CrDocument }) {
  const [result, setResult] = useState<{ contentBase64: string } | { error: string } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchCrDocumentPreview(fileUrl, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ error: error.message });
    });
    return () => controller.abort();
  }, [fileUrl]);

  return <div className="cr-document-preview">
    {!result ? <p className="cr-document-preview-loading" role="status">Loading preview…</p>
      : "error" in result ? <p className="cr-document-preview-loading" role="alert">{result.error}</p>
      : document.mediaType === "application/pdf" ? (
        <Suspense fallback={<p className="cr-document-preview-loading" role="status">Loading PDF viewer…</p>}>
          <CrPdfPreview contentBase64={result.contentBase64} filename={document.filename} />
        </Suspense>
      ) : <img src={`data:${document.mediaType};base64,${result.contentBase64}`} alt={document.filename} />}
  </div>;
}
