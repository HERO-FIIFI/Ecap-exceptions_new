import { useMemo, useEffect, useState } from "react";
import type { Bucket, ExcludedRow, ReconRow, RunProgress, RunResult } from "../types";
import { BUCKET_META, bucketOf, CountUp, Pill, RatingPill, ratingWeight, ScoreBar } from "./ui";
import { IconChevron, IconEye, IconFlag, IconSearch, IconTarget } from "./Icons";

type Tab = "all" | Bucket | "excluded";

export function ResultsView({
  result, running, progress, datasetsReady, onRowOpen, selectedId, onFocusSearch, searchRef,
}: {
  result: RunResult | null;
  running: boolean;
  progress: RunProgress | null;
  datasetsReady: boolean;
  onRowOpen: (r: ReconRow) => void;
  selectedId: string | null;
  onFocusSearch: () => void;
  searchRef: React.RefObject<HTMLInputElement>;
}) {
  const [tab, setTab] = useState<Tab>("all");
  const [search, setSearch] = useState("");
  const [rating, setRating] = useState("all");
  const [unsatOnly, setUnsatOnly] = useState(false);
  const [sort, setSort] = useState<"score-desc" | "score-asc" | "rating" | "issue">("score-desc");

  useEffect(() => {
    searchRef.current?.focus();
  }, [result, searchRef]);

  const rows = result?.rows ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = rows.filter((r) => {
      const b = bucketOf(r.verdict, r.override);
      if (tab !== "all" && tab !== "excluded" && b !== tab) return false;
      if (unsatOnly && !r.unsatFlag) return false;
      if (rating !== "all" && !(rating === "high" ? ratingWeight(r.rating) >= 2 : r.rating.toLowerCase().includes(rating))) return false;
      if (!q) return true;
      const hay = `${r.issueNo} ${r.fields.issue_description} ${r.fields.risk_cat} ${r.fields.risk_area} ${r.candidates.map((c) => c.riskRef + " " + c.riskDesc + " " + c.controlDesc).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
    out = [...out].sort((a, b) => {
      if (sort === "score-desc") return b.score - a.score;
      if (sort === "score-asc") return a.score - b.score;
      if (sort === "rating") return ratingWeight(b.rating) - ratingWeight(a.rating) || b.score - a.score;
      return a.issueNo.localeCompare(b.issueNo);
    });
    return out;
  }, [rows, tab, search, rating, unsatOnly, sort]);

  if (running && progress) {
    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <div className="anim-rise flex h-full flex-col items-center justify-center px-6">
        <div className="w-full max-w-lg rounded-xl border border-line bg-bg1 p-7">
          <div className="mb-1 flex items-baseline justify-between">
            <h2 className="font-display text-lg font-semibold tracking-tight">Fuzzy engine running</h2>
            <span className="font-mono text-[13px] text-acc">{pct}%</span>
          </div>
          <p className="mb-4 text-[12.5px] text-mut">
            Scoring {progress.done.toLocaleString()} / {progress.total.toLocaleString()} in-scope ECAP items against the Control Testing population…
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-bg3">
            <div className="h-full rounded-full bg-acc transition-[width] duration-150" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-5 space-y-2">
            {[80, 65, 90, 55].map((w, i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="shimmer h-3 w-24 rounded" />
                <div className="shimmer h-3 rounded" style={{ width: `${w}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!result) {
    return <PipelineEmpty datasetsReady={datasetsReady} onFocusSearch={onFocusSearch} />;
  }

  const counts: Record<Bucket, number> = result.counts;
  const inScope = result.population.inScope || 1;
  const tabs: { key: Tab; label: string; n: number; color?: string }[] = [
    { key: "all", label: "All in scope", n: rows.length },
    { key: "high", label: "High", n: counts.high, color: BUCKET_META.high.color },
    { key: "medium", label: "Medium", n: counts.medium, color: BUCKET_META.medium.color },
    { key: "low", label: "Low", n: counts.low, color: BUCKET_META.low.color },
    { key: "gap", label: "Coverage gaps", n: counts.gap, color: BUCKET_META.gap.color },
    { key: "excluded", label: "Excluded", n: result.excludedRows.length, color: "var(--color-exc)" },
  ];

  return (
    <div className="flex h-full flex-col">
      {/* ---------- summary strip ---------- */}
      <div className="anim-rise border-b border-line bg-bg1/60 px-5 pb-4 pt-4 backdrop-blur-sm">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-dim">ECAP control risk reconciliation</p>
            <h1 className="font-display text-[21px] font-bold leading-tight tracking-tight">
              Open population before <span className="text-acc">{result.config.cutoff}</span>
              <span className="ml-2 font-mono text-[11px] font-normal text-dim">via {result.config.dateField}</span>
            </h1>
          </div>
          <div className="flex items-center gap-5 text-right">
            <Stat label="Total ECAP" value={result.population.totalEcap} />
            <Stat label="In scope" value={result.population.inScope} accent />
            <Stat label="Excluded" value={result.population.excluded} />
            <Stat label="Unsat. control" value={result.unsatCount} tone={result.unsatCount ? "var(--color-gap)" : undefined} />
          </div>
        </div>

        {/* segmented distribution */}
        <div className="mt-3.5 flex h-[9px] w-full overflow-hidden rounded-full bg-bg3" role="img" aria-label="Verdict distribution">
          {(["high", "medium", "low", "gap"] as Bucket[]).map((b) => (
            <div
              key={b}
              className="h-full transition-all duration-500"
              style={{ width: `${(counts[b] / inScope) * 100}%`, background: BUCKET_META[b].color, opacity: 0.92 }}
              title={`${BUCKET_META[b].label}: ${counts[b]}`}
            />
          ))}
        </div>

        {/* bucket cards */}
        <div className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-4">
          {(["high", "medium", "low", "gap"] as Bucket[]).map((b, i) => {
            const m = BUCKET_META[b];
            const active = tab === b;
            return (
              <button
                key={b}
                onClick={() => setTab(active ? "all" : b)}
                className={`anim-rise group rounded-lg border px-3 py-2.5 text-left transition-all duration-200 ${
                  active ? "border-transparent" : "border-line bg-bg1 hover:border-line2 hover:bg-bg2/60"
                }`}
                style={{ animationDelay: `${i * 55}ms`, ...(active ? { background: m.bg, boxShadow: `inset 0 0 0 1.5px ${m.color}` } : {}) }}
              >
                <div className="flex items-center justify-between">
                  <span className="h-2 w-2 rounded-full" style={{ background: m.color }} />
                  <span className="font-mono text-[10px] text-dim">{((counts[b] / inScope) * 100).toFixed(0)}%</span>
                </div>
                <div className="mt-1 font-display text-[22px] font-bold leading-none" style={{ color: m.color }}>
                  <CountUp value={counts[b]} />
                </div>
                <div className="mt-1 text-[11px] font-semibold text-ink">{m.label}</div>
                <div className="text-[10.5px] leading-tight text-dim">{m.desc}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ---------- toolbar ---------- */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-bg1/40 px-5 py-2.5">
        <div className="flex items-center gap-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`rounded-md px-2.5 py-1 text-[12px] font-semibold transition-all ${
                tab === t.key ? "bg-bg3 text-ink shadow-[inset_0_0_0_1px_var(--color-line2)]" : "text-mut hover:bg-bg2 hover:text-ink"
              }`}
            >
              {t.label}
              <span className="ml-1.5 font-mono text-[10.5px]" style={{ color: t.color ?? "var(--color-dim)" }}>
                {t.n}
              </span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative">
            <IconSearch size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-dim" />
            <input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issues, risks, controls…  ( / )"
              className="field-input w-[250px]! pl-8!"
            />
          </div>
          <select className="field-input w-auto!" value={rating} onChange={(e) => setRating(e.target.value)}>
            <option value="all">All ratings</option>
            <option value="high">High / Critical</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select className="field-input w-auto!" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="score-desc">Score ↓</option>
            <option value="score-asc">Score ↑</option>
            <option value="rating">Rating severity</option>
            <option value="issue">Issue no</option>
          </select>
          <button
            onClick={() => setUnsatOnly(!unsatOnly)}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-semibold transition-all ${
              unsatOnly ? "border-gap/60 bg-gap/10 text-gap" : "border-line2 text-mut hover:text-ink"
            }`}
            title="Only ECAP items whose best Control Testing matches include unsatisfactory performance"
          >
            <IconFlag size={12} /> Unsat. only
          </button>
        </div>
      </div>

      {/* ---------- table ---------- */}
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === "excluded" ? (
          <ExcludedTable rows={result.excludedRows} config={result.config} />
        ) : filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <IconTarget size={26} className="text-dim" />
            <p className="text-[13.5px] font-semibold text-mut">No rows match the current filters</p>
            <button onClick={() => { setSearch(""); setTab("all"); setRating("all"); setUnsatOnly(false); }} className="text-[12px] text-acc underline underline-offset-2">
              Clear filters
            </button>
          </div>
        ) : (
          <table className="w-full border-collapse text-[12.5px]">
            <thead className="sticky top-0 z-10 bg-bg2 text-left text-[10.5px] uppercase tracking-wider text-dim shadow-[0_1px_0_var(--color-line)]">
              <tr>
                <th className="px-4 py-2 font-semibold">ECAP issue</th>
                <th className="px-2 py-2 font-semibold">Rating</th>
                <th className="px-2 py-2 font-semibold">Target</th>
                <th className="px-2 py-2 font-semibold">ECAP risk</th>
                <th className="px-2 py-2 font-semibold">Best control-testing match</th>
                <th className="w-[130px] px-2 py-2 font-semibold">Score</th>
                <th className="px-2 py-2 font-semibold">Verdict</th>
                <th className="w-8 px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 400).map((r) => {
                const b = bucketOf(r.verdict, r.override);
                const m = BUCKET_META[b];
                const top = r.candidates[0];
                const sel = selectedId === r.id;
                return (
                  <tr
                    key={r.id}
                    onClick={() => onRowOpen(r)}
                    className={`cursor-pointer border-b border-line/60 transition-colors ${sel ? "bg-acc/[0.07]" : "hover:bg-bg2/70"}`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11.5px] font-semibold text-ink">{r.issueNo}</span>
                        {r.override && (
                          <span className="rounded-sm bg-acc2/15 px-1 font-mono text-[9px] font-semibold text-acc2" title={`Auditor decision: ${r.override}`}>
                            REV
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] text-dim">{r.fields.risk_area || r.fields.risk_cat}</div>
                    </td>
                    <td className="px-2 py-2.5"><RatingPill rating={r.rating} /></td>
                    <td className="px-2 py-2.5">
                      <span className="font-mono text-[11px] text-mut">{r.dateDisplay}</span>
                      {r.dateNote && <div className="text-[10px] text-med">no date</div>}
                    </td>
                    <td className="max-w-[260px] px-2 py-2.5">
                      <p className="truncate text-ink/90" title={r.fields.issue_description}>{r.fields.issue_description}</p>
                      <p className="truncate text-[10.5px] text-dim">{[r.fields.risk_cat, r.fields.risk_family].filter(Boolean).join(" · ")}</p>
                    </td>
                    <td className="max-w-[260px] px-2 py-2.5">
                      {top && top.score > 0 ? (
                        <>
                          <p className="truncate text-mut" title={top.riskDesc}>
                            <span className="font-mono text-[10.5px] text-acc2">{top.riskRef}</span> {top.riskDesc}
                          </p>
                          {r.unsatFlag && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-gap"><IconFlag size={10} /> matched control unsatisfactory</span>
                          )}
                        </>
                      ) : (
                        <span className="text-[11px] italic text-gap">No sufficiently similar risk identified</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1"><ScoreBar score={r.score} color={m.color} /></div>
                        <span className="w-8 text-right font-mono text-[11.5px] font-semibold" style={{ color: m.color }}>{r.score}%</span>
                      </div>
                    </td>
                    <td className="px-2 py-2.5">
                      <Pill color={m.color} bg={m.bg}>{m.short}</Pill>
                    </td>
                    <td className="px-2 py-2.5 text-dim"><IconEye size={14} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {tab !== "excluded" && filtered.length > 400 && (
          <p className="px-4 py-3 text-center text-[11.5px] text-dim">Showing first 400 of {filtered.length.toLocaleString()} rows — refine search or filters.</p>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, accent, tone }: { label: string; value: number; accent?: boolean; tone?: string }) {
  return (
    <div>
      <div className={`font-display text-[19px] font-bold leading-none ${accent ? "text-acc" : ""}`} style={tone ? { color: tone } : undefined}>
        <CountUp value={value} />
      </div>
      <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-dim">{label}</div>
    </div>
  );
}

/* ---------- excluded population ---------- */
function ExcludedTable({ rows, config }: { rows: ExcludedRow[]; config: { dateField: string; cutoff: string } }) {
  const reasonLabel = (r: ExcludedRow["reason"]) =>
    r === "closed" ? "Closed item" : r === "after-cutoff" ? `On/after cut-off (${config.cutoff})` : "No status recorded";
  const reasonColor = (r: ExcludedRow["reason"]) => (r === "closed" ? "var(--color-hi)" : r === "after-cutoff" ? "var(--color-acc2)" : "var(--color-med)");
  return (
    <div>
      <p className="px-4 pt-3 text-[12px] text-mut">
        Items removed from the population by the deterministic rule — <span className="font-mono text-[11px]">status ∉ closed values OR {config.dateField} ≥ {config.cutoff}</span>. They are still exported for the audit trail.
      </p>
      <table className="mt-2 w-full border-collapse text-[12.5px]">
        <thead className="sticky top-0 bg-bg2 text-left text-[10.5px] uppercase tracking-wider text-dim shadow-[0_1px_0_var(--color-line)]">
          <tr>
            <th className="px-4 py-2 font-semibold">ECAP issue</th>
            <th className="px-2 py-2 font-semibold">Rating</th>
            <th className="px-2 py-2 font-semibold">Status</th>
            <th className="px-2 py-2 font-semibold">Target</th>
            <th className="px-2 py-2 font-semibold">Issue description</th>
            <th className="px-2 py-2 font-semibold">Reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id} className="border-b border-line/60 transition-colors hover:bg-bg2/70">
              <td className="px-4 py-2 font-mono text-[11.5px] font-semibold">{x.issueNo}</td>
              <td className="px-2 py-2"><RatingPill rating={x.rating} /></td>
              <td className="px-2 py-2 font-mono text-[11px] text-mut">{x.status}</td>
              <td className="px-2 py-2 font-mono text-[11px] text-mut">{x.dateDisplay}</td>
              <td className="max-w-[340px] truncate px-2 py-2 text-mut" title={x.fields.issue_description}>{x.fields.issue_description}</td>
              <td className="px-2 py-2"><Pill color={reasonColor(x.reason)} bg="transparent">{reasonLabel(x.reason)}</Pill></td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={6} className="px-4 py-8 text-center text-dim">No excluded items.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- pipeline empty state ---------- */
function PipelineEmpty({ datasetsReady, onFocusSearch }: { datasetsReady: boolean; onFocusSearch: () => void }) {
  void onFocusSearch;
  const stages = [
    { n: "A", title: "ECAP baseline", sub: "exceptions register" },
    { n: "B", title: "Rule filter", sub: "open + before cut-off" },
    { n: "C", title: "Fuzzy engine", sub: "weighted 5-component match" },
    { n: "D", title: "Audit buckets", sub: "match · review · weak · gap" },
  ];
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-6">
      <div className="anim-rise w-full max-w-2xl">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-acc">Control testing coverage analysis</p>
        <h1 className="mt-1.5 font-display text-[27px] font-bold leading-tight tracking-tight">
          Which open ECAP risks are covered by the Control Testing framework —<span className="text-mut"> and which have quietly fallen through?</span>
        </h1>
        <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-mut">
          Load both workbooks, set the population rule, and the deterministic fuzzy engine reconciles every in-scope exception against the risk
          register — paraphrase-tolerant, fully explainable, exportable as an audit workbook.
        </p>

        {/* pipeline diagram */}
        <div className="mt-6 rounded-xl border border-line bg-bg1/80 p-5">
          <svg viewBox="0 0 640 92" className="w-full" role="img" aria-label="Reconciliation pipeline">
            {stages.map((s, i) => {
              const x = 8 + i * 160;
              return (
                <g key={s.n}>
                  <rect x={x} y={18} width={146} height={56} rx={9} fill="#151B25" stroke={datasetsReady && i < 2 ? "#39D0B8" : "#2E3A4C"} strokeWidth="1.2" />
                  <text x={x + 12} y={42} fill={datasetsReady && i < 2 ? "#39D0B8" : "#E7EDF5"} fontSize="12.5" fontWeight="600" fontFamily="Space Grotesk">{s.title}</text>
                  <text x={x + 12} y={60} fill="#5C6B80" fontSize="10" fontFamily="IBM Plex Mono">{s.sub}</text>
                  <text x={x + 128} y={34} fill="#5C6B80" fontSize="9.5" fontFamily="IBM Plex Mono" textAnchor="end">{s.n}</text>
                  {i < 3 && (
                    <line x1={x + 148} y1={46} x2={x + 160 + 6} y2={46} stroke={datasetsReady ? "#39D0B8" : "#5C6B80"} strokeWidth="1.6" className="flow-dash" opacity="0.8" />
                  )}
                </g>
              );
            })}
          </svg>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11.5px] text-dim">
            <span className="flex items-center gap-1.5"><Dot c="var(--color-hi)" /> high-confidence match</span>
            <span className="flex items-center gap-1.5"><Dot c="var(--color-med)" /> review required</span>
            <span className="flex items-center gap-1.5"><Dot c="var(--color-low)" /> weak candidate</span>
            <span className="flex items-center gap-1.5"><Dot c="var(--color-gap)" /> potential coverage gap</span>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3 text-[12.5px] text-mut">
          <span className={`flex items-center gap-2 rounded-md border px-3 py-2 ${datasetsReady ? "border-acc/50 text-acc" : "border-line2"}`}>
            {datasetsReady ? "Both datasets loaded — set the rule and run" : "Step 1 · load the two workbooks (or samples) in the left panel"}
            {!datasetsReady && <IconChevron size={13} className="rotate-180" />}
          </span>
          <span className="font-mono text-[11px] text-dim">deterministic · no LLM · explainable scores</span>
        </div>
      </div>
    </div>
  );
}

function Dot({ c }: { c: string }) {
  return <span className="inline-block h-2 w-2 rounded-full" style={{ background: c }} />;
}
