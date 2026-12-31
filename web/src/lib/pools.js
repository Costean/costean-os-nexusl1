// Pool editor logic for the stock NexusL1 v1.0.4.4 API (pure, unit-tested).
//
// Verified against the stock BitLuck web UI and firmware strings (nexus.v1.0.4.4):
//  - PATCH /api/system carries   pools[] { sourceIndex, url, port, user, password?, enonceSubscribe, tls,
//                                          protocol (0 = Stratum V1, 1 = Stratum V2), sv2AuthorityPubkey, sv2ChannelType, weight }
//                                poolMode (0 failover, 1 "Simultaneous Multi-Pool (1-4 Pools)") and poolBalance (0-100, UI slider 1-99).
//  - maxPools = 4 (GET /api/system/info). Pool order in the array is the pool order (primary first).
//  - Stock UI: weight is a "relative share of jobs; weights do not need to total 100" (shown for 3-4 pools in poolMode 1);
//    exactly 2 pools use poolBalance (pool 1 %, pool 2 = rest). Extra pools can only be added in poolMode 1.
//  - Stock UI: TLS and extranonce-subscribe are shown for V1 pools only; the SV2 authority key (optional, Base58) for V2 only.
//  - Stock UI "restart required" rule: the pool count changed, a pool's protocol changed (by slot), or poolMode changed.
//    Weight / balance changes apply immediately.
//  - sourceIndex = the slot a pool had when loaded (-1 for a new pool). The firmware uses it to keep a pool's stored password
//    when the password is omitted, so it must NEVER be renumbered when pools are re-ordered or removed.
//  - There is NO per-pool "enabled" field and the stock UI never shows sv2ChannelType (0 = extended, 1 = standard: order of the
//    stock translation strings, and the same values the NerdQAxe+ firmware lineage uses). An "off" pool is therefore simply not
//    saved (removed from the miner) - see buildSave().
import { poolsPayload, validatePool } from './model.js';
import { MODE_FAILOVER, MODE_MULTI, MAX_POOLS, evenSplit, normalize, splitFromInfo, splitError, splitPatch } from './split.js';

export const PROTOCOLS = [['v1', 'Stratum V1'], ['tls', 'Stratum V1 over TLS'], ['v2', 'Stratum V2 (experimental)']];
export const CHANNEL_TYPES = [[0, 'Extended channel (default)'], [1, 'Standard channel (experimental)']];
export const protoOf = p => (+p?.protocol === 1 ? 'v2' : (p?.tls === true || p?.tls == 1) ? 'tls' : 'v1');
export const protoLabel = p => ({ v1: 'Stratum V1', tls: 'V1 + TLS', v2: 'Stratum V2' })[protoOf(p)];
/** Switch a pool's protocol. V2 is already Noise-encrypted, so the V1-only TLS / extranonce flags are cleared for it. */
export function setProto(p, v) {
  const o = { ...p };
  if (v === 'v2') { o.protocol = 1; o.tls = false; o.enonceSubscribe = false; o.sv2ChannelType = o.sv2ChannelType === 1 ? 1 : 0; }
  else { o.protocol = 0; o.tls = v === 'tls'; }
  return o;
}
/** Paste "stratum+tcp://host:3333", "stratum+ssl://host:443" or "stratum2+tcp://host:3333/<authority key>" into the host box. */
export function applyPoolUrl(p) {
  const m = /^\s*(stratum2?)\+(tcp|ssl|tls)(?:\+tcp)?:\/\/([^\s/:]+)(?::(\d{1,5}))?(?:\/([1-9A-HJ-NP-Za-km-z]+))?\s*$/i.exec(p?.url || '');
  if (!m) return p;
  const v2 = m[1].toLowerCase() === 'stratum2'; let o = { ...p, url: m[3] }; if (m[4]) o.port = +m[4];
  o = setProto(o, v2 ? 'v2' : (m[2].toLowerCase() === 'tcp' ? 'v1' : 'tls')); if (v2 && m[5]) o.sv2AuthorityPubkey = m[5];
  return o;
}
/** The authority key is optional on the stock firmware ("Optional Base58-encoded key"). Format check only (Base58 characters, plausible length). */
export function validateSv2Key(k) {
  k = String(k ?? '').trim(); if (!k) return null;
  if (/^[0-9a-f]{64}$/i.test(k)) return 'This looks like a hex key; the firmware expects the Base58 form';
  if (!/^[1-9A-HJ-NP-Za-km-z]+$/.test(k)) return 'Not Base58 (only letters and digits, no 0 O I l, no spaces)';
  if (k.length < 40 || k.length > 64) return 'Wrong length for an authority key (about 50 characters)';
  return null;
}
export const blankPool = () => ({ sourceIndex: -1, url: '', port: 3333, user: '', password: '', enonceSubscribe: false, tls: false, protocol: 0, sv2AuthorityPubkey: '', sv2ChannelType: 0, weight: 25 });

/**
 * Editor cards from the miner's info. Every configured pool becomes a card (`on` = saved on the miner now, `share` = its split %).
 * Failover with a single pool also gets an empty, switched-off "fallback" card so a backup can be added.
 */
export function editorFromInfo(info) {
  const all = poolsPayload(info).map(p => ({ ...p, password: '*****' }));
  const used = all.filter(p => p.url || p.user);
  const n = Math.max(1, used.length); const split = splitFromInfo(info, n);
  const cards = used.map((p, k) => ({ ...p, on: true, share: split[k] ?? 0 }));
  if (!cards.length) cards.push({ ...blankPool(), password: '', on: true, share: 100 });
  const mode = info?.stratum?.poolMode === 1 ? MODE_MULTI : MODE_FAILOVER;
  if (mode === MODE_FAILOVER && cards.length === 1) cards.push({ ...blankPool(), on: false, share: 0 });   // room for a fallback
  return { mode, cards };
}
export const enabled = cards => cards.filter(c => c.on);
/** Re-balance shares after pools were switched on/off, added or removed: removed share goes to the first remaining pool, new ones start even. */
export function rebalance(cards, kind) {
  const on = cards.filter(c => c.on); if (!on.length) return cards;
  if (kind === 'even' || on.length === 1) { const s = evenSplit(on.length); on.forEach((c, k) => c.share = s[k]); return cards; }
  const tot = on.reduce((a, c) => a + (+c.share || 0), 0);
  if (kind === 'make100') { const s = normalize(on.map(c => +c.share || 0)); on.forEach((c, k) => c.share = s[k]); return cards; }
  if (tot !== 100) {   // a pool left: its share goes to the first remaining pool; if that cannot work, scale everything to 100
    const first = (+on[0].share || 0) + (100 - tot), cap = on.length === 2 ? 99 : 100;
    if (first >= 1 && first <= cap) on[0].share = first; else { const s = normalize(on.map(c => +c.share || 0)); on.forEach((c, k) => c.share = s[k]); }
  }
  return cards;
}
const same = (a, b) => a.url.trim().toLowerCase() === b.url.trim().toLowerCase() && +a.port === +b.port && a.user.trim() === b.user.trim();
/** { perPool: [msg|null per card], split, mode, warnings, ok } for the current editor state. */
export function validateEditor({ mode, cards, maxPools = MAX_POOLS }) {
  const on = enabled(cards); const per = cards.map(c => c.on ? (validatePool(c) || (+c.protocol === 1 ? validateSv2Key(c.sv2AuthorityPubkey) : null)) : null);
  const out = { perPool: per, split: null, mode: null, warnings: [] };
  if (!on.length) out.mode = 'Switch at least one pool on';
  else if (on.length > maxPools) out.mode = `This miner supports up to ${maxPools} pools`;
  else if (mode === MODE_FAILOVER && on.length > 2) out.mode = `Failover uses a primary and one fallback. Switch ${on.length === 3 ? 'one pool' : 'two pools'} off or choose the multi-pool split.`;
  if (mode === MODE_MULTI && on.length > 0) out.split = splitError(on.map(c => c.share), MODE_MULTI);
  on.forEach((c, k) => on.slice(0, k).some(d => same(c, d)) && out.warnings.push(`Pool ${cards.indexOf(c) + 1} is the same host, port and user as another enabled pool.`));
  if (on.length && on.every(c => +c.protocol === 1)) out.warnings.push('Every enabled pool uses Stratum V2 (experimental). Keep at least one V1 or V1+TLS pool so work keeps flowing if V2 setup fails.');
  if (on.length && +on[0].protocol === 1 && mode === MODE_FAILOVER && !on[1]) out.warnings.push('The primary pool is Stratum V2 (experimental) and there is no V1 fallback.');
  out.ok = !out.mode && !out.split && per.every(x => !x);
  return out;
}
/**
 * What to PATCH, and whether the stock UI's rules call for a restart.
 * Multi: 2 pools -> poolBalance = pool 1 % AND weights in step (so a firmware reading either value sees the same split);
 *        3-4 pools -> per-pool weight = %. Failover keeps poolBalance and the weights as they are.
 */
export function buildSave(info, { mode, cards }) {
  const on = enabled(cards); const ps = poolsPayload(info, on.map(c => { const { on: _o, share: _s, ...p } = c; return p; }));
  const patch = splitPatch(mode, ps, on.map(c => +c.share), info?.stratum?.poolBalance);
  const orig = info?.pools?.length ? info.pools : [{ url: info?.stratumURL, protocol: info?.stratumProtocol }];
  const origConfigured = orig.filter(p => p.url || p.user).length;
  const reasons = [];
  if (patch.pools.length !== origConfigured) reasons.push('the number of pools changes');
  patch.pools.forEach((p, k) => { if ((+p.protocol || 0) !== (+(orig[k]?.protocol) || 0)) reasons.push(`pool ${k + 1} changes protocol (${(+(orig[k]?.protocol) || 0) === 1 ? 'V2' : 'V1'} to ${+p.protocol === 1 ? 'V2' : 'V1'})`); });
  if (patch.poolMode !== (info?.stratum?.poolMode ?? 0)) reasons.push('the pool mode changes');
  const restart = { needed: reasons.length > 0, reasons };
  if (restart.needed) patch.restartRequired = 1;
  return { patch, restart, dropped: cards.filter(c => !c.on && c.sourceIndex >= 0) };
}
/** Human summary for the confirm dialog (no passwords). */
export function saveSummary(info, { mode, cards }, b) {
  const on = enabled(cards); const L = [];
  L.push(mode === MODE_MULTI ? `Mode: multi-pool split (${on.length} pool${on.length > 1 ? 's' : ''})` : 'Mode: failover (primary, then fallback)');
  on.forEach((c, k) => L.push(`${mode === MODE_MULTI ? `Pool ${k + 1}: ${c.share}%` : k === 0 ? 'Primary' : 'Fallback'}  ${c.url}:${c.port}  [${protoLabel(c)}${+c.protocol === 1 ? ', ' + (c.sv2ChannelType === 1 ? 'standard' : 'extended') + ' channel' : ''}]`));
  if (mode === MODE_MULTI && on.length === 2) L.push('Saved as the stock pool balance (and matching weights).');
  if (mode === MODE_MULTI && on.length > 2) L.push('Saved as the stock per-pool weights (relative share of jobs, totalling 100).');
  if (b.dropped.length) L.push(`Removed from the miner: ${b.dropped.map(c => c.url || 'unnamed pool').join(', ')}`);
  L.push(b.restart.needed ? `Restart needed: ${b.restart.reasons.join('; ')}.` : 'No restart needed (weights and balance apply immediately).');
  return L.join('\n');
}
