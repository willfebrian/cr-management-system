import { useEffect, useRef, useState } from "react";
import { Download, Upload, FileCheck, History, Edit2 } from "lucide-react";
import { DOCX_TEMPLATE_KINDS, type DocxTemplateKind, type DocxTemplateVersion, type DocxTemplateUsage } from "../../../shared/docxTemplateTypes";
import { fetchDocxVersions, uploadDocxTemplate, changeDocxVersion, docxVersionDownloadUrl, fetchDocxVersionUsage } from "../../api";
import { DocxTemplateEditor, TEMPLATE_CONFIG } from "../DocxTemplateEditor";
import "../../styles/docx-versions.css";
import { DocxTemplateDialog as Modal } from "./DocxTemplateDialog";

const kinds = DOCX_TEMPLATE_KINDS;
const titles = {single:"Single Issue CR Transport Form",project:"Project Group CR Transport Form",user:"CR User Form (Business Request)",uat:"UAT Form (User Acceptance Test)"};
const name = (v: DocxTemplateVersion) => v.version === 0 ? "System Default" : `v${v.version}`;
const displayDate = (s: string | null) => s ? new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Jakarta",dateStyle:"medium",timeStyle:"short"}).format(new Date(s))+" WIB" : "—";
const wibInput = (s = new Date().toISOString()) => new Date(Date.parse(s)+7*3600000).toISOString().slice(0,16);
function iso(s:string) { if (!s || !Number.isFinite(Date.parse(s+":00+07:00"))) throw new Error("Choose a valid effective date."); return new Date(s+":00+07:00").toISOString(); }
export function DocxTemplateManagement() {
  const [data,setData]=useState<Partial<Record<DocxTemplateKind,DocxTemplateVersion[]>>>({});
  const [history,setHistory]=useState<DocxTemplateKind|null>(null);
  const [editor,setEditor]=useState<{kind:DocxTemplateKind;id:number;label:string}|null>(null);
  const [versionPicker,setVersionPicker]=useState<DocxTemplateKind|null>(null);
  const [selectedVersionId,setSelectedVersionId]=useState<number|null>(null);
  const [upload,setUpload]=useState<{kind:DocxTemplateKind;file?:File;fromEditor?:boolean}|null>(null);
  const [schedule,setSchedule]=useState<{kind:DocxTemplateKind;version:DocxTemplateVersion}|null>(null);
  const [confirm,setConfirm]=useState<{kind:DocxTemplateKind;version:DocxTemplateVersion;remove:boolean}|null>(null);
  const [usage,setUsage]=useState<{version:DocxTemplateVersion;rows:DocxTemplateUsage[]}|null>(null);
  const [showDeleted,setShowDeleted]=useState(false);
  const [date,setDate]=useState(wibInput());
  const [notes,setNotes]=useState("");
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const alive=useRef(true);
  const fileInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{alive.current=true;void loadAll();return()=>{alive.current=false;};},[]);
  async function loadAll(){setLoading(true);try{const rows=await Promise.all(kinds.map(async kind=>[kind,(await fetchDocxVersions(kind)).rows] as const));if(alive.current)setData(Object.fromEntries(rows));}catch(e){if(alive.current)setError(errorText(e));}finally{if(alive.current)setLoading(false);}}
  async function reload(kind:DocxTemplateKind){const result=await fetchDocxVersions(kind);if(alive.current)setData(previous=>({...previous,[kind]:result.rows}));}
  async function run(operation:()=>Promise<unknown>,kind:DocxTemplateKind,close:()=>void){setBusy(true);setError("");try{await operation();close();setMessage("Template versions updated. Saved document versions are unchanged.");await reload(kind);}catch(e){setError(errorText(e));await reload(kind).catch(()=>{});}finally{setBusy(false);}}
  function startUpload(kind:DocxTemplateKind,file?:File){setDate(wibInput());setNotes("");setError("");setUpload({kind,file,fromEditor:!!file});}
  function chooseEditVersion(kind:DocxTemplateKind) {
    const versions=(data[kind]||[]).filter(v=>!v.deletedAt);
    const initial=versions.find(v=>v.version>0&&v.enabled)||versions.find(v=>v.version===0);
    setSelectedVersionId(initial?.id??null);setError("");setVersionPicker(kind);
    void reload(kind).catch(e=>setError(errorText(e)));
  }
  function impact(kind:DocxTemplateKind){return `${(data[kind]||[]).reduce((n,v)=>n+v.savedCount,0)} saved document(s) retain their template versions. Only first-generation selection changes.`;}
  function duplicate(kind:DocxTemplateKind,at:string,id?:number){try{return(data[kind]||[]).some(v=>v.version>0&&!v.deletedAt&&v.id!==id&&v.effectiveFrom===iso(at));}catch{return false;}}
  const list=history?data[history]||[]:[];
  return <section className="docx-template-management">
    <h4><FileCheck size={18}/> Word Document Template Management (.docx)</h4>
    <p>Manage Word template versions, effective dates and saved document versions.</p>
    {error&&<div className="docx-version-error" role="alert">{error} <button type="button" onClick={()=>void loadAll()}>Reload versions</button></div>}
    {message&&<p className="docx-version-success" role="status">{message}</p>}
    <div className="docx-version-cards">{kinds.map(kind=>{const versions=data[kind]||[],custom=versions.filter(v=>v.version>0),enabled=custom.filter(v=>v.enabled&&!v.deletedAt),fallback=versions.find(v=>v.version===0);return <article key={kind}>
      <div className="docx-version-title"><strong>{titles[kind]}</strong><span className={`docx-version-badge ${enabled.length?"enabled":"default"}`}>{loading?"Loading…":enabled.length?`${enabled.length} Enabled`:"System Default"}</span></div>
      <p className="docx-version-summary">Selection: <strong>{kind==="project"?"Project":"Issue"} creation date</strong><br/>{custom.length} versions · {custom.filter(v=>!v.enabled&&!v.deletedAt).length} disabled · {custom.filter(v=>v.deletedAt).length} deleted</p>
      <div className="docx-version-buttons">{fallback&&<a className="docx-version-button" href={docxVersionDownloadUrl(kind,fallback.id)}><Download size={14}/> System Default (.docx)</a>}<button type="button" className="primary" disabled={busy||loading} onClick={()=>startUpload(kind)}><Upload size={14}/> Upload New (.docx)</button>{fallback&&<button type="button" className="outline" disabled={busy||loading} onClick={()=>chooseEditVersion(kind)}><Edit2 size={14}/> Edit Template</button>}</div>
      <p className="docx-version-info">First generation saves a version. Reprints retain that version after schedule changes, disabling or deletion.</p>
      <button type="button" className="outline" disabled={busy||loading} onClick={()=>{setHistory(kind);setShowDeleted(false);setError("");void reload(kind).catch(e=>setError(errorText(e)));}}><History size={15}/> Manage Versions ({custom.length})</button>
      <div className="docx-version-tags"><strong>Supported Tags:</strong><div>{TEMPLATE_CONFIG[kind].groups.flatMap(g=>g.tags).map(tag=><code key={tag}>{tag}</code>)}</div></div>
    </article>;})}</div>
    {history&&!editor&&!versionPicker&&<Modal title={`Template Versions — ${titles[history]}`} wide onClose={()=>setHistory(null)}>
      <div className="docx-version-info">First generation selects by {history==="project"?"Project":"Issue"} creation date and saves the version. Reprints use the saved version. Dates below use WIB; start is inclusive, end is exclusive.</div>
      {error&&<p className="docx-version-error" role="alert">{error}</p>}
      <div className="docx-version-toolbar"><label><input type="checkbox" checked={showDeleted} onChange={e=>setShowDeleted(e.target.checked)}/> Show deleted versions</label><button type="button" className="primary" disabled={busy} onClick={()=>startUpload(history)}>Upload New Version</button></div>
      <div className="docx-version-table"><table><thead><tr><th>Version / File</th><th>Status</th><th>Creation date coverage</th><th>Saved documents</th><th>Uploaded by</th><th>Actions</th></tr></thead><tbody>{list.filter(v=>showDeleted||!v.deletedAt).map(v=><tr key={v.id}>
        <td><strong>{name(v)}</strong><br/>{v.filename}<br/><small>{v.notes}</small></td>
        <td><span className={`docx-version-badge ${v.deletedAt?"deleted":!v.enabled?"disabled":"enabled"}`}>{v.deletedAt?"Deleted":!v.enabled?"Disabled":v.version===0?"Default":"Enabled"}</span></td>
        <td>{v.version===0?"Fallback when no enabled version matches":v.deletedAt||!v.enabled?"Excluded from new selection":<>From {displayDate(v.effectiveFrom)}<br/>{v.coverageUntil?`Until ${displayDate(v.coverageUntil)} (exclusive)`:"No upper limit"}</>}</td>
        <td><button type="button" disabled={busy} onClick={()=>{setBusy(true);void fetchDocxVersionUsage(history,v.id).then(result=>setUsage({version:v,rows:result.rows})).catch(e=>setError(errorText(e))).finally(()=>setBusy(false));}}>{v.savedCount} {history==="project"?"Project(s)":"Issue(s)"}</button></td>
        <td>{v.uploadedBy}<br/><small>{displayDate(v.uploadedAt)}</small></td>
        <td><div className="docx-version-buttons"><a className="docx-version-button" href={docxVersionDownloadUrl(history,v.id)}>Download</a>{!v.deletedAt&&<><button type="button" disabled={busy} onClick={()=>setEditor({kind:history,id:v.id,label:name(v)})}>Edit as New</button>{v.version>0&&<><button type="button" disabled={busy} onClick={()=>{setSchedule({kind:history,version:v});setDate(wibInput(v.effectiveFrom!));setError("");}}>Edit Schedule</button><button type="button" disabled={busy} onClick={()=>setConfirm({kind:history,version:v,remove:false})}>{v.enabled?"Disable":"Enable"}</button><button type="button" className="danger" disabled={busy} onClick={()=>setConfirm({kind:history,version:v,remove:true})}>Delete</button></>}</>}</div></td>
      </tr>)}</tbody></table></div>
    </Modal>}
    {versionPicker&&<Modal title="Choose Template Version to Edit" onClose={()=>setVersionPicker(null)}>
      <p>{titles[versionPicker]}</p>{error&&<p className="docx-version-error" role="alert">{error}</p>}
      <label>Source version<select value={selectedVersionId??""} onChange={e=>setSelectedVersionId(Number(e.target.value))}>
        <option value="" disabled>Select a version</option>{(data[versionPicker]||[]).filter(v=>!v.deletedAt).map(v=><option key={v.id} value={v.id}>{name(v)} · {v.filename}{v.version>0?` · ${v.enabled?"Enabled":"Disabled"}`:""}</option>)}
      </select></label>
      {(data[versionPicker]||[]).filter(v=>v.id===selectedVersionId&&!v.deletedAt).map(v=><div key={v.id} className="docx-version-info"><strong>{name(v)}</strong> · {v.filename}<br/>{v.version===0?"Bundled default template":`Applies from ${displayDate(v.effectiveFrom)}`}{v.notes&&<><br/>{v.notes}</>}</div>)}
      <p className="docx-version-info">Edits are saved as a new version. You can set its effective date before saving.</p>
      <footer><button type="button" onClick={()=>setVersionPicker(null)}>Cancel</button><button type="button" className="primary" disabled={!(data[versionPicker]||[]).some(v=>v.id===selectedVersionId&&!v.deletedAt)} onClick={()=>{const v=data[versionPicker]!.find(v=>v.id===selectedVersionId&&!v.deletedAt)!;setEditor({kind:versionPicker,id:v.id,label:name(v)});setVersionPicker(null);}}>Open Editor</button></footer>
    </Modal>}
    {editor&&<DocxTemplateEditor type={editor.kind} sourceVersionId={editor.id} sourceVersionLabel={editor.label} onClose={()=>setEditor(null)} onSaveFile={file=>startUpload(editor.kind,file)} onError={setError}/>}
    {upload&&<Modal title="Save New Template Version" busy={busy} onClose={()=>setUpload(null)}>
      <p>{titles[upload.kind]}</p>{error&&<p role="alert" className="docx-version-error">{error}</p>}
      <div className="docx-file-field">
        <span id="docx-file-label">Template file</span>
        <input ref={fileInput} className="docx-file-input" type="file" accept=".docx" aria-label="Select Word template" disabled={busy} onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";
          if(!file)return;
          if(!file.name.toLowerCase().endsWith(".docx")||file.size===0||file.size>8*1024*1024){setError("Choose a non-empty .docx file up to 8 MB.");return;}
          setError("");setUpload({...upload,file});
        }}/>
        <div className={`docx-file-picker${upload.file?" has-file":""}`} role="group" aria-labelledby="docx-file-label">
          <span className="docx-file-icon" aria-hidden="true">{upload.file?<FileCheck size={23}/>:<Upload size={23}/>}</span>
          <div className="docx-file-description" aria-live="polite"><strong title={upload.file?.name}>{upload.file?.name||"Select a Word template"}</strong><span>{upload.file?`${upload.file.size<1024*1024?`${Math.ceil(upload.file.size/1024)} KB`:`${(upload.file.size/(1024*1024)).toFixed(2)} MB`} · Ready to upload`:"Microsoft Word (.docx) · Up to 8 MB"}</span></div>
          <button type="button" className="primary docx-file-browse" disabled={busy} onClick={()=>fileInput.current?.click()}><Upload size={15}/>{upload.file?"Change File":"Choose File"}</button>
        </div>
      </div>
      <label>Applies to {upload.kind==="project"?"Projects":"Issues"} created from (WIB)<input type="datetime-local" value={date} disabled={busy} onChange={e=>setDate(e.target.value)}/></label>
      <label>Version notes (optional)<textarea value={notes} maxLength={4000} disabled={busy} onChange={e=>setNotes(e.target.value)}/></label>
      <div className="docx-version-info">{impact(upload.kind)} Retroactive dates can change selections for older documents that have never been generated.</div>
      {duplicate(upload.kind,date)&&<p className="docx-version-error">Another non-deleted version uses this date.</p>}
      <footer><button type="button" disabled={busy} onClick={()=>setUpload(null)}>Cancel</button><button type="button" className="primary" disabled={busy||!upload.file||!date||duplicate(upload.kind,date)} onClick={()=>void run(async()=>{const file=upload.file!;if(!file.name.toLowerCase().endsWith(".docx")||file.size>8*1024*1024)throw new Error("Choose a .docx file up to 8 MB.");await uploadDocxTemplate(upload.kind,file,iso(date),notes);},upload.kind,()=>{setUpload(null);if(upload.fromEditor)setEditor(null);})}>{busy?"Saving…":"Save New Version"}</button></footer>
    </Modal>}
    {schedule&&<Modal title={`Edit Schedule — ${name(schedule.version)}`} busy={busy} onClose={()=>setSchedule(null)}>
      {error&&<p className="docx-version-error" role="alert">{error}</p>}<label>Applies to {schedule.kind==="project"?"Projects":"Issues"} created from (WIB)<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)} disabled={busy}/></label><p className="docx-version-info">{impact(schedule.kind)}</p>{duplicate(schedule.kind,date,schedule.version.id)&&<p className="docx-version-error">Another non-deleted version uses this date.</p>}
      <footer><button type="button" disabled={busy} onClick={()=>setSchedule(null)}>Cancel</button><button type="button" className="primary" disabled={busy||!date||duplicate(schedule.kind,date,schedule.version.id)} onClick={()=>void run(()=>changeDocxVersion(schedule.kind,schedule.version.id,{effectiveFrom:iso(date),expectedUpdatedAt:schedule.version.updatedAt}),schedule.kind,()=>setSchedule(null))}>Save Changes</button></footer>
    </Modal>}
    {confirm&&<Modal title={`${confirm.remove?"Delete":confirm.version.enabled?"Disable":"Enable"} ${name(confirm.version)}?`} busy={busy} onClose={()=>setConfirm(null)}>
      {error&&<p className="docx-version-error" role="alert">{error}</p>}<p>{impact(confirm.kind)}</p><div className="docx-version-info">{confirm.version.savedCount} saved document(s) use this version and will retain it for reprints. {confirm.remove?"The version is removed from new selections; its file and audit history are retained.":"Eligibility for first-generation selection will change. Other enabled versions or System Default may be selected."}</div>
      <footer><button type="button" disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button><button type="button" className={confirm.remove?"danger":"primary"} disabled={busy} onClick={()=>void run(()=>changeDocxVersion(confirm.kind,confirm.version.id,{expectedUpdatedAt:confirm.version.updatedAt,...(!confirm.remove?{enabled:!confirm.version.enabled}:{})},confirm.remove),confirm.kind,()=>setConfirm(null))}>{busy?"Saving…":confirm.remove?"Delete Version":confirm.version.enabled?"Disable Version":"Enable Version"}</button></footer>
    </Modal>}
    {usage&&<Modal title={`Saved Documents — ${name(usage.version)}`} onClose={()=>setUsage(null)}><p>These documents retain this template version for reprints.</p>{usage.rows.length===0?<p>No saved documents yet.</p>:<div className="docx-version-table"><table><thead><tr><th>Document</th><th>Creation date</th><th>First generated</th></tr></thead><tbody>{usage.rows.map(row=><tr key={row.entityId}><td>{row.label}</td><td>{displayDate(row.sourceCreatedAt)}</td><td>{displayDate(row.generatedAt)}</td></tr>)}</tbody></table></div>}</Modal>}
  </section>;
}
function errorText(error:unknown){return error instanceof Error?error.message:String(error);}
