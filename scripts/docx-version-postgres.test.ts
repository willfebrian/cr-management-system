import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import {randomBytes} from "node:crypto";
import pg from "pg";
import dotenv from "dotenv";
test("PostgreSQL: all kinds retain first-generation versions across retroactive uploads, schedule edits, deletion and concurrent generation",{skip:process.env.DOCX_TEST_DB!=="true"},async()=>{
  dotenv.config({quiet:true});
  const schema="docx_test_"+randomBytes(6).toString("hex");
  const bootstrap=new pg.Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{host:process.env.PGHOST,port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE,user:process.env.PGUSER,password:process.env.PGPASSWORD});
  let appPool:pg.Pool|undefined;
  const connection=await bootstrap.connect();
  try{
    assert.match(schema,/^docx_test_[a-f0-9]{12}$/);
    await connection.query(`CREATE SCHEMA ${schema}`);await connection.query(`SET search_path TO ${schema}`);
    await connection.query(`CREATE TABLE issue_headers(id BIGINT PRIMARY KEY,issue_no int,sub_issue_no text,create_issue_date timestamptz,created_at timestamptz);
      CREATE TABLE project_headers(id BIGINT PRIMARY KEY,project_key text,created_at timestamptz);
      CREATE TABLE activity_logs(id bigserial,activity_type text,action text,username text,description text,metadata jsonb);
      INSERT INTO issue_headers SELECT n,n,'01','2026-12-07T10:00:00+07:00','2026-12-17T09:00:00+07:00' FROM generate_series(1,15) n;
      INSERT INTO project_headers SELECT n,'P-'||n,'2026-12-07T10:00:00+07:00' FROM generate_series(1,15) n;`);
    const ddl=fs.readFileSync(new URL('../database/migrations/20261217_docx_template_versions.sql',import.meta.url),'utf8');await connection.query(ddl);await connection.query(ddl);
    const uatDdl=fs.readFileSync(new URL('../database/migrations/20261229_uat_form_template.sql',import.meta.url),'utf8');await connection.query(uatDdl);await connection.query(uatDdl);
    process.env.PGSCHEMA=schema;
    const service=await import('../src/server/templates/docxVersionService.js');appPool=(await import('../src/server/db/pool.js')).pool;
    const content=fs.readFileSync('templates/cr_transport/cr_transport.docx');
    const input=(date:string)=>({contentBase64:content.toString('base64'),filename:'sample.docx',effectiveFrom:date});
    for(const kind of ['single','user','uat','project'] as const){
      await service.listTemplateVersions(kind);
      // Ignore any local legacy fixture when selecting an explicit test date.
      const first=await service.uploadTemplateVersion(kind,input('2026-12-01T00:00:00+07:00'),'tester');
      const baseline=await service.downloadTemplateVersion(kind,first.id);
      const build=async(data:Buffer)=>data.toString('base64');
      assert.equal(await service.withDocumentTemplate(kind,1,build),baseline.content.toString('base64'));
      const next=await service.uploadTemplateVersion(kind,input('2026-12-05T00:00:00+07:00'),'tester');
      await service.uploadTemplateVersion(kind,input('2026-12-10T00:00:00+07:00'),'tester');
      await service.withDocumentTemplate(kind,2,build);
      let usage=await service.templateUsage(kind,first.id);assert.equal(usage.length,1);
      usage=await service.templateUsage(kind,next.id);assert.equal(usage.length,1);
      let versions=await service.listTemplateVersions(kind);let v=versions.find(v=>v.id===next.id)!;
      await assert.rejects(service.updateTemplateVersion(kind,v.id,{effectiveFrom:'2026-12-01T00:00:00+07:00',expectedUpdatedAt:v.updatedAt},'tester'),/already uses/);
      await assert.rejects(service.updateTemplateVersion(kind,v.id,{enabled:false,expectedUpdatedAt:'2000-01-01T00:00:00Z'},'tester'),/has changed/);
      await service.updateTemplateVersion(kind,v.id,{effectiveFrom:'2027-01-01T00:00:00Z',expectedUpdatedAt:v.updatedAt},'tester');
      await service.withDocumentTemplate(kind,3,build);
      assert.equal((await service.templateUsage(kind,first.id)).length,2);
      versions=await service.listTemplateVersions(kind);v=versions.find(v=>v.id===first.id)!;
      await service.updateTemplateVersion(kind,v.id,{enabled:false,expectedUpdatedAt:v.updatedAt},'tester');
      assert.equal(await service.withDocumentTemplate(kind,1,build),baseline.content.toString('base64'));
      versions=await service.listTemplateVersions(kind);v=versions.find(v=>v.id===first.id)!;
      await service.updateTemplateVersion(kind,v.id,{expectedUpdatedAt:v.updatedAt},'tester',true);
      await service.withDocumentTemplate(kind,1,build);
      assert.equal((await service.templateUsage(kind,first.id)).length,2);
      // Disable every eligible custom version to test a real default lock.
      for(const x of await service.listTemplateVersions(kind))if(x.version>0&&!x.deletedAt&&x.enabled)await service.updateTemplateVersion(kind,x.id,{enabled:false,expectedUpdatedAt:x.updatedAt},'tester');
      await service.withDocumentTemplate(kind,4,build);
      const def=(await service.listTemplateVersions(kind)).find(v=>v.version===0)!;
      assert.equal((await service.templateUsage(kind,def.id)).length,1);
      await service.uploadTemplateVersion(kind,input('2026-12-06T00:00:00+07:00'),'tester');
      await service.withDocumentTemplate(kind,4,build);
      assert.equal((await service.templateUsage(kind,def.id)).length,1);
      await assert.rejects(service.withDocumentTemplate(kind,5,async()=>{throw new Error('Render failed')}),/Render failed/);
      const col=kind==='project'?'project_id':'issue_id';
      assert.equal((await connection.query(`SELECT count(*) FROM docx_template_assignments WHERE kind=$1 AND ${col}=5`,[kind])).rows[0].count,'0');
      await Promise.all(Array.from({length:12},()=>service.withDocumentTemplate(kind,6,build)));
      assert.equal((await connection.query(`SELECT count(*) FROM docx_template_assignments WHERE kind=$1 AND ${col}=6`,[kind])).rows[0].count,'1');
      await assert.rejects(service.updateTemplateVersion(kind,def.id,{expectedUpdatedAt:def.updatedAt},'tester',true),/cannot be modified/);
    }
    // Route requests use only the isolated schema and an explicit test permission grant.
    const express=(await import('express')).default;
    const {docxVersionRoutes}=await import('../src/server/routes/docxVersionRoutes.js');
    const app=express();app.use(express.json({limit:'12mb'}));
    app.use((req,_res,next)=>{(req as any).authUser={username:'route-test',role:'ADMIN',permissions:['settings.templates']};next();});
    app.use('/templates',docxVersionRoutes);
    const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
    const address=server.address();assert.ok(address&&typeof address!=='string');const url=`http://127.0.0.1:${address.port}/templates`;
    try{
      const result=await fetch(url+'/single/versions');assert.equal(result.status,200);const listed=await result.json() as {rows:Array<{id:number;version:number}>};
      const def=listed.rows.find(v=>v.version===0)!;
      const file=await fetch(url+`/single/versions/${def.id}/download`);assert.equal(file.status,200);assert.match(file.headers.get('content-disposition')||'',/attachment/);assert.ok((await file.arrayBuffer()).byteLength>0);
      const invalid=await fetch(url+'/other/versions');assert.equal(invalid.status,400);
      const upload=await fetch(url+'/user/upload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input('2026-12-08T00:00:00+07:00'))});assert.equal(upload.status,200);
      const missingDate=await fetch(url+'/user/upload',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contentBase64:content.toString('base64'),filename:'sample.docx'})});assert.equal(missingDate.status,400);
    }finally{await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
    assert.ok(Number((await connection.query('SELECT count(*) FROM activity_logs')).rows[0].count)>0);
  }finally{
    if(appPool)await appPool.end();
    if(/^docx_test_[a-f0-9]{12}$/.test(schema))await connection.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    connection.release();await bootstrap.end();
  }
});
