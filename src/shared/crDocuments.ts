export const CR_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const CR_DOCUMENT_UPLOAD_MEDIA_TYPE = "application/pdf";
export const CR_DOCUMENT_KINDS = {
  cr_user: "CR User",
  cr_transport: "CR Transport",
  uat: "UAT"
} as const;
export type CrDocumentKind = keyof typeof CR_DOCUMENT_KINDS;

export type CrDocument = {
  id: string;
  kind: CrDocumentKind | null;
  filename: string;
  mediaType: typeof CR_DOCUMENT_UPLOAD_MEDIA_TYPE | "image/jpeg" | "image/png";
  sizeBytes: number;
  uploadedBy: string;
  createdAt: string;
};

export type CrDocumentGroup = { kind: CrDocumentKind | null; label: string; documents: CrDocument[] };

/** One group per document type, including empty ones so missing documents stay visible. */
export function groupCrDocuments(documents: CrDocument[]): CrDocumentGroup[] {
  const groups: CrDocumentGroup[] = (Object.keys(CR_DOCUMENT_KINDS) as CrDocumentKind[]).map(kind => ({
    kind,
    label: CR_DOCUMENT_KINDS[kind],
    documents: documents.filter(document => document.kind === kind)
  }));
  const unassigned = documents.filter(document => !document.kind);
  return unassigned.length ? [...groups, { kind: null, label: "Type not assigned", documents: unassigned }] : groups;
}
