// Append new kinds: the position is also the advisory-lock key on the server.
export const DOCX_TEMPLATE_KINDS = ["single", "project", "user", "uat"] as const;
export type DocxTemplateKind = (typeof DOCX_TEMPLATE_KINDS)[number];
export interface DocxTemplateVersion {
  id: number; kind: DocxTemplateKind; version: number; filename: string;
  effectiveFrom: string | null; coverageUntil: string | null;
  enabled: boolean; deletedAt: string | null; notes: string;
  uploadedBy: string; uploadedAt: string; updatedAt: string; savedCount: number; sizeBytes: number;
}
export interface DocxTemplateUsage {
  entityId: number; label: string; sourceCreatedAt: string; generatedAt: string;
}
