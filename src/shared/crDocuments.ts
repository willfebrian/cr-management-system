export const CR_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const CR_DOCUMENT_UPLOAD_MEDIA_TYPE = "application/pdf";
export const CR_DOCUMENT_KINDS = {
  cr_transport: "CR Transport",
  cr_user: "CR User"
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
