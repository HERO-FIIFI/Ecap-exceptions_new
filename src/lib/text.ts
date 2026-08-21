/* ------------------------------------------------------------------ */
/*  Deterministic fuzzy-text primitives for the reconciliation engine  */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set(
  (
    "a an and are as at be been but by for from has have i if in into is it its may might " +
    "not of on or that the their there these this to was we were which will with within without " +
    "shall should could would can also such any all been being due per via via following regarding " +
    "identified identify identification result resulting results relate related relates relation " +
    "based base using use used where when while during lack lacking failed fails failure failure"
  ).split(/\s+/)
);

/* Note: "failure/failed/fails" are stripped above only as stopwords for the
   generic forms; the stems carry meaning through PAIRS below. */
STOPWORDS.delete("failure");
STOPWORDS.delete("failed");
STOPWORDS.delete("fails");

/** UK -> US spelling canonicalisation + light stemming. */
function normalizeToken(raw: string): string {
  let t = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (t.length < 2) return t;
  if (t.endsWith("isation")) t = t.slice(0, -7) + "ization";
  else if (t.endsWith("ising")) t = t.slice(0, -5) + "izing";
  else if (t.length > 4 && t.endsWith("ise")) t = t.slice(0, -3) + "ize";
  else if (t.endsWith("yse")) t = t.slice(0, -3) + "yze";
  else if (t.endsWith("ised")) t = t.slice(0, -4) + "ized";
  t = t.replace(/(centre|fibre|litre)$/, "$1"); // keep, harmless
  if (t.endsWith("ies") && t.length > 4) t = t.slice(0, -3) + "y";
  if (t.endsWith("ing") && t.length > 5) t = t.slice(0, -3);
  else if (t.endsWith("ed") && t.length > 4) t = t.slice(0, -2);
  else if (t.endsWith("es") && t.length > 4) t = t.slice(0, -2);
  else if (t.endsWith("s") && !t.endsWith("ss") && t.length > 3) t = t.slice(0, -1);
  return t;
}

/**
 * Partial-credit "semantic bridges" between audit vocabulary that a pure
 * lexical engine would miss. Credit 0.55.
 */
const PAIRS: [string, string][] = [
  ["excessive", "inappropriate"],
  ["unauthoriz", "inappropriate"],
  ["unauthoriz", "improper"],
  ["excessive", "unrestrict"],
  ["miss", "incomplete"],
  ["miss", "absent"],
  ["error", "incorrect"],
  ["error", "inaccurate"],
  ["duplicate", "repeat"],
  ["failure", "error"],
  ["fail", "failure"],
  ["failure", "breakdown"],
  ["delay", "late"],
  ["delay", "backlog"],
  ["stale", "outdat"],
  ["stale", "overdue"],
  ["breach", "violation"],
  ["disclosure", "leakage"],
  ["privileg", "admin"],
  ["segregation", "separation"],
  ["reconciliation", "match"],
  ["settlement", "payment"],
  ["outsourc", "vendor"],
  ["backup", "recovery"],
  ["backup", "resilience"],
  ["outag", "disruption"],
  ["fraud", "misappropriation"],
];

const pairKey = (a: string, b: string) => (a < b ? a + "|" + b : b + "|" + a);
const PAIRSET = new Set(PAIRS.map(([a, b]) => pairKey(a, b)));

/** 1 = same token, 0.55 = bridged pair, 0 = unrelated */
export function tokenCredit(a: string, b: string): number {
  if (a === b) return 1;
  // prefix bridging: "unauthorized" vs "unauthorised" already normalised;
  // also allow long common stems e.g. "reconcile" vs "reconciliation"
  if (a.length > 6 && b.length > 6) {
    const p = a.length < b.length ? a : b;
    const q = a.length < b.length ? b : a;
    if (q.startsWith(p.slice(0, Math.max(6, p.length - 2)))) return 0.85;
    if (p.startsWith(q.slice(0, Math.max(6, q.length - 2)))) return 0.85;
  }
  return PAIRSET.has(pairKey(a, b)) ? 0.55 : 0;
}

export interface Prep {
  text: string;
  tokens: string[];
  tokenSet: Set<string>;
  bigrams: Map<string, number>;
}

export function prepText(input: unknown): Prep {
  const text = input == null ? "" : String(input).trim();
  const rawTokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
  const tokens: string[] = [];
  for (const rt of rawTokens) {
    if (STOPWORDS.has(rt)) continue;
    const t = normalizeToken(rt);
    if (t.length > 1) tokens.push(t);
  }
  const tokenSet = new Set(tokens);
  const bigrams = new Map<string, number>();
  for (const t of tokenSet) {
    for (let i = 0; i < t.length - 1; i++) {
      const bg = t.slice(i, i + 2);
      bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
    }
  }
  return { text, tokens, tokenSet, bigrams };
}

function diceBigrams(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  for (const [k, v] of small) {
    const w = large.get(k);
    if (w) shared += Math.min(v, w);
  }
  let totalA = 0;
  for (const v of a.values()) totalA += v;
  let totalB = 0;
  for (const v of b.values()) totalB += v;
  return (2 * shared) / (totalA + totalB);
}

/** Token-level dice with partial pair credit (the "lexical bridge"). */
function tokenDice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let credit = 0;
  for (const ta of a) {
    let best = 0;
    for (const tb of b) {
      const c = tokenCredit(ta, tb);
      if (c > best) {
        best = c;
        if (best === 1) break;
      }
    }
    credit += best;
  }
  return (2 * credit) / (a.size + b.size);
}

/**
 * Core similarity 0..100. Blends character-bigram dice (robust to word order
 * and extra wording) with token overlap that carries synonym credit.
 * Returns null when either side has no usable text (weight is then
 * redistributed across the remaining components).
 */
export function simText(a: Prep, b: Prep): number | null {
  if (a.tokens.length === 0 || b.tokens.length === 0) return null;
  const d = diceBigrams(a.bigrams, b.bigrams);
  const j = tokenDice(a.tokenSet, b.tokenSet);
  return Math.round(100 * Math.min(1, 0.58 * d + 0.42 * j));
}

export function joinPrep(parts: Prep[]): Prep {
  const tokens: string[] = [];
  const tokenSet = new Set<string>();
  const bigrams = new Map<string, number>();
  const texts: string[] = [];
  for (const p of parts) {
    if (!p.tokens.length) continue;
    texts.push(p.text);
    tokens.push(...p.tokens);
    for (const t of p.tokenSet) tokenSet.add(t);
    for (const [k, v] of p.bigrams) bigrams.set(k, (bigrams.get(k) ?? 0) + v);
  }
  return { text: texts.join(" "), tokens, tokenSet, bigrams };
}

export function simMax(base: Prep, options: Prep[]): number | null {
  let best: number | null = null;
  for (const o of options) {
    const s = simText(base, o);
    if (s != null && (best == null || s > best)) best = s;
  }
  return best;
}
