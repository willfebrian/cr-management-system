import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import test from "node:test";
import dotenv from "dotenv";
import express from "express";
import pg from "pg";

test("one stored document covers a Project, selected CRs, and merged duplicates", { skip: !process.env.MODULE_TEST_ENV_PATH }, async () => {
  dotenv.config({ path: process.env.MODULE_TEST_ENV_PATH });
  const schema = "module_test_" + randomBytes(6).toString("hex");
  assert.match(schema, /^module_test_[a-f0-9]{12}$/);
  process.env.PGSCHEMA = schema;
  const bootstrap = new pg.Pool(process.env.DATABASE_URL ? { connectionString: process.env.DATABASE_URL } : {
    host: process.env.PGHOST, port: Number(process.env.PGPORT || 5432), database: process.env.PGDATABASE,
    user: process.env.PGUSER, password: process.env.PGPASSWORD
  });
  let appPool: pg.Pool | undefined;
  let close: (() => void) | undefined;
  try {
    await bootstrap.query("CREATE SCHEMA " + schema);
    const source = readFileSync(new URL("../database/schema.sql", import.meta.url), "utf8")
      .replace("CREATE SCHEMA IF NOT EXISTS cr_management;", "").replace("SET search_path TO cr_management;", `SET search_path TO ${schema};`);
    const connection = await bootstrap.connect();
    try {
      await connection.query("SET search_path TO " + schema);
      await connection.query(source);
      await connection.query(readFileSync(new URL("../database/migrations/20261230_project_documents.sql", import.meta.url), "utf8"));
    } finally { connection.release(true); }

    appPool = (await import("../src/server/db/pool.js")).pool;
    const db = appPool;
    const permissions = ["project.view", "project.edit", "issue.view", "issue.edit", "transport.view"];
    const { rows: [user] } = await db.query("INSERT INTO app_users(username,password_hash,role) VALUES ('TESTER','x','USER') RETURNING id::int");
    const { rows: [owner] } = await db.query("INSERT INTO issue_people(full_name) VALUES ('Owner') RETURNING id");
    const addProject = async (no: number) => (await db.query(`INSERT INTO project_headers
      (project_no, project_key, project_name, owner_person_id, owner_name_snapshot, created_by_snapshot, updated_by_snapshot)
      VALUES ($1, $2, $3, $4, 'Owner', 'T', 'T') RETURNING id::int`, [no, `PRJ-${no}`, `Project ${no}`, owner.id])).rows[0].id as number;
    const addIssue = async (sub: string, trkorr: string, project?: number, status = "open") => {
      await db.query("INSERT INTO cr_requests(sap_system_code, trkorr, description, status_group) VALUES ('DEV', $1, $1, 'released')", [trkorr]);
      const { rows: [issue] } = await db.query("INSERT INTO issue_headers(issue_no, sub_issue_no, issue_name, issue_status) VALUES (26001, $1, $2, $3) RETURNING id::int", [sub, `Issue ${sub}`, status]);
      await db.query("INSERT INTO issue_cr_links(issue_id, trkorr, is_primary) VALUES ($1, $2, true)", [issue.id, trkorr]);
      if (project) await db.query("INSERT INTO project_issue_links(project_id, issue_id, linked_by_snapshot) VALUES ($1, $2, 'T')", [project, issue.id]);
      return issue.id as number;
    };
    const project = await addProject(26001);
    const otherProject = await addProject(26002);
    const first = await addIssue("01", "TRDK1", project);
    await addIssue("02", "TRDK2", project);
    await addIssue("03", "TRDK3", project, "cancelled");
    await addIssue("04", "TRDK4");
    await addIssue("05", "TRDK5", otherProject);

    const { projectDocumentRoutes } = await import("../src/server/routes/projectDocumentRoutes.js");
    const { createCrDocumentRoutes } = await import("../src/server/routes/crDocumentRoutes.js");
    const app = express();
    app.use((req, _res, next) => { req.authUser = { id: user.id, username: "TESTER", role: "USER", permissions, mustChangePassword: false } as any; next(); });
    app.use(express.json());
    app.use("/projects/:id/documents", projectDocumentRoutes);
    app.use("/cr/:system/:trkorr/documents", createCrDocumentRoutes(false));
    app.use("/issues/:issueId/cr/:system/:trkorr/documents", createCrDocumentRoutes(true));
    const server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    close = () => server.close();
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const upload = (path: string, content: string, query: Record<string, string>) => fetch(`${base}${path}?${new URLSearchParams({ filename: "form.pdf", ...query })}`, {
      method: "POST", headers: { "Content-Type": "application/pdf" }, body: `%PDF-${content}`
    });
    const json = async (path: string) => (await fetch(base + path)).json() as Promise<any>;
    const patch = (id: string, scope: unknown, target = project) => fetch(`${base}/projects/${target}/documents/${id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope })
    });
    const names = async (trkorr: string) => (await json(`/cr/DEV/${trkorr}/documents`)).rows.map((row: any) => row.kind).sort();

    // Whole project: every active CR, also an Issue linked afterwards; never a cancelled or foreign one.
    const uat = await upload(`/projects/${project}/documents`, "uat", { kind: "uat", scope: "project" });
    assert.equal(uat.status, 201);
    const uatDocument = (await uat.json() as any).document;
    assert.equal(uatDocument.projectWide, true);
    assert.deepEqual(uatDocument.crKeys, ["DEV/TRDK1", "DEV/TRDK2"]);
    assert.deepEqual([await names("TRDK1"), await names("TRDK2"), await names("TRDK3"), await names("TRDK4")], [["uat"], ["uat"], [], []]);
    await addIssue("06", "TRDK6", project);
    assert.deepEqual(await names("TRDK6"), ["uat"]);
    const [fromIssue] = (await json(`/issues/${first}/cr/DEV/TRDK1/documents`)).rows;
    assert.deepEqual([fromIssue.project.key, fromIssue.crCount], ["PRJ-26001", 3]);
    const file = await fetch(`${base}/issues/${first}/cr/DEV/TRDK1/documents/${uatDocument.id}`);
    assert.equal(await file.text(), "%PDF-uat");
    assert.equal((await fetch(`${base}/cr/DEV/TRDK4/documents/${uatDocument.id}`)).status, 404);

    // Selected CRs only, and only CRs of this Project.
    assert.equal((await upload(`/projects/${project}/documents`, "t", { kind: "cr_transport", scope: "DEV/TRDK1" })).status, 201);
    assert.deepEqual([await names("TRDK1"), await names("TRDK2")], [["cr_transport", "uat"], ["uat"]]);
    assert.equal((await upload(`/projects/${project}/documents`, "x", { kind: "uat", scope: "DEV/TRDK1,DEV/TRDK4" })).status, 409);
    assert.equal((await upload(`/projects/${project}/documents`, "x", { kind: "uat" })).status, 400);
    assert.equal((await upload(`/projects/${project}/documents`, "x", { kind: "other", scope: "project" })).status, 400);

    // A CR document can be promoted to the Project and narrowed again.
    const own = (await (await upload("/cr/DEV/TRDK1/documents", "user", { kind: "cr_user" })).json() as any).document;
    assert.deepEqual([own.project, own.projectWide, own.crCount], [null, false, 1]);
    assert.equal((await patch(own.id, "project")).status, 200);
    assert.deepEqual(await names("TRDK2"), ["cr_user", "uat"]);
    assert.equal((await patch(own.id, ["DEV/TRDK2"])).status, 200);
    assert.deepEqual([await names("TRDK1"), await names("TRDK2")], [["cr_transport", "uat"], ["cr_user", "uat"]]);
    assert.equal((await patch(own.id, [])).status, 400);
    assert.equal((await patch(own.id, "project", otherProject)).status, 404);

    // Lists expose the Project and document coverage.
    const { listIssues, getIssueDetail } = await import("../src/server/db/issueRepository.js");
    const { listCrRequests } = await import("../src/server/db/crRepository.js");
    const inProject = await listIssues({ project: String(project) });
    assert.equal(inProject.total, 4);
    const row = inProject.rows.find((item: any) => item.sub_issue_no === "02");
    assert.equal(row.project.key, "PRJ-26001");
    assert.deepEqual(row.document_coverage, { total: 1, cr_user: 1, cr_transport: 0, uat: 1 });
    assert.deepEqual((await listIssues({ project: "none" })).rows.map((item: any) => item.sub_issue_no), ["04"]);
    assert.equal((await listIssues({ q: "prj-26002" })).total, 1);
    assert.equal((await getIssueDetail(first)).issue.project.key, "PRJ-26001");
    const cr = (await listCrRequests({ q: "TRDK2" })).rows[0];
    assert.deepEqual([cr.projects.map((item: any) => item.key), cr.document_coverage.uat], [["PRJ-26001"], 1]);

    // Assign, move and remove one Issue; whole-project documents follow, history is kept.
    const { createProjectRoutes } = await import("../src/server/routes/projectRoutes.js");
    const pass: express.RequestHandler = (_req, _res, next) => next();
    app.use("/assign", createProjectRoutes({ repository: await import("../src/server/db/projectRepository.js"), requireAuth: pass, requireAdmin: pass }));
    const assign = async (issue: number, projectId: unknown) => {
      const response = await fetch(`${base}/assign/issue-assignment/${issue}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectId }) });
      return { status: response.status, body: await response.json() as any };
    };
    const loose = await addIssue("07", "TRDK7");
    assert.deepEqual((await assign(loose, project)).body, { issueKey: "26001-07", project: { id: project, key: "PRJ-26001", name: "Project 26001" }, previousProject: null });
    assert.ok((await names("TRDK7")).includes("uat"));
    assert.equal((await assign(loose, project)).status, 200);
    assert.equal((await assign(loose, otherProject)).body.previousProject.key, "PRJ-26001");
    assert.deepEqual(await names("TRDK7"), []);
    assert.equal((await assign(loose, null)).body.project, null);
    assert.equal((await listIssues({ project: String(otherProject) })).total, 1);
    assert.deepEqual((await db.query("SELECT project_key_snapshot AS key, relation_status AS status, reason FROM project_issue_link_history WHERE issue_id = $1 ORDER BY id", [loose])).rows, [
      { key: "PRJ-26001", status: "removed", reason: "Moved to PRJ-26002" }, { key: "PRJ-26002", status: "removed", reason: "Removed from Issue detail" }
    ]);
    const cancelled = await addIssue("08", "TRDK8", undefined, "cancelled");
    const closedProject = await addProject(26003);
    await db.query("UPDATE project_headers SET project_status = 'cancelled', cancelled_at = now(), cancelled_reason = 'x' WHERE id = $1", [closedProject]);
    assert.deepEqual([
      (await assign(cancelled, project)).status, (await assign(loose, closedProject)).status, (await assign(loose, 9999)).status,
      (await assign(9999, project)).status, (await assign(loose, undefined)).status
    ], [409, 409, 404, 404, 400]);

    // Identical files uploaded per CR become one row without changing what each CR shows.
    for (const trkorr of ["TRDK4", "TRDK5", "TRDK6"]) await upload(`/cr/DEV/${trkorr}/documents`, "same", { kind: "cr_user" });
    const { mergeDuplicateCrDocuments } = await import("./merge-duplicate-cr-documents.js");
    const count = async () => (await db.query("SELECT count(*)::int AS n FROM cr_documents")).rows[0].n;
    const total = await count();
    assert.equal((await mergeDuplicateCrDocuments(db, false)).merged, 2);
    assert.equal(await count(), total);
    assert.equal((await mergeDuplicateCrDocuments(db, true)).merged, 2);
    assert.equal(await count(), total - 2);
    assert.deepEqual([await names("TRDK4"), await names("TRDK5"), await names("TRDK6")], [["cr_user"], ["cr_user"], ["cr_user", "uat"]]);
    // Promoting a shared file keeps it on the CR outside the Project.
    const shared = (await json("/cr/DEV/TRDK6/documents")).rows.find((item: any) => item.kind === "cr_user");
    assert.equal((await patch(shared.id, "project")).status, 200);
    assert.deepEqual([await names("TRDK4"), await names("TRDK1")], [["cr_user"], ["cr_transport", "cr_user", "uat"]]);
    assert.equal((await patch(shared.id, "project", otherProject)).status, 409);

    // Archived documents keep a Project from being deleted; a cancelled Project cannot be changed.
    await assert.rejects(db.query("DELETE FROM project_headers WHERE id = $1", [project]), (error: any) => error.constraint === "cr_documents_project_id_fkey");
    await db.query("UPDATE project_headers SET project_status = 'cancelled', cancelled_at = now(), cancelled_reason = 'x' WHERE id = $1", [project]);
    assert.equal((await patch(own.id, "project")).status, 409);
  } finally {
    close?.();
    await appPool?.end();
    await bootstrap.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await bootstrap.end();
  }
});

test("coverage counts the CRs that have each document type", async () => {
  const { projectDocumentCoverage } = await import("../src/shared/crDocuments.js");
  const cr = (key: string) => ({ key, trkorr: key, issueId: 1, issueKey: "1-01", issueName: "x" });
  assert.deepEqual(projectDocumentCoverage({
    crs: [cr("A"), cr("B")], rows: [{ kind: "uat", crKeys: ["A", "B"] }, { kind: "cr_user", crKeys: ["B"] }] as any
  }), { cr_user: 1, cr_transport: 0, uat: 2, total: 2 });
});
