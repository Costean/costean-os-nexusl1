// Costean OS 1.0.4.4-costean.12 (Nexus L1): read-only chip balance from the firmware log line
// "history: nonce distribution: 352602/353114/351960/351972/352610/351327" (one count per chip).
// These are work counts, not temperatures. The Nexus L1 firmware has no per-chip temperature readout.

const NONCE_RE = /nonce distribution:\s*([0-9]+(?:\/[0-9]+)+)\s*$/i;

export function parseNonceLine(message) {
  const m = NONCE_RE.exec(String(message || '').trim());
  if (!m) return null;
  const counts = m[1].split('/').map(Number);
  return counts.length >= 2 && counts.every(n => Number.isFinite(n)) ? counts : null;
}

/** Share of the total and difference from the average for each chip. Flags chips clearly behind. */
export function balance(counts, { behindPct = 5, minTotal = 600 } = {}) {
  if (!Array.isArray(counts) || counts.length < 2) return null;
  const n = counts.length, total = counts.reduce((a, b) => a + b, 0), avg = total / n;
  const chips = counts.map((c, k) => {
    const diffPct = avg > 0 ? (c - avg) / avg * 100 : 0;
    return { chip: k + 1, count: c, share: total > 0 ? c / total * 100 : 0, diff: c - avg, diffPct, behind: total >= minTotal && diffPct <= -behindPct };
  });
  const max = Math.max(...counts, 1);
  chips.forEach(c => { c.bar = c.count / max * 100; });
  return { chips, total, avg, even: 100 / n, behind: chips.filter(c => c.behind).map(c => c.chip), enough: total >= minTotal };
}

/** Difference between a baseline reading and the latest one. reset = true when any count went down (restart). */
export function sinceBaseline(base, cur) {
  if (!base || !cur || base.length !== cur.length) return { delta: null, reset: false };
  if (cur.some((c, k) => c < base[k])) return { delta: null, reset: true };
  return { delta: cur.map((c, k) => c - base[k]), reset: false };
}
