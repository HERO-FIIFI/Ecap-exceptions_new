/* Robust date parsing for messy Excel exports. */

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Returns a UTC-normalised Date or null when unparseable. */
export function parseDateValue(v: unknown): Date | null {
  if (v == null || v === "") return null;

  if (typeof v === "number" && isFinite(v)) {
    // Excel serial date (1900 system, with the Lotus 29-Feb-1900 bug)
    if (v > 20000 && v < 80000) {
      const ms = Math.round((v - 25569) * 86400 * 1000);
      const d = new Date(ms);
      return isNaN(d.getTime()) ? null : d;
    }
    return null;
  }

  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;

  let s = String(v).trim();
  if (!s) return null;
  s = s.split(/[T ]/)[0]; // drop time portion

  // ISO: yyyy-mm-dd or yyyy/mm/dd
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) return mk(+m[1], +m[2] - 1, +m[3]);

  // dd-Mon-yyyy / dd Mon yyyy / dd-Mon-yy
  m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3,})[-/ ](\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon != null) {
      let y = +m[3];
      if (y < 100) y += 2000;
      return mk(y, mon, +m[1]);
    }
  }

  // Mon-dd-yyyy (e.g. Apr-01-2026)
  m = s.match(/^([A-Za-z]{3,})[-/ ](\d{1,2})[-/, ](\d{2,4})$/);
  if (m) {
    const mon = MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mon != null) {
      let y = +m[3];
      if (y < 100) y += 2000;
      return mk(y, mon, +m[2]);
    }
  }

  // dd/mm/yyyy vs mm/dd/yyyy — assume dd/mm (audit population is UK-style),
  // fall back to mm/dd when the first part cannot be a day.
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    let a = +m[1];
    let b = +m[2];
    let y = +m[3];
    if (y < 100) y += 2000;
    if (a > 12 && b <= 12) return mk(y, b - 1, a);
    if (b > 12 && a <= 12) return mk(y, a - 1, b);
    return mk(y, b - 1, a); // dd/mm default
  }

  const t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}

function mk(y: number, m: number, d: number): Date | null {
  if (m < 0 || m > 11 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m, d, 12));
  return isNaN(dt.getTime()) ? null : dt;
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function fmtDate(d: Date | null): string {
  if (!d) return "—";
  return `${String(d.getUTCDate()).padStart(2, "0")}-${MON[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

export function parseCutoff(s: string): Date | null {
  return parseDateValue(s);
}
