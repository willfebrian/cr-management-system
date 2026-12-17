export type DocxTemplateKind = "single" | "project" | "user";
export interface DocxTemplateVersion {
  id: number; kind: DocxTemplateKind; version: number; filename: string;
  effectiveFrom: string | null; coverageUntil: string | null;
  enabled: boolean; deletedAt: string | null; notes: string;
  uploadedBy: string; uploadedAt: string; updatedAt: string; savedCount: number; sizeBytes: number;
}
export interface DocxTemplateUsage {
  entityId: number; label: string; sourceCreatedAt: string; generatedAt: string;
}
