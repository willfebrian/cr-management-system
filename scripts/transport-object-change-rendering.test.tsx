import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReleaseResultsPanel } from "../src/client/components/crTransport/CrTransportRelease";
import { ObjectChangeReview } from "../src/client/components/crTransport/ObjectChangeReview";
import type { ReleaseObjectResult, ReleaseResult } from "../src/client/api/transportReleaseApi";

const object: ReleaseObjectResult = { trkorr: "TRDK900002", pgmid: "R3TR", objectType: "SSFO", objectName: "ZFORM", status: "PASS", message: "Ready", sequence: 1, statusSource: "SAP" };
const result: ReleaseResult = { ok: true, message: "TEST_RUN_OK", mode: "TEST_RUN", trkorr: "TRDK900001", targetSystem: "DEV_AIX", targetServer: "SAP_DEV_AIX", hasErrors: false, hasWarnings: false, tasks: [{ trkorr: object.trkorr, trfunction: "S", description: "Test", message: "Ready", status: "PASS", sequence: 1, objects: [object] }] };

test("shows one transport object list with a Changes column only during Test Run", () => {
  const html = renderToStaticMarkup(<ReleaseResultsPanel title="Test Run Result" result={result} />);
  assert.match(html, /<th>Changes<\/th>/);
  assert.match(html, /Review changes for ZFORM/);
  assert.doesNotMatch(html, /Other object examples/i);
  const release = renderToStaticMarkup(<ReleaseResultsPanel title="Release Result" result={{ ...result, mode: "RELEASE" }} />);
  assert.doesNotMatch(release, /<th>Changes<\/th>/);
});

test("shows the Smart Form tree and baseline state inside the shared review panel", () => {
  const html = renderToStaticMarkup(<ObjectChangeReview object={object} baseline="sap" onBaselineChange={() => {}} onClose={() => {}} onRetry={() => {}}
    review={{ kind: "form", baseline: "sap", status: "baseline_unavailable", summary: "Baseline unavailable", after: { label: "Active development version", system: "DEV_AIX" }, properties: [{ section: "SMARTFORM / FIRST / MAIN / TITLE", property: "Text", before: null, after: "New title" }] }} />);
  assert.match(html, /Object Change Review/);
  assert.match(html, /Form structure comparison/);
  assert.match(html, /Baseline unavailable/);
  assert.match(html, /Form structure/);
  assert.match(html, /Previous release snapshot/);
  assert.match(html, /New title/);
});

test("new objects display an empty previous version and added properties", () => {
  const html = renderToStaticMarkup(<ObjectChangeReview object={object} baseline="sap" onBaselineChange={() => {}} onClose={() => {}} onRetry={() => {}}
    review={{ kind: "properties", baseline: "sap", status: "new", summary: "New Object", after: { label: "Active development version", system: "DEV_AIX", version: "99998" }, properties: [{ section: "DD03V_TAB · SHIFT", property: "Length", before: null, after: "10" }] }} />);
  assert.match(html, /New Object/);
  assert.match(html, /Object did not have a previous version/);
  assert.match(html, /cr-object-property-after/);
});
