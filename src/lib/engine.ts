import type {
  Bucket, Candidate, ComponentScores, ExcludedRow, ReconConfig, ReconRow, RunProgress, SchemaMap,
} from "../types";
import { joinPrep, prepText, simMax, simText, type Prep } from "./text";
import { fmtDate, parseDateValue } from "./dates";
import { canonDefs, fieldStr } from "./schema";

export const ALGO_VERSION = "weighted-fuzzy v1.3 (token-dice + lexical bridges)";

/* Component weights follow the reconciliation model:
   desc 45 / category 20 / impact 15 / area 10 / control-context 10 */
const W = { desc: 0.45, cat: 0.2, impact: 0.15, area: 0.1, ctrl: 0.1 };

interface ControlPrep {
  idx: number;
  row: Record<string, unknown>;
  riskRef: string;
  riskDesc: Prep;
  riskDescLong: Prep;
  controlRef: string;
  controlDesc: Prep;
  rcnNotes: Prep;
  entityRef: string;
  entity: Prep;
  performance: string;
  nextAssessment: string;
  unsat: boolean;
  combined: Prep;
}

interface EcapPrep {
  row: Record<string, unknown>;
  fields: Record<string, string>;
  issueNo: string;
  issueDesc: Prep;
  cat: Prep;
  impact: Prep;
  area: Prep;
  combined: Prep;
  dateVal: Date | null;
  dateRaw: string;
  dateNote: string | null;
  status: string;
  rating: string;
}

export interface FilteredPopulation {
  inScope: EcapPrep[];
  excluded: ExcludedRow[];
  closed: number;
  afterCutoff: number;
}

const str = (v: unknown) => (v == null ? "" : String(v).trim());

export function preparePopulation(
  rows: Record<string, unknown>[],
  map: SchemaMap,
  cfg: ReconConfig
): FilteredPopulation {
  const cutoff = parseDateValue(cfg.cutoff);
  const closedVals = cfg.closedValues
    .split(/[;,/]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const colOf = (k: string) => map[k]?.column ?? null;
  const inScope: EcapPrep[] = [];
  const excluded: ExcludedRow[] = [];
  let closed = 0;
  let afterCutoff = 0;

  rows.forEach((row, i) => {
    const fields: Record<string, string> = {};
    for (const d of canonDefs("ecap")) fields[d.key] = fieldStr(row, colOf(d.key));

    const issueNo = fields.issue_no || `ROW-${i + 1}`;
    const status = fields[cfg.statusField] ?? "";
    const isClosed = closedVals.includes(status.toLowerCase());
    const dateRaw = fields[cfg.dateField] ?? "";
    const dateVal = parseDateValue(dateRaw);
    const dateDisplay = fmtDate(dateVal);

    const base = { id: `ec-${i}`, issueNo, rating: fields.risk_rating || "—", status: status || "—", dateDisplay, fields, ecap: row };

    if (!status) {
      excluded.push({ ...base, reason: "no-status" });
      return;
    }
    if (isClosed) {
      closed++;
      excluded.push({ ...base, reason: "closed" });
      return;
    }
    if (cutoff && dateVal && dateVal >= cutoff) {
      afterCutoff++;
      excluded.push({ ...base, reason: "after-cutoff" });
      return;
    }
    // open AND (date < cutoff OR date unavailable -> included, flagged)
    const dateNote = !dateVal ? "No valid date — included for review" : null;

    const issueDesc = prepText(fields.issue_description);
    const cat = joinPrep([prepText(fields.risk_cat), prepText(fields.risk_family)]);
    const impact = joinPrep([prepText(fields.issue_impact), prepText(fields.bus_impact)]);
    const area = prepText(fields.risk_area);
    const combined = joinPrep([issueDesc, cat, impact, area, prepText(fields.cap_issue)]);

    inScope.push({
      row, fields, issueNo, issueDesc, cat, impact, area, combined,
      dateVal, dateRaw, dateNote, status, rating: base.rating,
    });
  });

  return { inScope, excluded, closed, afterCutoff };
}

function prepareControls(rows: Record<string, unknown>[], map: SchemaMap): ControlPrep[] {
  const colOf = (k: string) => map[k]?.column ?? null;
  return rows.map((row, idx) => {
    const f = (k: string) => fieldStr(row, colOf(k));
    const riskDesc = prepText(f("risk_description"));
    const riskDescLong = prepText(f("risk_description_long"));
    const controlDesc = prepText(f("control_short_description"));
    const rcnNotes = prepText(f("rcn_notes"));
    const entity = prepText(f("entity_description"));
    const performance = f("performance_detail");
    const unsat = /unsatisfactor|failed|ineffective|not effective/i.test(performance);
    const combined = joinPrep([riskDesc, riskDescLong, controlDesc, rcnNotes, entity]);
    return {
      idx, row,
      riskRef: f("risk_reference") || `RISK-${idx + 1}`,
      riskDesc, riskDescLong,
      controlRef: f("control_reference") || "—",
      controlDesc, rcnNotes,
      entityRef: f("entity_reference") || "—",
      entity, performance,
      nextAssessment: f("next_assessment_date"),
      unsat, combined,
    };
  });
}

function scorePair(e: EcapPrep, c: ControlPrep): { score: number; components: ComponentScores } {
  const components: ComponentScores = { desc: null, cat: null, impact: null, area: null, ctrl: null };

  components.desc = simMax(e.issueDesc, [c.riskDesc, c.riskDescLong]);
  components.cat = e.cat.tokens.length ? simText(e.cat, joinPrep([c.riskDesc, c.riskDescLong])) : null;
  components.impact = e.impact.tokens.length ? simText(e.impact, c.riskDescLong.tokens.length ? c.riskDescLong : c.riskDesc) : null;
  components.area = e.area.tokens.length ? simText(e.area, joinPrep([c.entity, c.controlDesc])) : null;
  components.ctrl = simText(joinPrep([c.controlDesc, c.rcnNotes]), e.issueDesc);

  let acc = 0;
  let wacc = 0;
  (Object.keys(W) as (keyof typeof W)[]).forEach((k) => {
    const v = components[k];
    if (v != null) {
      acc += W[k] * v;
      wacc += W[k];
    }
  });
  const score = wacc > 0 ? Math.round(acc / wacc) : 0;
  return { score, components };
}

function toCandidate(c: ControlPrep, score: number, components: ComponentScores): Candidate {
  return {
    riskRef: c.riskRef,
    riskDesc: c.riskDesc.text,
    riskDescLong: c.riskDescLong.text,
    controlRef: c.controlRef,
    controlDesc: c.controlDesc.text,
    entity: c.entity.text,
    entityRef: c.entityRef,
    performance: c.performance,
    nextAssessment: c.nextAssessment,
    score, components, unsat: c.unsat,
  };
}

export function classify(score: number, cfg: ReconConfig): Bucket {
  if (score >= cfg.high) return "high";
  if (score >= cfg.medium) return "medium";
  if (score >= cfg.low) return "low";
  return "gap";
}

export async function runMatching(
  population: FilteredPopulation,
  controlRows: Record<string, unknown>[],
  controlMap: SchemaMap,
  cfg: ReconConfig,
  onProgress: (p: RunProgress) => void
): Promise<ReconRow[]> {
  const controls = prepareControls(controlRows, controlMap);

  // Inverted index over control tokens for candidate pre-filtering.
  const postings = new Map<string, number[]>();
  controls.forEach((c, ci) => {
    for (const t of c.combined.tokenSet) {
      let arr = postings.get(t);
      if (!arr) {
        arr = [];
        postings.set(t, arr);
      }
      arr.push(ci);
    }
  });
  const maxDf = Math.max(8, Math.floor(controls.length * 0.45));

  const rows: ReconRow[] = [];
  const total = population.inScope.length;
  onProgress({ done: 0, total });

  const CHUNK = 4;
  for (let start = 0; start < total; start += CHUNK) {
    const end = Math.min(total, start + CHUNK);
    for (let i = start; i < end; i++) {
      const e = population.inScope[i];

      // Candidate set: union of posting lists (skip overly common tokens).
      const candSet = new Set<number>();
      for (const t of e.combined.tokenSet) {
        const list = postings.get(t);
        if (!list || list.length > maxDf) continue;
        for (const ci of list) candSet.add(ci);
      }
      let candidateIdxs: number[];
      if (candSet.size === 0) {
        candidateIdxs = controls.map((_, ci) => ci); // fallback: full scan
      } else {
        candidateIdxs = Array.from(candSet);
      }

      const scored: { c: ControlPrep; score: number; components: ComponentScores }[] = [];
      for (const ci of candidateIdxs) {
        const c = controls[ci];
        const r = scorePair(e, c);
        scored.push({ c, ...r });
      }
      scored.sort((a, b) => b.score - a.score);
      const top = scored.slice(0, 5);

      const bestScore = top.length ? top[0].score : 0;
      const verdict = classify(bestScore, cfg);
      const components = top.length ? top[0].components : { desc: null, cat: null, impact: null, area: null, ctrl: null };
      const unsatFlag = top.slice(0, 3).some((t) => t.c.unsat);

      rows.push({
        id: `r-${i}`,
        issueNo: e.issueNo,
        rating: e.rating,
        status: e.status,
        dateDisplay: e.dateVal ? fmtDate(e.dateVal) : "—",
        dateNote: e.dateNote,
        ecap: e.row,
        fields: e.fields,
        score: bestScore,
        verdict,
        components,
        candidates: top.map((t) => toCandidate(t.c, t.score, t.components)),
        unsatFlag,
        override: null,
      });
    }
    onProgress({ done: end, total });
    // Yield to the UI thread so the progress bar stays alive.
    await new Promise((r) => setTimeout(r, 0));
  }
  return rows;
}
