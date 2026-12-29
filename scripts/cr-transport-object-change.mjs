import "dotenv/config";
import { createObjectChangeReader, readObjectChange } from "../mcp/sap/transport-object-change.mjs";

let input = "";
for await (const chunk of process.stdin) input += chunk;
try {
  const request = JSON.parse(input);
  const reader = createObjectChangeReader(request.targetSystem);
  const result = await readObjectChange(reader, request, request.snapshot);
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  // Never return connection credentials or native RFC diagnostics to the browser.
  const code = error.key || error.code || "OBJECT_CHANGE_FAILED";
  const safeMessage = /^(The task does not belong|The object is not listed|Invalid SAP object identifier|Invalid SAP transport number|The changed source region is too large)/.test(error.message || "") ? error.message : `SAP object comparison failed (${code}).`;
  process.stdout.write(JSON.stringify({ status: "error", kind: "properties", baseline: "sap", summary: "Comparison failed", message: safeMessage }));
}
