export type ObjectChangeBaseline = "sap" | "snapshot" | "QA" | "PRD";

export type ObjectChangeVersion = {
  label: string;
  system: string;
  version?: string;
  transport?: string;
  date?: string;
};

export type ObjectChangeLine = {
  kind: "context" | "added" | "removed";
  before?: number;
  after?: number;
  text: string;
};

export type ObjectChangeProperty = {
  section: string;
  property: string;
  before: string | null;
  after: string | null;
  nodeType?: string;
  nodeCaption?: string;
};

export type ObjectChangeReview = {
  status: "new" | "changed" | "unchanged" | "baseline_unavailable" | "unsupported" | "error";
  kind: "source" | "properties" | "form" | "customizing";
  baseline: ObjectChangeBaseline;
  before?: ObjectChangeVersion;
  after?: ObjectChangeVersion;
  summary: string;
  message?: string;
  added?: number;
  removed?: number;
  lines?: ObjectChangeLine[];
  properties?: ObjectChangeProperty[];
};

export type ObjectChangeRequest = {
  trkorr: string;
  targetSystem: string;
  task: string;
  pgmid: string;
  objectType: string;
  objectName: string;
  baseline?: ObjectChangeBaseline;
};
