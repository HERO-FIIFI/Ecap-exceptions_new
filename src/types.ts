export type Side = "ecap" | "control";

export interface DatasetFile {
  name: string;
  sha256: string;
  rows: Record<string, unknown>[];
  columns: string[];
  loadedAt: number;
}

export type CanonKey = string;

export interface MappingEntry {
  canon: string;
  label: string;
  column: string | null;
  confidence: number; // 0-100
  needsReview: boolean;
  required: boolean;
}

export type SchemaMap = Record<string, MappingEntry>;

export interface ReconConfig {
  statusField: string; // canon key
  closedValues: string; // comma separated
  dateField: string; // canon key
  cutoff: string; // yyyy-mm-dd
  high: number;
  medium: number;
  low: number;
}

export type Bucket = "high" | "medium" | "low" | "gap";
export type Verdict = Bucket | "excluded";
export type Override = "match" | "gap" | null;

export interface Candidate {
  riskRef: string;
  riskDesc: string;
  riskDescLong: string;
  controlRef: string;
  controlDesc: string;
  entity: string;
  entityRef: string;
  performance: string;
  nextAssessment: string;
  score: number;
  components: ComponentScores;
  unsat: boolean;
}

export interface ComponentScores {
  desc: number | null;
  cat: number | null;
  impact: number | null;
  area: number | null;
  ctrl: number | null;
}

export interface ReconRow {
  id: string;
  issueNo: string;
  rating: string;
  status: string;
  dateDisplay: string;
  dateNote: string | null;
  ecap: Record<string, unknown>; // full original row
  fields: Record<string, string>; // canonical field -> string value
  score: number;
  verdict: Bucket;
  components: ComponentScores;
  candidates: Candidate[];
  unsatFlag: boolean;
  override: Override;
}

export interface ExcludedRow {
  id: string;
  issueNo: string;
  rating: string;
  status: string;
  dateDisplay: string;
  reason: "closed" | "after-cutoff" | "no-status";
  fields: Record<string, string>;
  ecap: Record<string, unknown>;
}

export interface RunProgress {
  done: number;
  total: number;
}

export interface RunResult {
  ranAt: number;
  tookMs: number;
  population: {
    totalEcap: number;
    inScope: number;
    excluded: number;
    closed: number;
    afterCutoff: number;
  };
  counts: Record<Bucket, number>;
  unsatCount: number;
  reviewedCount: number;
  rows: ReconRow[];
  excludedRows: ExcludedRow[];
  config: ReconConfig;
  ecapFile: { name: string; sha256: string };
  controlFile: { name: string; sha256: string };
}

export interface ToastMsg {
  id: number;
  kind: "success" | "error" | "info" | "warn";
  text: string;
}
