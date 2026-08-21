import type { SchemaMap, Side } from "../types";
import { prepText } from "./text";

/* Canonical field model + alias dictionary. Handles next month's export
   renaming "IssueDesc" to "Issue Description" without code changes. */

export interface CanonDef {
  key: string;
  label: string;
  aliases: string[];
  required?: boolean;
  isDate?: boolean;
}

export const ECAP_CANON: CanonDef[] = [
  { key: "issue_no", label: "Issue No", aliases: ["issueno", "issueid", "issueref", "issuereference", "issuenumber", "episodeno"] },
  { key: "issue_description", label: "Issue Description", aliases: ["issuedesc", "issuedescription", "description", "issuetext", "findingdescription", "issuedetails"], required: true },
  { key: "issue_source", label: "Issue Source", aliases: ["issuesource", "source", "sourcetype"] },
  { key: "risk_cat", label: "Risk Category", aliases: ["riskcat", "riskcategory", "risktype", "category", "primaryriskcategory"] },
  { key: "risk_rating", label: "Risk Rating", aliases: ["riskrating", "rating", "inherentrating", "inherentriskrating", "issuerating"] },
  { key: "risk_family", label: "Risk Family", aliases: ["riskfamily", "family", "riskfamilyname"] },
  { key: "issue_impact", label: "Issue Impact", aliases: ["issueimpact", "impact", "impactdescription"] },
  { key: "issue_status", label: "Issue Status", aliases: ["issuestatus", "status", "currentstatus"] },
  { key: "target_date", label: "Target Date", aliases: ["itargetdate", "targetdate", "targetcompletiondate", "remediationtargetdate", "remediationdate", "duedate"], isDate: true },
  { key: "input_date", label: "Input Date", aliases: ["inputdate", "dateidentified", "opendate", "dateopened", "creationdate", "issuedate"], isDate: true },
  { key: "initial_target_date", label: "Initial Target Date", aliases: ["initialtargetdate", "originaltargetdate"], isDate: true },
  { key: "issue_close_date", label: "Issue Close Date", aliases: ["issueclosedate", "closedate", "dateclosed", "closuredate"], isDate: true },
  { key: "bus_impact", label: "Business Impact", aliases: ["busimpact", "businessimpact", "businessimpactdescription"] },
  { key: "risk_area", label: "Risk Area", aliases: ["riskarea", "area", "businessarea", "processarea"] },
  { key: "cap_issue", label: "CAP / Action Plan", aliases: ["capissue", "cap", "actionplan", "remediationplan", "correctiveaction", "managementaction"] },
  { key: "cap_status", label: "CAP Status", aliases: ["capstatus", "actionstatus", "remediationstatus"] },
];

export const CONTROL_CANON: CanonDef[] = [
  { key: "entity_reference", label: "Entity Reference", aliases: ["entityreference", "entityref", "entityid", "entitycode"] },
  { key: "entity_description", label: "Entity Description", aliases: ["entitydescription", "entity", "entityname", "businessentity"] },
  { key: "control_reference", label: "Control Reference", aliases: ["controlreference", "controlref", "controlid", "controlcode", "rcn"] },
  { key: "control_short_description", label: "Control Short Description", aliases: ["controlshortdescription", "controldescription", "controlshortdesc", "controldesc", "controlname", "controldesign"] },
  { key: "rcn_notes", label: "RCN Notes", aliases: ["rcnnotes", "notes", "controlnotes", "rcnnote"] },
  { key: "risk_reference", label: "Risk Reference", aliases: ["riskreference", "riskref", "riskid", "riskcode", "riskno"] },
  { key: "risk_description", label: "Risk Description", aliases: ["riskdescription", "riskdesc", "risk", "riskname"], required: true },
  { key: "risk_description_long", label: "Risk Description (Long)", aliases: ["riskdescriptionlong", "risklongdescription", "riskdetail", "riskdetails", "longriskdescription", "risknarrative"] },
  { key: "last_assessment_date", label: "Last Assessment Date", aliases: ["lastassessmentdate", "lasttested", "datelastassessed", "lasttestdate"], isDate: true },
  { key: "next_assessment_date", label: "Next Assessment Date", aliases: ["nextassessmentdate", "nextreviewdate", "datenextassessment", "nexttestdate"], isDate: true },
  { key: "assessment_notes", label: "Assessment Notes", aliases: ["assessmentnotes", "testingnotes", "reviewnotes", "testresults"] },
  { key: "performance_detail", label: "Performance Detail", aliases: ["performancedetail", "performance", "controlperformance", "performancestatus", "testoutcome", "controloutcome", "performancerating"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function headerScore(headerNorm: string, aliases: string[]): number {
  if (aliases.includes(headerNorm)) return 1;
  const hPrep = prepText(headerNorm);
  let best = 0;
  for (const a of aliases) {
    const aPrep = prepText(a);
    if (!aPrep.tokens.length || !hPrep.tokens.length) continue;
    // token-set containment score, generous for short names
    let inter = 0;
    for (const t of hPrep.tokenSet) if (aPrep.tokenSet.has(t)) inter++;
    const contain = inter / Math.max(hPrep.tokenSet.size, aPrep.tokenSet.size);
    // character dice for "RiskDesc"-style truncations
    let shared = 0;
    for (const [k, v] of hPrep.bigrams) {
      const w = aPrep.bigrams.get(k);
      if (w) shared += Math.min(v, w);
    }
    let tot = 0;
    for (const v of hPrep.bigrams.values()) tot += v;
    let tot2 = 0;
    for (const v of aPrep.bigrams.values()) tot2 += v;
    const dice = tot + tot2 ? (2 * shared) / (tot + tot2) : 0;
    best = Math.max(best, contain * 0.55 + dice * 0.45);
  }
  return best;
}

/** Greedy best-first assignment; each source column used once. */
export function buildSchemaMap(columns: string[], side: Side): SchemaMap {
  const defs = side === "ecap" ? ECAP_CANON : CONTROL_CANON;
  const normed = columns.map((c) => ({ col: c, n: norm(c) }));
  const used = new Set<string>();

  const scored: { def: CanonDef; col: string | null; conf: number }[] = [];
  for (const def of defs) {
    let bestCol: string | null = null;
    let bestScore = 0;
    for (const { col, n } of normed) {
      if (used.has(col)) continue;
      const s = headerScore(n, def.aliases);
      if (s > bestScore) {
        bestScore = s;
        bestCol = col;
      }
    }
    scored.push({ def, col: bestScore >= 0.55 ? bestCol : null, conf: bestScore });
    if (bestCol && bestScore >= 0.55) used.add(bestCol);
  }

  const map: SchemaMap = {};
  for (const { def, col, conf } of scored) {
    const confidence = col == null ? 0 : conf >= 1 ? 100 : Math.round(55 + conf * 45);
    map[def.key] = {
      canon: def.key,
      label: def.label,
      column: col,
      confidence,
      needsReview: col != null && conf < 0.92,
      required: !!def.required,
    };
  }
  return map;
}

export function canonDefs(side: Side): CanonDef[] {
  return side === "ecap" ? ECAP_CANON : CONTROL_CANON;
}

export function fieldStr(row: Record<string, unknown>, col: string | null): string {
  if (!col) return "";
  const v = row[col];
  if (v == null) return "";
  const s = String(v).trim();
  return s === "null" || s === "undefined" ? "" : s;
}

export function validationProblems(
  ecapMap: SchemaMap,
  controlMap: SchemaMap,
  dateField: string,
  statusField: string
): string[] {
  const problems: string[] = [];
  if (!ecapMap.issue_description?.column) problems.push("ECAP: no Issue Description column mapped");
  const sf = ecapMap[statusField];
  if (!sf?.column) problems.push(`ECAP: status field “${sf?.label ?? statusField}” has no column mapped`);
  const df = ecapMap[dateField];
  if (!df?.column) problems.push(`ECAP: date field “${df?.label ?? dateField}” has no column mapped`);
  if (!controlMap.risk_description?.column) problems.push("Control Testing: no Risk Description column mapped");
  return problems;
}
