import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Bucket, ToastMsg } from "../types";
import { IconCheck, IconInfo, IconWarn, IconX } from "./Icons";

export const BUCKET_META: Record<Bucket, { label: string; short: string; color: string; bg: string; desc: string }> = {
  high: { label: "Matched – High Confidence", short: "High", color: "var(--color-hi)", bg: "rgba(61,220,151,0.12)", desc: "ECAP risk clearly exists in Control Testing" },
  medium: { label: "Possible Match – Review", short: "Medium", color: "var(--color-med)", bg: "rgba(245,192,68,0.12)", desc: "Likely same risk — auditor should confirm" },
  low: { label: "Weak Match", short: "Low", color: "var(--color-low)", bg: "rgba(245,138,60,0.12)", desc: "Some similarity, insufficient evidence" },
  gap: { label: "Potential Coverage Gap", short: "Gap", color: "var(--color-gap)", bg: "rgba(240,106,106,0.12)", desc: "Open ECAP risk not found in Control Testing" },
};

export function bucketOf(verdict: Bucket, override: "match" | "gap" | null): Bucket {
  if (override === "match") return verdict === "gap" || verdict === "low" ? "medium" : verdict;
  if (override === "gap") return "gap";
  return verdict;
}

/* ---------------- count-up number ---------------- */
export function CountUp({ value, className }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current;
    prev.current = value;
    if (from === value) {
      setDisplay(value);
      return;
    }
    const t0 = performance.now();
    const dur = 620;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      setDisplay(Math.round(from + (value - from) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span className={className}>{display.toLocaleString()}</span>;
}

/* ---------------- toasts ---------------- */
export function ToastStack({ toasts, dismiss }: { toasts: ToastMsg[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed bottom-5 right-5 z-[90] flex w-[340px] flex-col gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} t={t} dismiss={dismiss} />
      ))}
    </div>
  );
}

function ToastItem({ t, dismiss }: { t: ToastMsg; dismiss: (id: number) => void }) {
  useEffect(() => {
    const h = setTimeout(() => dismiss(t.id), 4200);
    return () => clearTimeout(h);
  }, [t.id, dismiss]);
  const tone =
    t.kind === "success" ? "var(--color-hi)" : t.kind === "error" ? "var(--color-gap)" : t.kind === "warn" ? "var(--color-med)" : "var(--color-acc2)";
  return (
    <div className="anim-toast pointer-events-auto flex items-start gap-2.5 rounded-lg border border-line bg-bg2/95 px-3.5 py-3 shadow-[0_12px_32px_rgba(0,0,0,0.45)] backdrop-blur-sm">
      <span className="mt-0.5 shrink-0" style={{ color: tone }}>
        {t.kind === "success" ? <IconCheck size={15} /> : t.kind === "info" ? <IconInfo size={15} /> : <IconWarn size={15} />}
      </span>
      <p className="flex-1 text-[13px] leading-snug text-ink">{t.text}</p>
      <button onClick={() => dismiss(t.id)} className="shrink-0 text-dim transition-colors hover:text-ink" aria-label="Dismiss">
        <IconX size={13} />
      </button>
    </div>
  );
}

/* ---------------- modal ---------------- */
export function Modal({ open, title, children, onClose }: { open: boolean; title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-bg0/70 backdrop-blur-[2px]" onClick={onClose} />
      <div className="anim-rise relative w-full max-w-md rounded-xl border border-line2 bg-bg2 p-5 shadow-[0_24px_64px_rgba(0,0,0,0.55)]">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-[15px] font-semibold tracking-tight">{title}</h3>
          <button onClick={onClose} className="text-dim transition-colors hover:text-ink" aria-label="Close">
            <IconX size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------------- pills ---------------- */
export function Pill({ children, color, bg }: { children: ReactNode; color: string; bg: string }) {
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold"
      style={{ color, background: bg, boxShadow: `inset 0 0 0 1px ${color}33` }}
    >
      {children}
    </span>
  );
}

export function ScoreBar({ score, color, height = 5 }: { score: number; color: string; height?: number }) {
  return (
    <div className="w-full overflow-hidden rounded-full bg-bg3" style={{ height }}>
      <div
        className="bar-fill h-full rounded-full"
        style={{ width: `${Math.max(2, score)}%`, background: color, animationDelay: "60ms" }}
      />
    </div>
  );
}

export function RatingPill({ rating }: { rating: string }) {
  const r = rating.toLowerCase();
  const color = r.includes("high") || r.includes("critical") ? "var(--color-gap)" : r.includes("med") ? "var(--color-med)" : "var(--color-acc2)";
  return <Pill color={color} bg="transparent">{rating}</Pill>;
}

export function ratingWeight(r: string): number {
  const s = r.toLowerCase();
  if (s.includes("crit")) return 3;
  if (s.includes("high")) return 2;
  if (s.includes("med")) return 1;
  return 0;
}
