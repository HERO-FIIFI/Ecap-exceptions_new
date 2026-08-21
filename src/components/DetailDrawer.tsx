import { useEffect, useState } from "react";
import type { ReconRow, Override } from "../types";
import { BUCKET_META, bucketOf, Pill, RatingPill, ScoreBar } from "./ui";
import { IconCheck, IconFlag, IconShield, IconWarn, IconX } from "./Icons";

const COMPONENT_LABELS: { key: keyof ReconRow["components"]; label: string; weight: string }[] = [
  { key: "desc", label: "Issue ↔ Risk description", weight: "45%" },
  { key: "cat", label: "Category / family ↔ risk text", weight: "20%" },
  { key: "impact", label: "Impact ↔ long risk narrative", weight: "15%" },
  { key: "area", label: "Risk area ↔ entity / control", weight: "10%" },
  { key: "ctrl", label: "Control context ↔ issue", weight: "10%" },
];

export function DetailDrawer({
  row, onClose, onOverride,
}: {
  row: ReconRow | null;
  onClose: () => void;
  onOverride: (id: string, o: Override) => void;
}) {
  const [sel, setSel] = useState(0);
  useEffect(() => {
    setSel(0);
  }, [row?.id]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  if (!row) return null;
  const b = bucketOf(row.verdict, row.override);
  const meta = BUCKET_META[b];
  const cand = row.candidates[sel];

  const ecapFields: [string, string][] = [
    ["Issue No", row.fields.issue_no],
    ["Status", row.fields.issue_status],
    ["Risk Rating", row.fields.risk_rating],
    ["Target Date", row.dateDisplay],
    ["Input Date", row.fields.input_date],
    ["Issue Source", row.fields.issue_source],
    ["Risk Category", row.fields.risk_cat],
    ["Risk Family", row.fields.risk_family],
    ["Risk Area", row.fields.risk_area],
    ["Issue Impact", row.fields.issue_impact],
    ["Business Impact", row.fields.bus_impact],
    ["CAP / Action", row.fields.cap_issue],
    ["CAP Status", row.fields.cap_status],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 bg-bg0/55" onClick={onClose} />
      <aside className="anim-slidein absolute bottom-0 right-0 top-0 flex w-full max-w-[600px] flex-col border-l border-line2 bg-bg1 shadow-[-24px_0_60px_rgba(0,0,0,0.5)]">
        {/* header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-[14px] font-semibold text-ink">{row.issueNo}</h2>
              <RatingPill rating={row.rating} />
              <Pill color={meta.color} bg={meta.bg}>{meta.label}</Pill>
              {row.override && <Pill color="var(--color-acc2)" bg="rgba(91,168,245,0.12)">auditor reviewed</Pill>}
            </div>
            <p className="mt-1 text-[11.5px] text-dim">
              {row.fields.risk_area && <span className="text-mut">{row.fields.risk_area}</span>}
              {row.fields.risk_area && " · "}target {row.dateDisplay}
              {row.dateNote && <span className="ml-1.5 text-med">⚠ {row.dateNote}</span>}
            </p>
          </div>
          <button onClick={onClose} className="rounded-md border border-line p-1.5 text-dim transition-colors hover:border-line2 hover:text-ink" aria-label="Close panel">
            <IconX size={15} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {/* ECAP record */}
          <section>
            <SectionTitle>ECAP exception record</SectionTitle>
            <p className="rounded-lg border border-line bg-bg2/70 px-3.5 py-3 text-[13px] leading-relaxed text-ink">
              {row.fields.issue_description}
            </p>
            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-line bg-bg1 px-3.5 py-3 sm:grid-cols-3">
              {ecapFields.slice(1).map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wider text-dim">{k}</div>
                  <div className="truncate text-[12px] text-mut" title={v}>{v}</div>
                </div>
              ))}
            </div>
          </section>

          {/* score breakdown */}
          <section className="mt-5">
            <SectionTitle>
              Match evidence — weighted score{" "}
              <span className="font-mono text-[13px] font-bold" style={{ color: meta.color }}>{row.score}%</span>
            </SectionTitle>
            {row.candidates.length === 0 ? (
              <p className="text-[12.5px] italic text-gap">No candidate risks found in the Control Testing population.</p>
            ) : (
              <div className="space-y-2">
                {COMPONENT_LABELS.map((c, i) => {
                  const v = (cand?.components ?? row.components)[c.key];
                  const color = v == null ? "var(--color-dim)" : v >= 70 ? "var(--color-hi)" : v >= 45 ? "var(--color-med)" : "var(--color-low)";
                  return (
                    <div key={c.key} className="anim-rise flex items-center gap-3" style={{ animationDelay: `${i * 40}ms` }}>
                      <span className="w-[210px] shrink-0 text-[11.5px] text-mut">{c.label}</span>
                      <span className="w-9 shrink-0 text-right font-mono text-[10px] text-dim">{c.weight}</span>
                      <div className="flex-1">{v == null ? <div className="h-[5px] rounded-full bg-bg3" /> : <ScoreBar score={v} color={color} />}</div>
                      <span className="w-10 shrink-0 text-right font-mono text-[11.5px]" style={{ color }}>{v == null ? "n/a" : `${v}%`}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
              Weights follow the reconciliation model (45 / 20 / 15 / 10 / 10). Components with no usable source text are excluded and their
              weight redistributed across the remaining evidence.
            </p>
          </section>

          {/* candidates */}
          <section className="mt-5">
            <SectionTitle>Candidate Control Testing risks ({row.candidates.length})</SectionTitle>
            <div className="space-y-2">
              {row.candidates.map((c, i) => {
                const active = sel === i;
                const color = c.score >= 85 ? "var(--color-hi)" : c.score >= 70 ? "var(--color-med)" : c.score >= 55 ? "var(--color-low)" : "var(--color-gap)";
                return (
                  <button
                    key={c.riskRef + i}
                    onClick={() => setSel(i)}
                    className={`w-full rounded-lg border px-3.5 py-3 text-left transition-all duration-150 ${
                      active ? "border-acc/60 bg-acc/[0.06] shadow-[0_0_0_3px_rgba(57,208,184,0.08)]" : "border-line bg-bg2/50 hover:border-line2 hover:bg-bg2"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-acc2">#{i + 1} {c.riskRef}</span>
                      <span className="flex items-center gap-2">
                        {c.unsat && <span className="flex items-center gap-1 text-[10px] font-bold text-gap"><IconFlag size={10} /> UNSAT</span>}
                        <span className="font-mono text-[13px] font-bold" style={{ color }}>{c.score}%</span>
                      </span>
                    </div>
                    <p className="mt-1 text-[12.5px] leading-snug text-ink">{c.riskDesc}</p>
                    <p className="mt-0.5 truncate text-[10.5px] text-dim">{c.controlRef} · {c.entity}</p>
                  </button>
                );
              })}
              {row.candidates.length === 0 && (
                <div className="rounded-lg border border-gap/40 bg-gap/[0.07] px-3.5 py-3">
                  <p className="flex items-center gap-2 text-[12.5px] font-semibold text-gap"><IconWarn size={14} /> Potential Control Testing coverage gap</p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-mut">
                    No sufficiently similar risk was identified in the Control Testing population. This open ECAP exception may not be covered by any tested control.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* selected control detail */}
          {cand && (
            <section className="mt-5">
              <SectionTitle>Control Testing record — {cand.riskRef}</SectionTitle>
              <div className="rounded-lg border border-line bg-bg2/60 px-3.5 py-3">
                <p className="text-[12.5px] font-semibold leading-snug text-ink">{cand.riskDesc}</p>
                {cand.riskDescLong && <p className="mt-1.5 text-[12px] leading-relaxed text-mut">{cand.riskDescLong}</p>}
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-line pt-2.5">
                  <KV k="Control" v={`${cand.controlRef} — ${cand.controlDesc}`} />
                  <KV k="Entity" v={`${cand.entityRef} · ${cand.entity}`} />
                  <KV k="Next assessment" v={cand.nextAssessment || "—"} />
                  <div>
                    <div className="text-[9.5px] font-semibold uppercase tracking-wider text-dim">Performance detail</div>
                    <div className={`text-[12px] font-semibold ${cand.unsat ? "text-gap" : /needs improvement/i.test(cand.performance) ? "text-med" : "text-hi"}`}>
                      {cand.performance || "Not yet assessed"}
                    </div>
                  </div>
                </div>
                {cand.unsat && (
                  <p className="mt-2.5 flex items-start gap-2 rounded-md border border-gap/40 bg-gap/[0.08] px-2.5 py-2 text-[11.5px] leading-snug text-mut">
                    <IconFlag size={13} className="mt-0.5 shrink-0 text-gap" />
                    Open ECAP risk matched to a control assessed <b className="text-gap">unsatisfactory</b> — treat as a control concern, not a clean match.
                  </p>
                )}
              </div>
            </section>
          )}

          {/* adjudication */}
          <section className="mt-5 pb-2">
            <SectionTitle><IconShield size={13} className="text-acc" /> Auditor decision</SectionTitle>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => onOverride(row.id, "match")}
                className={`flex items-center gap-1.5 rounded-md border px-3 py-2 text-[12px] font-semibold transition-all active:scale-[0.98] ${
                  row.override === "match" ? "border-hi/70 bg-hi/10 text-hi" : "border-line2 text-mut hover:border-hi/50 hover:text-hi"
                }`}
              >
                <IconCheck size={13} /> Confirm match
              </button>
              <button
                onClick={() => onOverride(row.id, "gap")}
                className={`flex items-center gap-1.5 rounded-md border px-3 py-2 text-[12px] font-semibold transition-all active:scale-[0.98] ${
                  row.override === "gap" ? "border-gap/70 bg-gap/10 text-gap" : "border-line2 text-mut hover:border-gap/50 hover:text-gap"
                }`}
              >
                <IconWarn size={13} /> Confirm coverage gap
              </button>
              {row.override && (
                <button onClick={() => onOverride(row.id, null)} className="rounded-md border border-line2 px-3 py-2 text-[12px] text-dim transition-colors hover:text-ink">
                  Reset decision
                </button>
              )}
            </div>
            <p className="mt-2 text-[10.5px] text-dim">Decisions are persisted locally and exported in the “Auditor Decision” column.</p>
          </section>
        </div>
      </aside>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 flex items-center gap-1.5 font-display text-[12px] font-semibold uppercase tracking-[0.08em] text-mut">{children}</h3>;
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[9.5px] font-semibold uppercase tracking-wider text-dim">{k}</div>
      <div className="truncate text-[12px] text-mut" title={v}>{v}</div>
    </div>
  );
}
