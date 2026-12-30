import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DocumentCoverageBadges } from "../src/client/components/projects/ProjectBadge";
import {
  DEFAULT_ISSUE_COLUMNS,
  IssueColumnMenu,
  OPTIONAL_ISSUE_COLUMNS
} from "../src/client/components/IssueColumnMenu";

test("keeps the report defaults focused on scanning with actions available", () => {
  assert.deepEqual(DEFAULT_ISSUE_COLUMNS, ["issue", "name", "modules", "abaper", "cr", "documents", "status", "completeness", "actions"]);
  assert.deepEqual(OPTIONAL_ISSUE_COLUMNS.map((column) => column.key), ["documents", "modules", "glpi", "crHelpdesk"]);
});

test("renders accessible optional column checkboxes", () => {
  const markup = renderToStaticMarkup(
    <IssueColumnMenu
      open
      visibleColumns={DEFAULT_ISSUE_COLUMNS}
      onOpenChange={() => {}}
      onToggle={() => {}}
    />
  );

  assert.match(markup, /Columns/);
  assert.match(markup, /Modules/);
  assert.match(markup, /GLPI/);
  assert.match(markup, /CR Helpdesk/);
  assert.equal((markup.match(/type="checkbox"/g) || []).length, 4);
  assert.equal((markup.match(/checked=""/g) || []).length, 2);
});

test("uses a controlled dual-pane workspace", () => {
  const app = readFileSync(new URL("../src/client/pages/App.tsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/client/styles.css", import.meta.url), "utf8");

  assert.match(app, /controlled-dual-pane/);
  assert.match(app, /issue-report-workspace/);
  assert.match(styles, /\.controlled-dual-pane\s*\{/);
  assert.match(styles, /\.issue-report-workspace\s*\{/);
});

test("provides an eligible Issue selection column and batch ZIP download action", () => {
  const app = readFileSync(new URL("../src/client/pages/App.tsx", import.meta.url), "utf8");
  assert.match(app, /Select eligible Issues/);
  assert.match(app, /Download CR Forms \(.zip\)/);
  assert.match(app, /issue\.issue_status !== "cancelled"/);
  assert.match(app, /Boolean\(issue\.primary_cr\)/);
});

test("shows document coverage per type without relying on colour alone", () => {
  const markup = renderToStaticMarkup(<DocumentCoverageBadges coverage={{ total: 2, cr_user: 2, cr_transport: 1, uat: 0 }} />);
  assert.match(markup, /CR User: archived/);
  assert.match(markup, /Trans\. 1\/2/);
  assert.match(markup, /UAT: no document yet/);
  assert.equal(renderToStaticMarkup(<DocumentCoverageBadges coverage={null} />), "-");
});
