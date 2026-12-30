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
  /** Set when the document is stored on a Project instead of a single CR. */
  project: ProjectReference | null;
  projectWide: boolean;
  /** Number of CRs this one stored file applies to. */
  crCount: number;
};

export type ProjectReference = { id: number; key: string; name: string };
export type ProjectDocument = CrDocument & { crKeys: string[] };
export type ProjectDocumentCr = { key: string; trkorr: string; issueId: number; issueKey: string; issueName: string };
export type ProjectDocuments = { rows: ProjectDocument[]; crs: ProjectDocumentCr[] };
/** "project" = every CR of the Project; otherwise the selected CR keys (SYSTEM/TRKORR). */
export type ProjectDocumentScope = "project" | string[];
/** CRs that have the document type, out of all CRs counted. */
export type DocumentCoverage = Record<CrDocumentKind, number> & { total: number };

export function projectDocumentCoverage({ rows, crs }: ProjectDocuments): DocumentCoverage {
  const covered = (kind: CrDocumentKind) => crs.filter(cr => rows.some(row => row.kind === kind && row.crKeys.includes(cr.key))).length;
  return { cr_user: covered("cr_user"), cr_transport: covered("cr_transport"), uat: covered("uat"), total: crs.length };
}

export type CrDocumentGroup<T extends CrDocument = CrDocument> = { kind: CrDocumentKind | null; label: string; documents: T[] };

/** One group per document type, including empty ones so missing documents stay visible. */
export function groupCrDocuments<T extends CrDocument>(documents: T[]): CrDocumentGroup<T>[] {
  const groups: CrDocumentGroup<T>[] = (Object.keys(CR_DOCUMENT_KINDS) as CrDocumentKind[]).map(kind => ({
    kind,
    label: CR_DOCUMENT_KINDS[kind],
    documents: documents.filter(document => document.kind === kind)
  }));
  const unassigned = documents.filter(document => !document.kind);
  return unassigned.length ? [...groups, { kind: null, label: "Type not assigned", documents: unassigned }] : groups;
}
