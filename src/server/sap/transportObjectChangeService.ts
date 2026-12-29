import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ObjectChangeRequest, ObjectChangeReview } from "../../shared/objectChangeTypes.js";
import { findSapTransportTarget } from "./transportTargetRepository.js";
import { transportTargetEnvironment, normalizeTargetSystem } from "./transportRequestService.js";
import { pool } from "../db/pool.js";

type RuntimeReview = ObjectChangeReview & { currentSnapshot?: unknown };

async function readSnapshot(input: ObjectChangeRequest) {
  const result = await pool.query(
    `SELECT trkorr, payload, captured_at AS "capturedAt" FROM cr_object_change_snapshots
     WHERE target_system = $1 AND pgmid = $2 AND object_type = $3 AND object_name = $4 AND trkorr <> $5
     ORDER BY captured_at DESC LIMIT 1`,
    [input.targetSystem, input.pgmid, input.objectType, input.objectName, input.trkorr]
  );
  return result.rows[0];
}

async function executeObjectChange(input: ObjectChangeRequest, snapshot?: unknown): Promise<RuntimeReview> {
  const targetSystem = normalizeTargetSystem(input.targetSystem);
  const databaseTarget = await findSapTransportTarget(targetSystem);
  if (!databaseTarget && !["DEV_AIX", "DEV_NC"].includes(targetSystem)) throw new Error("SAP comparison target is not configured.");
  const cwd = fileURLToPath(new URL("../../../", import.meta.url));
  const env = databaseTarget ? transportTargetEnvironment(databaseTarget) : {};
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(cwd, "scripts", "cr-transport-object-change.mjs")], {
      cwd, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true
    });
    let stdout = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("SAP object comparison timed out.")); }, 90000);
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.resume();
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("close", code => {
      clearTimeout(timer);
      try {
        if (code !== 0) throw new Error("SAP object comparison process failed.");
        resolve(JSON.parse(stdout));
      } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify({ ...input, targetSystem, snapshot }));
  });
}

export async function reviewTransportObject(input: ObjectChangeRequest): Promise<ObjectChangeReview> {
  const normalizedInput = { ...input, targetSystem: normalizeTargetSystem(input.targetSystem) };
  const snapshot = input.baseline === "snapshot" || ((!input.baseline || input.baseline === "sap") && ["TRAN", "SSFO", "TABU"].includes(input.objectType))
    ? await readSnapshot(normalizedInput) : undefined;
  const review = await executeObjectChange(normalizedInput, snapshot);
  const { currentSnapshot: _snapshot, ...publicReview } = review;
  return publicReview;
}

export async function saveReleasedObjectSnapshot(input: ObjectChangeRequest): Promise<void> {
  const review = await executeObjectChange({ ...input, baseline: "sap" });
  if (!review.currentSnapshot) return;
  await pool.query(
    `INSERT INTO cr_object_change_snapshots (target_system, trkorr, pgmid, object_type, object_name, payload)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb) ON CONFLICT DO NOTHING`,
    [normalizeTargetSystem(input.targetSystem), input.trkorr, input.pgmid, input.objectType, input.objectName, JSON.stringify(review.currentSnapshot)]
  );
}
