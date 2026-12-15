import { Router } from "express";
import { requirePermission } from "../auth/middleware.js";
import { pool } from "../db/pool.js";
import { mergeMaskedMcpEmailConfig } from "../services/mcpEmailConfig.js";
import { McpEmailError } from "../services/mcpEmailService.js";
import { searchOutlookEmails, testConfiguredMcpEmail } from "../services/outlookService.js";

export type OutlookRoutesDependencies = {
  searchOutlookEmails?: typeof searchOutlookEmails;
  testConfiguredMcpEmail?: typeof testConfiguredMcpEmail;
  query?: (sql: string) => Promise<{ rows: Array<{ setting_value: string }> }>;
};

export function createOutlookRoutes(deps: OutlookRoutesDependencies = {}) {
  const router = Router();
  const searchEmailsFn = deps.searchOutlookEmails ?? searchOutlookEmails;
  const testConnectionFn = deps.testConfiguredMcpEmail ?? testConfiguredMcpEmail;
  const queryFn = deps.query ?? ((sql: string) => pool.query<{ setting_value: string }>(sql));

  router.get("/search-email", requirePermission("issue.view"), async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const q = String(req.query.q || "");
      const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : undefined;
      const maxChars = req.query.maxChars ? parseInt(String(req.query.maxChars), 10) : undefined;
      const mailboxParam = req.query.mailbox ? String(req.query.mailbox).toLowerCase() : undefined;
      const mailbox = mailboxParam === "corporate" || mailboxParam === "personal" ? mailboxParam : undefined;
      const results = await searchEmailsFn(q, limit, maxChars, mailbox, req.authToken);
      res.json({ rows: results });
    } catch (error) {
      if (error instanceof McpEmailError) {
        return res.status(error.status).json({
          ok: false,
          code: error.code,
          retryable: error.retryable,
          message: error.message
        });
      }
      next(error);
    }
  });

  router.post("/test-mcp-connection", requirePermission("settings.general"), async (req, res, next) => {
    try {
      const configJson = String(req.body?.configJson || "");
      const stored = await queryFn(
        `SELECT setting_value FROM app_settings WHERE setting_key = 'outlook_mcp_config' LIMIT 1`
      );
      const resolvedConfig = mergeMaskedMcpEmailConfig(configJson, stored.rows[0]?.setting_value);
      res.json(await testConnectionFn(resolvedConfig, fetch, { sessionToken: req.authToken }));
    } catch (error) {
      if (error instanceof McpEmailError) {
        return res.status(error.status).json({
          ok: false,
          code: error.code,
          retryable: error.retryable,
          message: error.message
        });
      }
      next(error);
    }
  });

  return router;
}

export const outlookRoutes = createOutlookRoutes();
