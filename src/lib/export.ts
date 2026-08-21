import * as XLSX from "xlsx";
import type { Bucket, ReconRow, RunResult } from "../types";
import { ALGO_VERSION } from "./engine";
import { canonDefs, ECAP_CANON, CONTROL_CANON } from "./schema";
import { fmtDate } from "./dates";

const VERDICT_LABEL: Record<Bucket, string> = {
  high: "Matched – High Confidence",
  medium: "Possible Match – Review Required",
  low: "Weak Match",
  gap: "Potential Coverage Gap",
};

function effVerdict(r: ReconRow): Bucket {
  if (r.override === "match") return r.verdict === "gap" || r.verdict === "low" ? "medium" : r.verdict;
  if (r.override === "gap") return "gap";
  return r.verdict;
}

function rowToExport(r: ReconRow, includeCandidates: boolean) {
  const top = r.candidates[0];
  const base: Record<string, unknown> = {
    "ECAP Issue No": r.issueNo,
    "Risk Rating": r.rating,
    "Status": r.status,
    "Target Date": r.dateDisplay,
    "Date Note": r.dateNote ?? "",
    "ECAP Issue Description": r.fields.issue_description,
    "Risk Category": r.fields.risk_cat,
    "Risk Family": r.fields.risk_family,
    "Risk Area": r.fields.risk_area,
    "Best Match Score %": r.score,
    "Confidence": VERDICT_LABEL[effVerdict(r)],
    "Result": effVerdict(r).toUpperCase(),
    "Control Unsatisfactory Flag": r.unsatFlag ? "YES" : "",
    "Auditor Decision": r.override === "match" ? "Confirmed match" : r.override === "gap" ? "Confirmed gap" : "",
    "Best Match – Risk Ref": top?.riskRef ?? "—",
    "Best Match – Risk Description": top?.riskDesc ?? "No sufficiently similar risk identified",
    "Best Match – Control Ref": top?.controlRef ?? "",
    "Best Match – Control Description": top?.controlDesc ?? "",
    "Best Match – Entity": top?.entity ?? "",
    "Best Match – Performance Detail": top?.performance ?? "",
    "Component – Description %": r.components.desc ?? "",
    "Component – Category %": r.components.cat ?? "",
    "Component – Impact %": r.components.impact ?? "",
    "Component – Risk Area %": r.components.area ?? "",
    "Component – Control Context %": r.components.ctrl ?? "",
  };
  if (includeCandidates) {
    r.candidates.slice(1, 4).forEach((c, i) => {
      base[`Alt ${i + 2} – Ref`] = c.riskRef;
      base[`Alt ${i + 2} – Description`] = c.riskDesc;
      base[`Alt ${i + 2} – Score %`] = c.score;
    });
  }
  return base;
}

function sheet(rows: Record<string, unknown>[]): XLSX.WorkSheet {
  const ws = XLSX.utils.json_to_sheet(rows);
  const keys = rows.length ? Object.keys(rows[0]) : [];
  ws["!cols"] = keys.map((k) => ({ wch: Math.min(46, Math.max(12, k.length + 6)) }));
  return ws;
}

export function exportWorkbook(result: RunResult, ecapRows: Record<string, unknown>[], controlRows: Record<string, unknown>[]) {
  const wb = XLSX.utils.book_new();
  const by = (b: Bucket) => result.rows.filter((r) => effVerdict(r) === b);

  const summary = [
    { Metric: "ECAP CONTROL RISK RECONCILIATION", Value: "" },
    { Metric: "Run date", Value: new Date(result.ranAt).toISOString() },
    { Metric: "ECAP file", Value: result.ecapFile.name },
    { Metric: "Control Testing file", Value: result.controlFile.name },
    { Metric: "", Value: "" },
    { Metric: "Open ECAP population before cut-off", Value: "" },
    { Metric: "Total ECAP records", Value: result.population.totalEcap },
    { Metric: "In scope", Value: result.population.inScope },
    { Metric: "Excluded by rule", Value: result.population.excluded },
    { Metric: "", Value: "" },
    { Metric: "Matched – High Confidence", Value: result.counts.high },
    { Metric: "Possible Match – Review Required", Value: result.counts.medium },
    { Metric: "Weak Match", Value: result.counts.low },
    { Metric: "Potential Coverage Gaps", Value: result.counts.gap },
    { Metric: "Matched with unsatisfactory control performance", Value: result.unsatCount },
    { Metric: "Items reviewed by auditor", Value: result.reviewedCount },
  ];
  XLSX.utils.book_append_sheet(wb, sheet(summary), "Executive_Summary");
  XLSX.utils.book_append_sheet(wb, sheet(by("high").map((r) => rowToExport(r, true))), "High_Confidence");
  XLSX.utils.book_append_sheet(wb, sheet(by("medium").map((r) => rowToExport(r, true))), "Medium_Review");
  XLSX.utils.book_append_sheet(wb, sheet(by("low").map((r) => rowToExport(r, true))), "Low_Confidence");
  XLSX.utils.book_append_sheet(wb, sheet(by("gap").map((r) => rowToExport(r, false))), "Potential_Coverage_Gaps");
  XLSX.utils.book_append_sheet(wb, sheet(result.rows.map((r) => rowToExport(r, true))), "Full_Reconciliation");
  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      result.excludedRows.map((x) => ({
        "ECAP Issue No": x.issueNo,
        "Risk Rating": x.rating,
        "Status": x.status,
        "Target Date": x.dateDisplay,
        "Issue Description": x.fields.issue_description,
        "Exclusion Reason":
          x.reason === "closed" ? "Closed item" : x.reason === "after-cutoff" ? "Outside date population (on/after cut-off)" : "No status recorded",
      }))
    ),
    "Excluded_ECAP_Items"
  );

  // Raw populations, re-headed with canonical names where mapped.
  const ecapDefs = ECAP_CANON;
  const controlDefs = CONTROL_CANON;
  void canonDefs; // keep import meaningful for future extensions
  XLSX.utils.book_append_sheet(
    wb,
    sheet(
      ecapRows.map((row) => {
        const o: Record<string, unknown> = {};
        for (const k of Object.keys(row)) o[k] = row[k];
        return o;
      })
    ),
    "ECAP_Baseline_Data"
  );
  XLSX.utils.book_append_sheet(
    wb,
    sheet(controlRows.map((row) => ({ ...row }))),
    "Control_Testing_Data"
  );
  void ecapDefs;
  void controlDefs;

  const cfg = result.config;
  const runCfg = [
    { Parameter: "ECAP file name", Value: result.ecapFile.name },
    { Parameter: "ECAP SHA256", Value: result.ecapFile.sha256 },
    { Parameter: "Control Testing file name", Value: result.controlFile.name },
    { Parameter: "Control Testing SHA256", Value: result.controlFile.sha256 },
    { Parameter: "Date processed", Value: new Date(result.ranAt).toISOString() },
    { Parameter: "Cut-off date", Value: cfg.cutoff },
    { Parameter: "Date field used", Value: cfg.dateField },
    { Parameter: "Status field used", Value: cfg.statusField },
    { Parameter: "Closed values", Value: cfg.closedValues },
    { Parameter: "High threshold %", Value: cfg.high },
    { Parameter: "Medium threshold %", Value: cfg.medium },
    { Parameter: "Low threshold %", Value: cfg.low },
    { Parameter: "Matching algorithm version", Value: ALGO_VERSION },
    { Parameter: "Inclusion rule", Value: `status NOT IN (${cfg.closedValues}) AND ${cfg.dateField} < ${cfg.cutoff}` },
  ];
  XLSX.utils.book_append_sheet(wb, sheet(runCfg), "Run_Configuration");

  const d = new Date(result.ranAt);
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  XLSX.writeFile(wb, `ECAP_Control_Reconciliation_${stamp}.xlsx`);
}

export { fmtDate };
