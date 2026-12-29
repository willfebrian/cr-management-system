import "dotenv/config";
import fs from "node:fs";
import pg from "pg";
const schema=process.env.PGSCHEMA||"cr_management";
if(!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)||schema==="public"||schema.startsWith("pg_"))throw new Error("Invalid application schema.");
const pool=new pg.Pool(process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`}:{host:process.env.PGHOST,port:Number(process.env.PGPORT||5432),database:process.env.PGDATABASE,user:process.env.PGUSER,password:process.env.PGPASSWORD,options:`-c search_path=${schema}`});
const client=await pool.connect();
try{
  await client.query("BEGIN");
  const {rows}=await client.query("SELECT current_schema() AS schema");
  if(rows[0]?.schema!==schema)throw new Error("Configured application schema is unavailable.");
  for(const file of ['20261217_docx_template_versions.sql','20261229_uat_form_template.sql'])
    await client.query(fs.readFileSync(new URL(`../database/migrations/${file}`,import.meta.url),'utf8'));
  await client.query("COMMIT");console.log(`DOCX template version migration applied to ${schema}.`);
}catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();await pool.end();}
