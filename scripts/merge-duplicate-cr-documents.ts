/**
 * Stores identical CR documents once and links them to every CR they were uploaded for.
 * Dry run:  tsx scripts/merge-duplicate-cr-documents.ts
 * Apply:    tsx scripts/merge-duplicate-cr-documents.ts --apply
 */
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";

const coverageSql = `
  SELECT DISTINCT d.document_kind, encode(sha256(d.content), 'hex') AS sha, t.sap_system_code, t.trkorr
  FROM cr_document_targets t JOIN cr_documents d ON d.id = t.document_id
  ORDER BY 1, 2, 3, 4
`;

export async function mergeDuplicateCrDocuments(pool: Pool, apply: boolean) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("LOCK TABLE cr_documents, cr_document_links IN SHARE ROW EXCLUSIVE MODE");
    const before = JSON.stringify((await client.query(coverageSql)).rows);
    await client.query(`
      CREATE TEMP TABLE duplicate_documents ON COMMIT DROP AS
      SELECT id, sap_system_code, trkorr, uploaded_by, created_at, size_bytes, keeper_id FROM (
        SELECT id, sap_system_code, trkorr, uploaded_by, created_at, size_bytes,
               first_value(id) OVER (PARTITION BY document_kind, sha256(content) ORDER BY created_at, trkorr, id) AS keeper_id
        FROM cr_documents WHERE project_id IS NULL
      ) ranked WHERE id <> keeper_id
    `);
    await client.query(`
      INSERT INTO cr_document_links (document_id, sap_system_code, trkorr, linked_by, linked_at)
      SELECT keeper_id, sap_system_code, trkorr, uploaded_by, created_at FROM duplicate_documents
      UNION ALL
      SELECT duplicate.keeper_id, link.sap_system_code, link.trkorr, link.linked_by, link.linked_at
      FROM cr_document_links link JOIN duplicate_documents duplicate ON duplicate.id = link.document_id
      ON CONFLICT DO NOTHING
    `);
    const { rows: [summary] } = await client.query(
      "SELECT count(*)::int AS merged, coalesce(sum(size_bytes), 0)::bigint::text AS bytes FROM duplicate_documents");
    await client.query("DELETE FROM cr_documents WHERE id IN (SELECT id FROM duplicate_documents)");
    if (JSON.stringify((await client.query(coverageSql)).rows) !== before) {
      throw new Error("A CR would lose or gain a document. Nothing was changed.");
    }
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    return { merged: summary.merged as number, savedBytes: Number(summary.bytes), applied: apply };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { pool } = await import("../src/server/db/pool.js");
  try {
    console.log(await mergeDuplicateCrDocuments(pool, process.argv.includes("--apply")));
  } finally {
    await pool.end();
  }
}
