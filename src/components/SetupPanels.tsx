import { useRef, useState, type DragEvent } from "react";
import type { DatasetFile, ReconConfig, SchemaMap } from "../types";
import { canonDefs } from "../lib/schema";
import { IconCheck, IconChevron, IconFile, IconUpload, IconWarn } from "./Icons";

/* ================= Upload card ================= */

export function UploadCard({
  step, title, subtitle, file, sampleName, busy, onFile, onLoadSample,
}: {
  step: string;
  title: string;
  subtitle: string;
  file: DatasetFile | null;
  sampleName: string;
  busy: boolean;
  onFile: (f: File) => void;
  onLoadSample: () => void;
}) {
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };

  return (
    <div
      className={`group rounded-lg border transition-all duration-200 ${
        drag ? "border-acc/70 bg-acc/[0.06] shadow-[0_0_0_3px_rgba(57,208,184,0.12)]" : "border-line bg-bg1 hover:border-line2"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={drop}
    >
      <div className="flex items-start gap-3 p-3.5">
        <div
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors ${
            file ? "border-acc/40 bg-acc/10 text-acc" : "border-line2 bg-bg2 text-mut group-hover:text-ink"
          }`}
        >
          {file ? <IconCheck size={16} /> : <IconFile size={16} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-dim">{step}</span>
            <span className="text-[13px] font-semibold text-ink">{title}</span>
          </div>
          {file ? (
            <div className="mt-1 space-y-1">
              <p className="truncate font-mono text-[12px] text-acc">{file.name}</p>
              <p className="text-[11.5px] text-mut">
                {file.rows.length.toLocaleString()} records · {file.columns.length} columns
              </p>
              <p className="truncate font-mono text-[10px] text-dim" title={file.sha256}>
                sha256 {file.sha256.slice(0, 18)}…
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => inputRef.current?.click()}
                  className="rounded border border-line2 px-2 py-0.5 text-[11px] text-mut transition-colors hover:border-acc/50 hover:text-ink"
                >
                  Replace
                </button>
                <button
                  onClick={onLoadSample}
                  className="rounded border border-line2 px-2 py-0.5 text-[11px] text-mut transition-colors hover:border-acc/50 hover:text-ink"
                >
                  Use sample
                </button>
              </div>
            </div>
          ) : busy ? (
            <div className="mt-2">
              <div className="shimmer h-2.5 w-3/4 rounded" />
              <p className="mt-1.5 text-[11.5px] text-mut">Parsing workbook…</p>
            </div>
          ) : (
            <div className="mt-1.5">
              <button
                onClick={() => inputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-md border border-dashed border-line2 px-2.5 py-1 text-[12px] text-mut transition-all hover:border-acc/60 hover:bg-acc/[0.05] hover:text-ink"
              >
                <IconUpload size={13} /> Drop or browse .xlsx / .csv
              </button>
              <button onClick={onLoadSample} className="mt-1.5 block text-[11px] text-dim underline decoration-line2 underline-offset-2 transition-colors hover:text-acc">
                load {sampleName}
              </button>
            </div>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/* ================= Schema mapping ================= */

export function SchemaPanel({ title, columns, map, onChange }: { title: string; columns: string[]; map: SchemaMap; onChange: (canon: string, col: string | null) => void }) {
  const [open, setOpen] = useState(true);
  const entries = Object.values(map);
  const mapped = entries.filter((e) => e.column);
  const reviewing = entries.filter((e) => e.needsReview && e.column);
  const missingReq = entries.filter((e) => e.required && !e.column);

  return (
    <div className="overflow-hidden rounded-lg border border-line bg-bg1">
      <button className="panel-head w-full justify-between text-left transition-colors hover:bg-bg2/60" onClick={() => setOpen(!open)}>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-dim">02</span>
          <span className="text-[13px] font-semibold">{title}</span>
        </div>
        <div className="flex items-center gap-2">
          {missingReq.length > 0 ? (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-gap">
              <IconWarn size={12} /> required missing
            </span>
          ) : reviewing.length > 0 ? (
            <span className="flex items-center gap-1 text-[11px] font-semibold text-med">
              <IconWarn size={12} /> {reviewing.length} to review
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-hi">{mapped.length} mapped</span>
          )}
          <IconChevron size={13} className={`text-dim transition-transform duration-200 ${open ? "rotate-90" : ""}`} />
        </div>
      </button>
      {open && (
        <div className="max-h-[290px] overflow-y-auto border-t border-line">
          <table className="w-full text-[11.5px]">
            <thead className="sticky top-0 bg-bg2 text-left text-[10px] uppercase tracking-wider text-dim">
              <tr>
                <th className="px-3 py-1.5 font-medium">Expected</th>
                <th className="px-2 py-1.5 font-medium">Detected</th>
                <th className="w-16 px-2 py-1.5 text-right font-medium">Conf.</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.canon} className="border-t border-line/60 transition-colors hover:bg-bg2/40">
                  <td className="px-3 py-1.5 text-mut">
                    {e.label}
                    {e.required && <span className="text-gap"> *</span>}
                  </td>
                  <td className="px-2 py-1">
                    <select
                      value={e.column ?? ""}
                      onChange={(ev) => onChange(e.canon, ev.target.value || null)}
                      className={`field-input py-1! text-[11px]! ${e.needsReview && e.column ? "border-med/50!" : ""}`}
                    >
                      <option value="">— unmapped —</option>
                      {columns.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1.5 text-right font-mono">
                    {!e.column ? (
                      <span className="text-dim">—</span>
                    ) : e.confidence >= 95 ? (
                      <span className="text-hi">{e.confidence}%</span>
                    ) : e.needsReview ? (
                      <span className="text-med">{e.confidence}%</span>
                    ) : (
                      <span className="text-mut">{e.confidence}%</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ================= Rules panel ================= */

export function RulesPanel({
  cfg, onChange, dateFieldOptions, canRun, runDisabledReason, onRun, running,
}: {
  cfg: ReconConfig;
  onChange: (patch: Partial<ReconConfig>) => void;
  dateFieldOptions: { key: string; label: string; mapped: boolean }[];
  canRun: boolean;
  runDisabledReason: string | null;
  onRun: () => void;
  running: boolean;
}) {
  const thresholds: { key: "high" | "medium" | "low"; label: string; color: string }[] = [
    { key: "high", label: "High ≥", color: "var(--color-hi)" },
    { key: "medium", label: "Medium ≥", color: "var(--color-med)" },
    { key: "low", label: "Low ≥", color: "var(--color-low)" },
  ];

  return (
    <div className="rounded-lg border border-line bg-bg1">
      <div className="panel-head">
        <span className="font-mono text-[10px] font-semibold tracking-[0.14em] text-dim">03</span>
        <span className="text-[13px] font-semibold">Reconciliation rule</span>
      </div>
      <div className="space-y-3 p-3.5">
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-dim">Status field</span>
            <input className="field-input font-mono" value={cfg.statusField} onChange={(e) => onChange({ statusField: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-dim">Closed values</span>
            <input className="field-input font-mono" value={cfg.closedValues} onChange={(e) => onChange({ closedValues: e.target.value })} placeholder="C, Closed" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-dim">Date field</span>
            <select className="field-input font-mono" value={cfg.dateField} onChange={(e) => onChange({ dateField: e.target.value })}>
              {dateFieldOptions.map((d) => (
                <option key={d.key} value={d.key} disabled={!d.mapped}>
                  {d.label}
                  {d.mapped ? "" : " (unmapped)"}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[10.5px] font-semibold uppercase tracking-wider text-dim">Cut-off (open before)</span>
            <input type="date" className="field-input font-mono" value={cfg.cutoff} onChange={(e) => onChange({ cutoff: e.target.value })} />
          </label>
        </div>

        <p className="rounded-md border border-line bg-bg2/70 px-2.5 py-2 font-mono text-[10.5px] leading-relaxed text-mut">
          include if <span className="text-acc">{cfg.statusField}</span> ∉ ({cfg.closedValues || "—"}) and{" "}
          <span className="text-acc">{canonDefs("ecap").find((d) => d.key === cfg.dateField)?.label ?? cfg.dateField}</span> &lt; {cfg.cutoff || "—"}
        </p>

        <div className="space-y-2.5 pt-0.5">
          {thresholds.map((t) => (
            <div key={t.key} className="flex items-center gap-2.5">
              <span className="w-[74px] shrink-0 text-[11px] font-semibold" style={{ color: t.color }}>
                {t.label}
              </span>
              <input
                type="range"
                min={t.key === "high" ? 60 : t.key === "medium" ? 40 : 20}
                max={t.key === "high" ? 98 : t.key === "medium" ? 90 : 80}
                value={cfg[t.key]}
                onChange={(e) => onChange({ [t.key]: Number(e.target.value) } as Partial<ReconConfig>)}
                className="th-range flex-1"
                style={{ "--thumb": t.color } as React.CSSProperties}
              />
              <span className="w-9 shrink-0 text-right font-mono text-[12px] text-ink">{cfg[t.key]}%</span>
            </div>
          ))}
        </div>

        <button
          onClick={onRun}
          disabled={!canRun || running}
          className={`group/btn relative flex w-full items-center justify-center gap-2 overflow-hidden rounded-md px-3 py-2.5 font-display text-[13.5px] font-semibold tracking-wide transition-all duration-200 ${
            canRun && !running
              ? "bg-acc text-bg0 shadow-[0_6px_20px_rgba(57,208,184,0.25)] hover:shadow-[0_8px_28px_rgba(57,208,184,0.38)] hover:brightness-110 active:scale-[0.985]"
              : "cursor-not-allowed bg-bg3 text-dim"
          }`}
          title={runDisabledReason ?? undefined}
        >
          {running ? (
            <>
              <span className="spin inline-block h-3.5 w-3.5 rounded-full border-2 border-bg0/30 border-t-bg0" />
              Matching…
            </>
          ) : (
            <>Run reconciliation</>
          )}
        </button>
        {runDisabledReason && !running && <p className="text-center text-[11px] text-dim">{runDisabledReason}</p>}
      </div>
    </div>
  );
}
