// Costean OS 1.0.4.4-costean.12 (Nexus L1): event timeline built in the browser.
// The stock firmware keeps no event log, so this browser compares consecutive /api/system/info
// snapshots (polled every 5 s while the interface is open) and notes warning/error log lines.
// Events are therefore only recorded while a Costean OS tab is open in a browser.

export const EVENT_LIMIT = 200;
export const EVENT_CATEGORIES = [['all', 'All'], ['pool', 'Pool & Fallback'], ['profile', 'Profile & Schedule'], ['safety', 'Safety'], ['system', 'System']];

const poolName = (i, k) => { const p = i?.pools?.[k] || (k === 0 ? { url: i?.stratumURL, port: i?.stratumPort } : null); return p?.url ? `${p.url}:${p.port ?? ''}` : `pool ${k + 1}`; };
const poolSig = i => JSON.stringify({ mode: i?.stratum?.poolMode ?? i?.poolMode ?? null, pools: (i?.pools || []).map(p => [p.url || '', p.port ?? '', p.user || '', p.protocol ?? 0, p.tls ?? 0, p.weight ?? null]) });
const poolDesc = i => (i?.pools || []).filter(p => p.url).map((p, k) => `${k + 1}: ${p.url}:${p.port ?? ''}`).join(', ') || 'none';
const UNEXPECTED = /panic|brownout|watchdog|wdt|interrupt|exception/i;

/** Snapshot of the fields the timeline watches. */
export function snapshot(i) {
  if (!i) return null;
  return {
    up: Number(i.uptimeSeconds), reset: i.lastResetReason || '', shutdown: !!i.shutdown,
    fallback: !!i.stratum?.usingFallback,
    conn: (i.stratum?.pools || []).map(p => !!p?.connected),
    freq: i.frequency ?? null, volt: i.coreVoltage ?? null,
    pools: poolSig(i), poolDesc: poolDesc(i),
    temp: Number(i.temp), limit: Number(i.overheat_temp),
    names: (i.stratum?.pools || []).map((_, k) => poolName(i, k)),
  };
}

/**
 * Compare previous and current snapshots. Returns { events, state }.
 * prev = null on the first poll of this browser session.
 */
export function diffInfo(prev, info, now = Date.now()) {
  const cur = snapshot(info); if (!cur) return { events: [], state: prev };
  const out = [];
  const add = (severity, category, code, message) => out.push({ t: now, severity, category, code, message });
  const restarted = prev && Number.isFinite(cur.up) && Number.isFinite(prev.up) && cur.up + 5 < prev.up;
  if (!prev || restarted) {
    const why = cur.reset ? `, last reset reason: ${cur.reset}` : '';
    if (restarted) add(UNEXPECTED.test(cur.reset) ? 'warn' : 'info', 'system', 'restart', `Miner restarted (uptime went back to ${Math.round(cur.up)} s${why})`);
    else add(UNEXPECTED.test(cur.reset) && cur.up < 86400 ? 'warn' : 'info', 'system', 'boot', `Interface opened; miner up ${fmtDur(cur.up)}${why}`);
    if (cur.fallback) add('warn', 'pool', 'fallback', 'Running on the fallback pool');
    if (cur.shutdown) add('error', 'safety', 'shutdown', 'ASICs are shut down');
    return { events: out, state: cur };
  }
  if (cur.fallback !== prev.fallback) {
    if (cur.fallback) add('warn', 'pool', 'fallback', 'Switched to the fallback pool');
    else add('info', 'pool', 'primary', 'Back on the primary pool (left fallback)');
  }
  cur.conn.forEach((c, k) => {
    if (k < prev.conn.length && c !== prev.conn[k]) {
      if (c) add('info', 'pool', 'pool-up', `Pool ${k + 1} (${cur.names[k]}) connected`);
      else add('warn', 'pool', 'pool-down', `Pool ${k + 1} (${cur.names[k]}) disconnected`);
    }
  });
  if (cur.shutdown !== prev.shutdown) {
    if (cur.shutdown) {
      const hot = Number.isFinite(cur.temp) && Number.isFinite(cur.limit) && cur.temp >= cur.limit - 3;
      add('error', 'safety', hot ? 'overheat' : 'shutdown', hot ? `ASICs shut down while at ${cur.temp.toFixed(1)} °C (overheat limit ${cur.limit} °C)` : 'ASICs shut down (protection or user shutdown)');
    } else add('info', 'safety', 'resume', 'ASICs running again after shutdown');
  }
  if (!cur.shutdown && Number.isFinite(cur.temp) && Number.isFinite(cur.limit)) {
    const near = cur.temp >= cur.limit - 3, wasNear = Number.isFinite(prev.temp) && Number.isFinite(prev.limit) && prev.temp >= prev.limit - 3;
    if (near && !wasNear) add('warn', 'safety', 'overheat-near', `ASIC temperature ${cur.temp.toFixed(1)} °C is within 3 °C of the overheat limit (${cur.limit} °C)`);
    if (!near && wasNear) add('info', 'safety', 'overheat-clear', `ASIC temperature back to ${cur.temp.toFixed(1)} °C (limit ${cur.limit} °C)`);
  }
  if (cur.freq !== prev.freq || cur.volt !== prev.volt) add('info', 'profile', 'profile', `Frequency / voltage changed: ${prev.freq} MHz / ${prev.volt} mV → ${cur.freq} MHz / ${cur.volt} mV (manual, profile or schedule)`);
  if (cur.pools !== prev.pools) add('info', 'pool', 'pool-change', `Pool settings changed: ${cur.poolDesc}`);
  return { events: out, state: cur };
}

/** Warning and error log lines become timeline entries (repeats within 60 s are folded). */
export function eventFromLog(row, now = Date.now()) {
  if (!row || row.kind !== 'log' || (row.level !== 'warn' && row.level !== 'error')) return null;
  const msg = `${row.tag}: ${row.message}`.slice(0, 220);
  const cat = row.category === 'pool' ? 'pool' : row.category === 'power' ? 'safety' : 'system';
  return { t: row.epochMs || now, severity: row.level, category: cat, code: 'log-' + row.level, message: msg };
}

export function pushEvents(list, add, limit = EVENT_LIMIT) {
  const out = list.slice();
  for (const e of add) {
    const dup = out.slice(-8).some(p => p.code === e.code && p.message === e.message && Math.abs(e.t - p.t) < 60e3);
    if (!dup) out.push(e);
  }
  return out.length > limit ? out.slice(out.length - limit) : out;
}

export function fmtDur(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

export function filterEvents(events, cat) {
  if (!cat || cat === 'all') return events;
  return events.filter(e => e.category === cat);
}
