import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import type { DatasetFile, Override, ReconConfig, ReconRow, RunProgress, RunResult, SchemaMap, ToastMsg } from "./types";
import { buildSchemaMap, canonDefs, validationProblems } from "./lib/schema";
import { preparePopulation, runMatching, ALGO_VERSION } from "./lib/engine";
import { exportWorkbook } from "./lib/export";
import { SAMPLE_CONTROL, SAMPLE_CONTROL_NAME, SAMPLE_ECAP, SAMPLE_ECAP_NAME } from "./lib/sample";
import { Modal, ToastStack } from "./components/ui";
import { RulesPanel, SchemaPanel, UploadCard } from "./components/SetupPanels";
import { ResultsView } from "./components/ResultsView";
import { DetailDrawer } from "./components/DetailDrawer";
import { IconBolt, IconExport, IconLayers, IconReset, LogoMark } from "./components/Icons";

const LS_KEY = "ecap.reconciler.v1";

const DEFAULT_CFG: ReconConfig = {
  statusField: "issue_status",
  closedValues: "C, Closed",
  dateField: "target_date",
  cutoff: "2026-04-01",
  high: 85,
  medium: 70,
  low: 55,
};

async function sha256Hex(buf: ArrayBuffer | string): Promise<string> {
  try {
    const data = typeof buf === "string" ? new TextEncoder().encode(buf) : new Uint8Array(buf);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "unavailable-in-this-context";
  }
}

interface Session {
  ecapFile: DatasetFile | null;
  controlFile: DatasetFile | null;
  ecapMap: SchemaMap | null;
  controlMap: SchemaMap | null;
  cfg: ReconConfig;
  result: RunResult | null;
}

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    if (!s || typeof s !== "object") return null;
    return s;
  } catch {
    return null;
  }
}

export default function App() {
  const restored = useRef<Session | null | undefined>(undefined);
  if (restored.current === undefined) restored.current = loadSession();
  const s0 = restored.current;

  const [ecapFile, setEcapFile] = useState<DatasetFile | null>(s0?.ecapFile ?? null);
  const [controlFile, setControlFile] = useState<DatasetFile | null>(s0?.controlFile ?? null);
  const [ecapMap, setEcapMap] = useState<SchemaMap | null>(s0?.ecapMap ?? null);
  const [controlMap, setControlMap] = useState<SchemaMap | null>(s0?.controlMap ?? null);
  const [cfg, setCfg] = useState<ReconConfig>(s0?.cfg ?? DEFAULT_CFG);
  const [result, setResult] = useState<RunResult | null>(s0?.result ?? null);
  const [running, setRunning] = useState(false);
  const [parsing, setParsing] = useState<"ecap" | "control" | null>(null);
  const [progress, setProgress] = useState<RunProgress | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [resetOpen, setResetOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const toastId = useRef(0);

  const toast = useCallback((kind: ToastMsg["kind"], text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  useEffect(() => {
    if (s0?.result) toast("info", "Previous session restored — datasets, rule and results are back.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- persistence ---------- */
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const session: Session = { ecapFile, controlFile, ecapMap, controlMap, cfg, result };
        const raw = JSON.stringify(session);
        if (raw.length < 4_500_000) localStorage.setItem(LS_KEY, raw);
      } catch {
        /* storage full or unavailable — silently skip */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [ecapFile, controlFile, ecapMap, controlMap, cfg, result]);

  /* ---------- keyboard: "/" focuses search ---------- */
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  /* ---------- file ingestion ---------- */
  const ingest = useCallback(
    async (side: "ecap" | "control", name: string, rows: Record<string, unknown>[], hashSource: ArrayBuffer | string) => {
      const columns = rows.length ? Array.from(rows.reduce((acc, r) => (Object.keys(r).forEach((k) => acc.add(k)), acc), new Set<string>())) : [];
      const sha256 = await sha256Hex(hashSource);
      const file: DatasetFile = { name, sha256, rows, columns, loadedAt: Date.now() };
      const map = buildSchemaMap(columns, side);
      if (side === "ecap") {
        setEcapFile(file);
        setEcapMap(map);
      } else {
        setControlFile(file);
        setControlMap(map);
      }
      setResult(null);
      setSelectedId(null);
      const reqMissing = Object.values(map).filter((m) => m.required && !m.column).length;
      const review = Object.values(map).filter((m) => m.needsReview && m.column).length;
      toast(
        reqMissing ? "warn" : "success",
        `${side === "ecap" ? "ECAP baseline" : "Control Testing"} loaded — ${rows.length.toLocaleString()} records, ${columns.length} columns` +
          (reqMissing ? ` · ${reqMissing} required field(s) unmapped` : review ? ` · ${review} mapping(s) to review` : "")
      );
    },
    [toast]
  );

  const onFile = useCallback(
    (side: "ecap" | "control") =>
      async (f: File) => {
        setParsing(side);
        try {
          const buf = await f.arrayBuffer();
          const wb = XLSX.read(buf, { type: "array", cellDates: false });
          const sheetName = wb.SheetNames[0];
          if (!sheetName) throw new Error("Workbook contains no sheets");
          const ws = wb.Sheets[sheetName];
          const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
          if (!rows.length) throw new Error(`Sheet “${sheetName}” has no data rows`);
          await ingest(side, f.name, rows, buf);
        } catch (err) {
          toast("error", `Could not parse ${f.name}: ${err instanceof Error ? err.message : "unknown error"}`);
        } finally {
          setParsing(null);
        }
      },
    [ingest, toast]
  );

  const loadSamples = useCallback(async () => {
    setParsing("ecap");
    try {
      await ingest("ecap", SAMPLE_ECAP_NAME, SAMPLE_ECAP.map((r) => ({ ...r })), JSON.stringify(SAMPLE_ECAP));
      await ingest("control", SAMPLE_CONTROL_NAME, SAMPLE_CONTROL.map((r) => ({ ...r })), JSON.stringify(SAMPLE_CONTROL));
    } finally {
      setParsing(null);
    }
  }, [ingest]);

  /* ---------- schema override ---------- */
  const setMapColumn = useCallback((side: "ecap" | "control") => (canon: string, col: string | null) => {
    const update = (m: SchemaMap | null): SchemaMap | null =>
      m ? { ...m, [canon]: { ...m[canon], column: col, confidence: col ? 100 : 0, needsReview: false } } : m;
    if (side === "ecap") setEcapMap(update);
    else setControlMap(update);
    setResult(null); // mapping changes invalidate previous scores
  }, []);

  /* ---------- run ---------- */
  const problems = useMemo(
    () =>
      ecapMap && controlMap
        ? validationProblems(ecapMap, controlMap, cfg.dateField, cfg.statusField)
        : ["Load both workbooks to enable the run"],
    [ecapMap, controlMap, cfg.dateField, cfg.statusField]
  );
  const canRun = !!ecapFile && !!controlFile && !!ecapMap && !!controlMap && problems.length === 0 && !running;

  const run = useCallback(async () => {
    if (!ecapFile || !controlFile || !ecapMap || !controlMap || running) return;
    if (cfg.high <= cfg.medium || cfg.medium <= cfg.low) {
      toast("warn", "Thresholds must be ordered High > Medium > Low.");
      return;
    }
    setRunning(true);
    setSelectedId(null);
    setProgress({ done: 0, total: ecapFile.rows.length });
    const t0 = performance.now();
    try {
      const population = preparePopulation(ecapFile.rows, ecapMap, cfg);
      const prevOverrides = new Map<string, Override>();
      result?.rows.forEach((r) => r.override && prevOverrides.set(r.issueNo, r.override));

      const rows = await runMatching(population, controlFile.rows, controlMap, cfg, setProgress);
      rows.forEach((r) => {
        const o = prevOverrides.get(r.issueNo);
        if (o) r.override = o;
      });

      const counts = { high: 0, medium: 0, low: 0, gap: 0 };
      let unsatCount = 0;
      let reviewedCount = 0;
      rows.forEach((r) => {
        const b = effBucket(r);
        counts[b]++;
        if (r.unsatFlag && (b === "high" || b === "medium")) unsatCount++;
        if (r.override) reviewedCount++;
      });

      const res: RunResult = {
        ranAt: Date.now(),
        tookMs: Math.round(performance.now() - t0),
        population: {
          totalEcap: ecapFile.rows.length,
          inScope: population.inScope.length,
          excluded: population.excluded.length,
          closed: population.closed,
          afterCutoff: population.afterCutoff,
        },
        counts,
        unsatCount,
        reviewedCount,
        rows,
        excludedRows: population.excluded,
        config: { ...cfg },
        ecapFile: { name: ecapFile.name, sha256: ecapFile.sha256 },
        controlFile: { name: controlFile.name, sha256: controlFile.sha256 },
      };
      setResult(res);
      const gapNote = counts.gap ? ` — ${counts.gap} potential coverage gap${counts.gap > 1 ? "s" : ""} found` : "";
      toast("success", `Reconciliation complete: ${population.inScope.length} in-scope items scored in ${res.tookMs.toLocaleString()} ms${gapNote}.`);
    } catch (err) {
      toast("error", `Run failed: ${err instanceof Error ? err.message : "unexpected engine error"}`);
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }, [ecapFile, controlFile, ecapMap, controlMap, cfg, running, result, toast]);

  /* ---------- auditor override ---------- */
  const setOverride = useCallback(
    (id: string, o: Override) => {
      setResult((prev) => {
        if (!prev) return prev;
        const rows = prev.rows.map((r) => (r.id === id ? { ...r, override: o } : r));
        const counts = { high: 0, medium: 0, low: 0, gap: 0 };
        let unsatCount = 0;
        let reviewedCount = 0;
        rows.forEach((r) => {
          const b = effBucket(r);
          counts[b]++;
          if (r.unsatFlag && (b === "high" || b === "medium")) unsatCount++;
          if (r.override) reviewedCount++;
        });
        return { ...prev, rows, counts, unsatCount, reviewedCount };
      });
      const row = result?.rows.find((r) => r.id === id);
      if (row) {
        toast(
          "info",
          o === "match" ? `${row.issueNo} marked as confirmed match.` : o === "gap" ? `${row.issueNo} marked as confirmed coverage gap.` : `Decision reset for ${row.issueNo}.`
        );
      }
    },
    [result, toast]
  );

  const selectedRow = useMemo(() => result?.rows.find((r) => r.id === selectedId) ?? null, [result, selectedId]);

  /* ---------- export ---------- */
  const doExport = useCallback(() => {
    if (!result || !ecapFile || !controlFile) return;
    try {
      exportWorkbook(result, ecapFile.rows, controlFile.rows);
      toast("success", "Audit workbook exported — 10 worksheets including Run_Configuration audit trail.");
    } catch (err) {
      toast("error", `Export failed: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }, [result, ecapFile, controlFile, toast]);

  const resetAll = useCallback(() => {
    localStorage.removeItem(LS_KEY);
    setEcapFile(null);
    setControlFile(null);
    setEcapMap(null);
    setControlMap(null);
    setCfg(DEFAULT_CFG);
    setResult(null);
    setSelectedId(null);
    setResetOpen(false);
    toast("info", "Workspace cleared. Load the workbooks to start a new reconciliation.");
  }, [toast]);

  const dateFieldOptions = useMemo(
    () =>
      canonDefs("ecap")
        .filter((d) => d.isDate)
        .map((d) => ({ key: d.key, label: d.label, mapped: !!ecapMap?.[d.key]?.column })),
    [ecapMap]
  );

  const datasetsReady = !!ecapFile && !!controlFile;

  return (
    <div className="flex min-h-screen flex-col">
      <div className="recon-bg" />

      {/* ================= header ================= */}
      <header className="sticky top-0 z-40 border-b border-line bg-bg1/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1560px] items-center gap-3 px-4 py-2.5 lg:px-6">
          <LogoMark size={32} />
          <div className="min-w-0">
            <h1 className="font-display text-[15px] font-bold leading-tight tracking-tight">
              ECAP <span className="text-acc">⇄</span> Control Testing <span className="text-mut font-medium">Risk Reconciler</span>
            </h1>
            <p className="hidden text-[10.5px] text-dim sm:block">coverage gaps · paraphrase-tolerant matching · audit-ready export</p>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-line bg-bg2 px-2.5 py-1 font-mono text-[10px] text-mut md:flex">
              <IconBolt size={11} className="text-acc" />
              {ALGO_VERSION.split(" (")[0]}
            </span>
            {result && (
              <span className="hidden items-center gap-1.5 rounded-full border border-line bg-bg2 px-2.5 py-1 font-mono text-[10px] text-mut lg:flex">
                <IconLayers size={11} className="text-med" />
                {result.population.inScope} in scope · <span className="text-gap">{result.counts.gap} gaps</span>
              </span>
            )}
            <button
              onClick={doExport}
              disabled={!result}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition-all active:scale-[0.98] ${
                result ? "bg-acc text-bg0 hover:brightness-110" : "cursor-not-allowed bg-bg3 text-dim"
              }`}
              title={result ? "Download multi-sheet audit workbook" : "Run a reconciliation first"}
            >
              <IconExport size={14} /> Export workbook
            </button>
            <button
              onClick={() => setResetOpen(true)}
              className="rounded-md border border-line p-1.5 text-dim transition-colors hover:border-gap/50 hover:text-gap"
              title="Clear workspace"
            >
              <IconReset size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* ================= body ================= */}
      <div className="mx-auto flex w-full max-w-[1560px] flex-1 flex-col lg:flex-row">
        {/* -------- left rail -------- */}
        <aside className="shrink-0 space-y-3 border-b border-line p-4 lg:w-[350px] lg:border-b-0 lg:border-r lg:p-4">
          <div className="flex items-center justify-between">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-dim">01 · Data sources</p>
            <button onClick={loadSamples} disabled={parsing !== null} className="text-[11px] font-semibold text-acc underline decoration-acc/40 underline-offset-2 transition-colors hover:text-ink disabled:opacity-50">
              Load both samples
            </button>
          </div>

          <UploadCard
            step="A"
            title="ECAP baseline"
            subtitle=""
            file={ecapFile}
            sampleName={SAMPLE_ECAP_NAME}
            busy={parsing === "ecap"}
            onFile={onFile("ecap")}
            onLoadSample={() => ingest("ecap", SAMPLE_ECAP_NAME, SAMPLE_ECAP.map((r) => ({ ...r })), JSON.stringify(SAMPLE_ECAP))}
          />
          <UploadCard
            step="B"
            title="Control Testing framework"
            subtitle=""
            file={controlFile}
            sampleName={SAMPLE_CONTROL_NAME}
            busy={parsing === "control"}
            onFile={onFile("control")}
            onLoadSample={() => ingest("control", SAMPLE_CONTROL_NAME, SAMPLE_CONTROL.map((r) => ({ ...r })), JSON.stringify(SAMPLE_CONTROL))}
          />

          {ecapFile && ecapMap && <SchemaPanel title="ECAP column mapping" columns={ecapFile.columns} map={ecapMap} onChange={setMapColumn("ecap")} />}
          {controlFile && controlMap && (
            <SchemaPanel title="Control Testing mapping" columns={controlFile.columns} map={controlMap} onChange={setMapColumn("control")} />
          )}

          <RulesPanel
            cfg={cfg}
            onChange={(patch) => setCfg((c) => ({ ...c, ...patch }))}
            dateFieldOptions={dateFieldOptions}
            canRun={canRun}
            runDisabledReason={problems[0] ?? null}
            onRun={run}
            running={running}
          />

          {result && (
            <div className="rounded-lg border border-line bg-bg1 p-3.5 text-[11px] leading-relaxed text-dim">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em]">Run trail</p>
              <p className="mt-1.5">
                Ran {new Date(result.ranAt).toLocaleTimeString()} · {result.tookMs.toLocaleString()} ms ·{" "}
                {result.reviewedCount} auditor decision{result.reviewedCount === 1 ? "" : "s"} recorded
              </p>
              <p className="mt-1 font-mono text-[10px]">
                {result.ecapFile.name} <span className="text-line2">/</span> {result.controlFile.name}
              </p>
            </div>
          )}
        </aside>

        {/* -------- main -------- */}
        <main className="flex min-h-[70vh] min-w-0 flex-1 flex-col lg:min-h-0">
          <ResultsView
            result={result}
            running={running}
            progress={progress}
            datasetsReady={datasetsReady}
            onRowOpen={(r) => setSelectedId(r.id)}
            selectedId={selectedId}
            onFocusSearch={() => searchRef.current?.focus()}
            searchRef={searchRef as React.RefObject<HTMLInputElement>}
          />
        </main>
      </div>

      <DetailDrawer row={selectedRow} onClose={() => setSelectedId(null)} onOverride={setOverride} />

      <Modal open={resetOpen} title="Clear workspace?" onClose={() => setResetOpen(false)}>
        <p className="text-[13px] leading-relaxed text-mut">
          This removes both datasets, the current results and all auditor decisions from this browser. Exported workbooks are not affected.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={() => setResetOpen(false)} className="rounded-md border border-line2 px-3 py-1.5 text-[12.5px] text-mut transition-colors hover:text-ink">
            Keep working
          </button>
          <button onClick={resetAll} className="rounded-md bg-gap px-3 py-1.5 text-[12.5px] font-semibold text-bg0 transition-all hover:brightness-110 active:scale-[0.98]">
            Clear everything
          </button>
        </div>
      </Modal>

      <ToastStack toasts={toasts} dismiss={dismiss} />
    </div>
  );
}

function effBucket(r: ReconRow): "high" | "medium" | "low" | "gap" {
  if (r.override === "match") return r.verdict === "gap" || r.verdict === "low" ? "medium" : r.verdict;
  if (r.override === "gap") return "gap";
  return r.verdict;
}
