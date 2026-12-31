// Costean OS 1.0.4.4-costean.12 (Nexus L1): one log-stream connection for the whole interface.
// Started with the app, so the event timeline, log buffer and chip balance keep collecting while any
// Costean OS page is open, not only Diagnostics & Logs. Read-only: it only listens to /api/ws.
import { logSocket } from './api.js';
import { parseLine, bootFromInfo, createBuffer } from './logs.js';
import { diffInfo, eventFromLog, pushEvents } from './events.js';
import { parseNonceLine, sinceBaseline } from './chipbalance.js';

export const logs = $state({ state: 'closed', rows: [], bootMs: null, events: [], miner: '', chips: null, connectedSince: 0, received: 0 });
const buf = createBuffer({ useful: 1500, noise: 600 });
let ws = null, retry = null, prevInfo = null, wantOpen = false, backoff = 2000, rev = 0;
const key = (s) => `costean.${s}.` + (logs.miner || 'miner');
const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } };
let loadedFor = null, saveTimer = null;

function loadFor(miner) {
  if (loadedFor === miner) return; loadedFor = miner;
  const ev = lsGet(key('events')); logs.events = Array.isArray(ev) ? ev.slice(-200) : [];
  const ch = lsGet(key('chips')); logs.chips = ch && Array.isArray(ch.counts) ? ch : null;
}
function saveEvents() { lsSet(key('events'), logs.events); }
function scheduleRows() { if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; logs.rows = buf.all().slice(); }, 250); }

function addEvents(list) { if (!list.length) return; logs.events = pushEvents(logs.events, list); saveEvents(); }

function onChipLine(row) {
  const counts = parseNonceLine(row.message); if (!counts) return;
  const at = row.epochMs || row.receivedAt;
  const prev = logs.chips;
  let next = { counts, at, uptimeMs: row.uptimeMs, baseline: prev?.baseline || null, baselineAt: prev?.baselineAt || null, baselineReset: false, readings: (prev?.readings || 0) + 1 };
  if (next.baseline) {
    const r = sinceBaseline(next.baseline.counts, counts);
    if (r.reset) { next.baseline = { counts, at }; next.baselineAt = at; next.baselineReset = true; }
  }
  logs.chips = next; lsSet(key('chips'), next);
}

function onLine(raw) {
  const row = parseLine(raw, { bootMs: logs.bootMs });
  logs.received++;
  // Miner restarted while streaming: uptime in the lines jumps back.
  const last = [...buf.all()].reverse().find(r => r.uptimeMs != null);
  // Only early-boot lines count: the firmware may replay older buffered lines when the stream connects.
  if (row.uptimeMs != null && last && row.uptimeMs + 5000 < last.uptimeMs && row.uptimeMs < 180000) buf.push({ id: 'r' + (++rev), kind: 'restart', message: 'Miner restarted', receivedAt: row.receivedAt, noise: null });
  buf.push(row); scheduleRows();
  if (row.kind === 'log' && /nonce distribution/i.test(row.message)) onChipLine(row);
  const e = eventFromLog(row); if (e) addEvents([e]);
}

function open() {
  if (!wantOpen) return;
  try { ws = logSocket(onLine, s => { logs.state = s; if (s === 'open') { logs.connectedSince = Date.now(); backoff = 2000; } if (s === 'closed' || s === 'error') scheduleReconnect(); }); }
  catch { logs.state = 'error'; scheduleReconnect(); }
}
function scheduleReconnect() { if (!wantOpen || retry) return; retry = setTimeout(() => { retry = null; try { ws?.close(); } catch { } open(); }, backoff); backoff = Math.min(backoff * 2, 30000); }

export function startLogs() { if (wantOpen) return; wantOpen = true; open(); }
export function reconnectLogs() { try { ws?.close(); } catch { } clearTimeout(retry); retry = null; open(); }
export function clearLogs() { buf.clear(); logs.rows = []; }
export function clearEvents() { logs.events = []; saveEvents(); }

/** Called by the store after every successful /api/system/info poll. */
export function observeInfo(info, at = Date.now()) {
  const miner = String(info?.macAddr || info?.hostname || 'miner').replace(/[^\w:.-]/g, '');
  if (miner !== logs.miner) { logs.miner = miner; loadFor(miner); prevInfo = null; }
  const b = bootFromInfo(info, at); if (b != null) logs.bootMs = b;
  const r = diffInfo(prevInfo, info, at); prevInfo = r.state; addEvents(r.events);
}
export function noteOffline(at = Date.now()) {
  if (!prevInfo || prevInfo.offline) return;
  prevInfo = { ...prevInfo, offline: true };
  addEvents([{ t: at, severity: 'warn', category: 'system', code: 'offline', message: 'Miner stopped answering this browser (/api/system/info)' }]);
}

/** Chip balance: start measuring from the latest reading. */
export function startMeasuring() {
  if (!logs.chips) return;
  logs.chips = { ...logs.chips, baseline: { counts: logs.chips.counts.slice(), at: logs.chips.at }, baselineAt: logs.chips.at, baselineReset: false };
  lsSet(key('chips'), logs.chips);
}
export function stopMeasuring() { if (!logs.chips) return; logs.chips = { ...logs.chips, baseline: null, baselineAt: null, baselineReset: false }; lsSet(key('chips'), logs.chips); }
