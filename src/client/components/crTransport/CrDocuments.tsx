import React, { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, CloudUpload, Download, Eye, FileImage, FileText, Loader2, Upload, X } from "lucide-react";
import { CR_DOCUMENT_KINDS, CR_DOCUMENT_MAX_BYTES, CR_DOCUMENT_UPLOAD_MEDIA_TYPE, groupCrDocuments, type CrDocument, type CrDocumentKind } from "../../../shared/crDocuments";
import { fetchCrDocumentPreview, fetchCrDocuments, uploadCrDocument } from "../../api";

type Transport = { sap_system_code?: string; trkorr: string };
const CrPdfPreview = lazy(() => import("./CrPdfPreview"));
const documentDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;
}

export function CrDocuments({ transports, issueId, canUpload }: {
  transports: Transport[];
  issueId?: number;
  canUpload: boolean;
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
      ? <CrDocumentList key={selected.url} url={selected.url} canUpload={canUpload} />
      : <p>Link and save a CR transport to access its documents here.</p>}
  </section>;
}

function CrDocumentList({ url, canUpload }: { url: string; canUpload: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const kindId = useId();
  const [documents, setDocuments] = useState<CrDocument[]>([]);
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
      .then(({ rows }) => { if (!controller.signal.aborted) setDocuments(rows); })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, reload]);

  const groups = groupCrDocuments(documents);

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
      const { document } = await uploadCrDocument(url, draft, kind);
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
          <select id={kindId} value={kind} disabled={uploading} onChange={event => setKind(event.target.value as CrDocumentKind)}>
            {Object.entries(CR_DOCUMENT_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" />
        </div>
      </div>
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
            <button type="button" className="cr-document-button cr-document-primary" disabled={loading || uploading || Boolean(loadError)} onClick={() => void upload()}>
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
        </h4>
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
                </div>
                <div className="cr-document-actions">
                  <button type="button" className="cr-document-button" aria-haspopup="dialog" onClick={() => setPreviewDocument(document)}>
                    <Eye size={15} aria-hidden="true" /> View
                  </button>
                  <a className="cr-document-button" href={`${fileUrl}?download=1`} aria-label={`Download ${document.filename}`}>
                    <Download size={15} aria-hidden="true" /> Download
                  </a>
                </div>
              </div>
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
