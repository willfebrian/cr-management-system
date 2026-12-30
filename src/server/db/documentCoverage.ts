import { pool } from "./pool.js";

const coverageFields = `
  count(DISTINCT cr.trkorr)::int AS total,
  count(DISTINCT cr.trkorr) FILTER (WHERE d.document_kind = 'cr_user')::int AS cr_user,
  count(DISTINCT cr.trkorr) FILTER (WHERE d.document_kind = 'cr_transport')::int AS cr_transport,
  count(DISTINCT cr.trkorr) FILTER (WHERE d.document_kind = 'uat')::int AS uat
`;
const documentJoin = `
  LEFT JOIN cr_document_targets t ON t.sap_system_code = cr.sap_system_code AND t.trkorr = cr.trkorr
  LEFT JOIN cr_documents d ON d.id = t.document_id
`;

/** Adds the owning Project and document coverage to Issue rows. */
export async function withIssueProjects<T extends { id: number | string }>(rows: T[]) {
  if (!rows.length) return rows;
  const ids = rows.map(row => row.id);
  const [projects, coverage] = await Promise.all([
    pool.query(`
      SELECT link.issue_id, json_build_object('id', p.id, 'key', p.project_key, 'name', p.project_name) AS project
      FROM project_issue_links link JOIN project_headers p ON p.id = link.project_id
      WHERE link.issue_id = ANY($1::bigint[])
    `, [ids]),
    pool.query(`
      SELECT cr.issue_id, ${coverageFields} FROM issue_cr_links cr ${documentJoin}
      WHERE cr.issue_id = ANY($1::bigint[]) GROUP BY cr.issue_id
    `, [ids])
  ]);
  const projectOf = new Map(projects.rows.map(row => [String(row.issue_id), row.project]));
  const coverageOf = new Map(coverage.rows.map(({ issue_id, ...counts }) => [String(issue_id), counts]));
  return rows.map(row => ({
    ...row, project: projectOf.get(String(row.id)) ?? null, document_coverage: coverageOf.get(String(row.id)) ?? null
  }));
}

/** Adds the Projects (through linked Issues) and document coverage to CR rows. */
export async function withCrProjects<T extends { sap_system_code: string; trkorr: string }>(rows: T[]) {
  if (!rows.length) return rows;
  const keys = [rows.map(row => row.sap_system_code), rows.map(row => row.trkorr)];
  const requested = "(SELECT DISTINCT * FROM unnest($1::text[], $2::text[]) AS k(sap_system_code, trkorr)) cr";
  const [projects, coverage] = await Promise.all([
    pool.query(`
      SELECT link.sap_system_code, link.trkorr,
             json_agg(DISTINCT jsonb_build_object('id', p.id, 'key', p.project_key, 'name', p.project_name)) AS projects
      FROM ${requested}
      JOIN issue_cr_links link USING (sap_system_code, trkorr)
      JOIN project_issue_links owner ON owner.issue_id = link.issue_id
      JOIN project_headers p ON p.id = owner.project_id
      GROUP BY link.sap_system_code, link.trkorr
    `, keys),
    pool.query(`SELECT cr.sap_system_code, cr.trkorr, ${coverageFields} FROM ${requested} ${documentJoin}
      GROUP BY cr.sap_system_code, cr.trkorr`, keys)
  ]);
  const key = (row: { sap_system_code: string; trkorr: string }) => `${row.sap_system_code}/${row.trkorr}`;
  const projectsOf = new Map(projects.rows.map(row => [key(row), row.projects]));
  const coverageOf = new Map(coverage.rows.map(({ sap_system_code, trkorr, ...counts }) => [`${sap_system_code}/${trkorr}`, counts]));
  return rows.map(row => ({ ...row, projects: projectsOf.get(key(row)) ?? [], document_coverage: coverageOf.get(key(row)) ?? null }));
}
