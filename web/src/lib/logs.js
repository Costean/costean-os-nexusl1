// Costean OS 1.0.4.4-costean.12 (Nexus L1): browser-side log parsing for the Diagnostics & Logs page.
// The stock firmware streams its ESP-IDF style log over /api/ws as "L (uptime_ms) tag: message".
// Everything here is pure (no DOM), so the unit tests run the same code as the page.

const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
// Captures that lost the ESC byte leave bare colour tokens such as [0;32m or [0m.
const BARE_SGR_RE = /(^|\s)\[(?:\d{1,3};)*\d{1,3}m/g;
const IDF_RE = /^([EWIDV])\s*\((\d+)\)\s*([^:]{1,40}?):\s?(.*)$/;

export function stripAnsi(text) {
  if (text == null) return '';
  return String(text).replace(/\r/g, '').replace(ANSI_RE, '').replace(BARE_SGR_RE, '$1').replace(/\[(?:\d{1,3};)*\d{1,3}m$/, '');
}

export function levelOf(ch) {
  return ch === 'E' ? 'error' : ch === 'W' ? 'warn' : ch === 'D' ? 'debug' : ch === 'V' ? 'verbose' : 'info';
}

/** Noise groups hidden by default. Warnings and errors are never treated as noise. */
export const NOISE_GROUPS = [
  ['shares', 'Share submits'],
  ['ping', 'Ping task'],
  ['power', 'Power / sensor repeats'],
  ['web', 'Web access (http_cors)'],
];

export function noiseGroup(tag, message, level) {
  if (level === 'warn' || level === 'error') return null;
  const t = (tag || '').toLowerCase(), m = message || '';
  if (/^stratum_api$/.test(t) && /"method"\s*:\s*"mining\.submit"/.test(m)) return 'shares';
  if (/^stratum task/.test(t) && (/^rx:\s*\{"error":null/.test(m) || /^message result accepted/.test(m))) return 'shares';
  if (/^ping task/.test(t)) return 'ping';
  if (t === 'power_management') return 'power';
  if (/tmp1075 vs tps/.test(m)) return 'power';
  if (t === 'http_cors') return 'web';
  return null;
}

export function categoryOf(tag, message = '') {
  const t = (tag || '').toLowerCase();
  if (/stratum|pool/.test(t)) return 'pool';
  if (/ping/.test(t)) return 'network';
  if (/wifi|eth|net|http|dns|mdns|sntp|ota/.test(t)) return 'network';
  if (/power|thermal|fan|temp|tps|nexusl1/.test(t) || /tmp1075/.test(message)) return 'power';
  if (/asic|history|job|bm1491|nonce/.test(t)) return 'asic';
  return 'system';
}

export const CATEGORIES = [['pool', 'Pool'], ['asic', 'ASIC / Hashrate'], ['power', 'Power / Thermal'], ['network', 'Network / Web'], ['system', 'System']];

let seq = 0;
/** Parse one raw stream line. anchor = { bootMs } wall-clock time of miner boot, or null. */
export function parseLine(raw, { bootMs = null, receivedAt = Date.now() } = {}) {
  const clean = stripAnsi(raw).trimEnd();
  const m = IDF_RE.exec(clean.trim());
  const row = { id: ++seq, kind: 'log', raw: clean, receivedAt, boot: null };
  if (!m) return { ...row, kind: 'raw', level: 'info', uptimeMs: null, tag: '', message: clean, category: 'system', noise: null, epochMs: null };
  const level = levelOf(m[1]), uptimeMs = Number(m[2]), tag = m[3].trim(), message = m[4];
  return { ...row, level, uptimeMs, tag, message, category: categoryOf(tag, message), noise: noiseGroup(tag, message, level), epochMs: bootMs != null ? bootMs + uptimeMs : null };
}

/** Wall-clock boot time from the miner's uptimeSeconds at the moment the info was received. */
export function bootFromInfo(info, receivedAt = Date.now()) {
  const up = Number(info?.uptimeSeconds);
  return Number.isFinite(up) && up >= 0 ? receivedAt - up * 1000 : null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = n => String(n).padStart(2, '0');
export function fmtClock(epochMs, { date = true } = {}) {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '';
  const d = new Date(epochMs);
  return (date ? `${MON[d.getMonth()]} ${pad(d.getDate())}, ` : '') + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function fmtUp(ms) {
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.floor(ms / 1000)), d = Math.floor(s / 86400);
  return `up ${d ? d + 'd ' : ''}${pad(Math.floor(s % 86400 / 3600))}:${pad(Math.floor(s % 3600 / 60))}:${pad(s % 60)}`;
}
/** Date/time text for a row; falls back to the miner uptime when no boot anchor is known. */
export function timeText(row, bootMs) {
  if (row.kind === 'restart') return fmtClock(row.receivedAt);
  const epoch = row.uptimeMs != null && bootMs != null ? bootMs + row.uptimeMs : null;
  return epoch != null ? fmtClock(epoch) : row.uptimeMs != null ? fmtUp(row.uptimeMs) : fmtClock(row.receivedAt);
}

/**
 * Bounded buffer that keeps useful lines: when full, the oldest noise line goes first,
 * so share/ping/power/web chatter cannot push warnings, errors or other useful lines out.
 */
export function createBuffer({ useful = 1500, noise = 600 } = {}) {
  let rows = [];
  return {
    push(row) {
      rows.push(row);
      const nNoise = rows.reduce((a, r) => a + (r.noise ? 1 : 0), 0);
      const nUseful = rows.length - nNoise;
      if (nNoise > noise || (nUseful > useful && nNoise > 0)) {
        const k = rows.findIndex(r => r.noise); if (k >= 0) rows.splice(k, 1);
      }
      const usefulNow = rows.filter(r => !r.noise).length;
      if (usefulNow > useful) { const k = rows.findIndex(r => !r.noise); if (k >= 0) rows.splice(k, 1); }
      return row;
    },
    all: () => rows,
    clear() { rows = []; },
    counts() { const n = rows.filter(r => r.noise).length; return { total: rows.length, noise: n, useful: rows.length - n }; },
  };
}

/** Filter rows for display. show = { shares, ping, power, web } booleans. */
export function filterRows(rows, { level = 'all', category = 'all', search = '', show = {} } = {}) {
  const q = search.trim().toLowerCase();
  const hidden = { shares: 0, ping: 0, power: 0, web: 0 };
  const visible = [];
  for (const r of rows) {
    if (r.kind === 'restart') { visible.push(r); continue; }
    if (r.noise && !show[r.noise]) { hidden[r.noise]++; continue; }
    if (level === 'error' && r.level !== 'error') continue;
    if (level === 'warn' && r.level !== 'warn' && r.level !== 'error') continue;
    if (category !== 'all' && r.category !== category) continue;
    if (q && !`${r.tag} ${r.message}`.toLowerCase().includes(q)) continue;
    visible.push(r);
  }
  return { visible, hidden, hiddenTotal: Object.values(hidden).reduce((a, b) => a + b, 0) };
}

export function buildExport({ events = [], rows = [], bootMs = null, miner = '', version = '', exportedAt = Date.now() }) {
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'local time'; } })();
  const out = [`Costean OS Diagnostics Log${version ? ' ' + version : ''}${miner ? ' · ' + miner : ''} (browser time zone: ${tz})`, `Exported: ${fmtClock(exportedAt)}`, '', '=== EVENT TIMELINE (recorded by this browser while the interface was open) ==='];
  if (!events.length) out.push('(no events recorded)');
  for (const e of events) out.push(`[${fmtClock(e.t)}] [${(e.severity || 'info').toUpperCase()}] [${e.category}] ${e.message}`);
  out.push('', '=== SYSTEM LOG (all buffered lines, including hidden noise) ===');
  for (const r of rows) {
    if (r.kind === 'restart') out.push(`--- ${r.message} ---`);
    else if (r.kind === 'log') out.push(`[${timeText(r, bootMs)}] [${r.level.toUpperCase()}] ${r.tag}: ${r.message}`);
    else out.push(r.message);
  }
  return out.join('\n') + '\n';
}
