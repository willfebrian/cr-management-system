import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { chooseTemplate, effectiveDate, templateKind, validateDocx } from "../src/server/templates/docxVersionService.js";
import { writeZipEntries } from "../src/server/templates/crTransportTemplateService.js";
const baseline=Array.from({length:10},(_,i)=>({version:i+1,effectiveFrom:`2026-${String(i+1).padStart(2,"0")}-01T00:00:00Z`,enabled:true,deletedAt:null as string|null}));
const fallback={version:0,effectiveFrom:null,enabled:true,deletedAt:null};
test("ten enabled versions serve different Issue dates; exact start is inclusive",()=>{
  for(let i=0;i<10;i++)assert.equal(chooseTemplate([...baseline,fallback],`2026-${String(i+1).padStart(2,"0")}-01T00:00:00Z`)?.version,i+1);
  assert.equal(chooseTemplate([...baseline,fallback],"2025-12-31T23:59:59Z")?.version,0);
});
test("retroactive higher upload number is selected by Issue date, not upload number",()=>{
  const versions=[...baseline,fallback,{...baseline[0],version:11,effectiveFrom:"2026-05-15T00:00:00Z"}];
  assert.equal(chooseTemplate(versions,"2026-05-20T00:00:00Z")?.version,11);
  assert.equal(chooseTemplate(versions,"2026-06-10T00:00:00Z")?.version,6);
  assert.equal(chooseTemplate(versions,"2026-05-10T00:00:00Z")?.version,5);
});
test("disabled and deleted matches fall back to earlier enabled version or default",()=>{
  const versions=baseline.map(v=>({...v,enabled:v.version!==6,deletedAt:v.version===5?"2026-12-17T00:00:00Z":null}));
  assert.equal(chooseTemplate([...versions,fallback],"2026-06-20T00:00:00Z")?.version,4);
  assert.equal(chooseTemplate([...versions.map(v=>({...v,enabled:false})),fallback],"2026-06-20T00:00:00Z")?.version,0);
});
test("schedule edits recalculate candidate without mutating input",()=>{
  const versions=baseline.map(v=>({...v}));versions[9].effectiveFrom="2026-05-25T00:00:00Z";
  assert.equal(chooseTemplate([...versions,fallback],"2026-05-26T00:00:00Z")?.version,10);
  assert.equal(baseline[9].effectiveFrom,"2026-10-01T00:00:00Z");
});
test("template kind and effective-date validation reject ambiguous input",()=>{
  assert.throws(()=>templateKind("other"));assert.throws(()=>effectiveDate("2026-12-17T09:00"));assert.throws(()=>effectiveDate("wrong"));
  assert.equal(effectiveDate("2026-12-17T09:00:00+07:00"),"2026-12-17T02:00:00.000Z");
});
test("DOCX validation accepts all defaults and rejects invalid, empty and macro documents",async()=>{
  for(const file of ["cr_transport/cr_transport.docx","cr_transport_project/cr_transport_project.docx","cr_user/cr_user.docx","uat/uat.docx"])await validateDocx(fs.readFileSync(`templates/${file}`));
  for(const content of [Buffer.alloc(0),Buffer.from("not a zip"),writeZipEntries([{name:"word/document.xml",data:Buffer.from("<w:document/>")}]),writeZipEntries([{name:"word/document.xml",data:Buffer.from("<w:document/>")},{name:"[Content_Types].xml",data:Buffer.from("<Types/>")},{name:"word/vbaProject.bin",data:Buffer.from("macro")}])])await assert.rejects(validateDocx(content),/Template must|Invalid DOCX/);
});
