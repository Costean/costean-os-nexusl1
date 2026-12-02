import { describe, it, expect } from 'vitest';
import { protoOf, setProto, applyPoolUrl, validateSv2Key, blankPool, editorFromInfo, rebalance, validateEditor, buildSave, saveSummary, PROTOCOLS, CHANNEL_TYPES } from '../src/lib/pools.js';
import { poolsPayload, withPools } from '../src/lib/model.js';
import { splitPatch, MODE_MULTI, MODE_FAILOVER } from '../src/lib/split.js';
import { decide, blankSchedule, blankWindow } from '../src/lib/schedule.js';
import { profilePatch } from '../src/lib/profiles.js';
const KEY = '9auqWEzQDVyd2oe1JVGFLMLHZtCo2FFqZwtKA5gd9xbuEu7PH72';   // 51 Base58 characters (format example only)
const P = (n, o = {}) => ({ url: `p${n}.example`, port: 3333 + n, user: `ltc1qx.w${n}`, enonceSubscribe: 0, tls: 0, protocol: 0, sv2AuthorityPubkey: '', sv2ChannelType: 0, weight: 25, ...o });
const info = (pools, st = {}, o = {}) => ({ maxPools: 4, pools, stratum: { poolMode: 0, poolBalance: 50, pools: [], ...st }, ...o });
const cardsOf = (...c) => c;
describe('protocol selection (stock fields: protocol 0/1, tls, enonceSubscribe, sv2AuthorityPubkey, sv2ChannelType)', () => {
  it('maps V1 / V1+TLS / V2 from the stock fields', () => { expect(protoOf({ protocol: 0, tls: 0 })).toBe('v1'); expect(protoOf({ protocol: 0, tls: 1 })).toBe('tls'); expect(protoOf({ protocol: 0, tls: true })).toBe('tls'); expect(protoOf({ protocol: 1, tls: 0 })).toBe('v2'); expect(PROTOCOLS.map(p => p[0])).toEqual(['v1', 'tls', 'v2']); expect(PROTOCOLS[2][1]).toMatch(/experimental/); });
  it('V2 is labelled experimental and extended is the default channel', () => { expect(CHANNEL_TYPES[0]).toEqual([0, 'Extended channel (default)']); expect(CHANNEL_TYPES[1][1]).toMatch(/experimental/); });
  it('switching protocol sets the right stock fields', () => {
    expect(setProto(P(1), 'tls')).toMatchObject({ protocol: 0, tls: true });
    expect(setProto(P(1, { tls: 1, enonceSubscribe: 1 }), 'v2')).toMatchObject({ protocol: 1, tls: false, enonceSubscribe: false, sv2ChannelType: 0 });
    expect(setProto(P(1, { protocol: 1, sv2ChannelType: 1 }), 'v2').sv2ChannelType).toBe(1);
    expect(setProto(P(1, { protocol: 1, sv2AuthorityPubkey: KEY }), 'v1')).toMatchObject({ protocol: 0, tls: false, sv2AuthorityPubkey: KEY });   // key is kept, never deleted
    const src = P(1); setProto(src, 'v2'); expect(src.protocol).toBe(0);   // pure
  });
  it('a pasted URL fills host, port and protocol', () => {
    expect(applyPoolUrl({ ...blankPool(), url: 'stratum+tcp://ltc.pool.example:3333' })).toMatchObject({ url: 'ltc.pool.example', port: 3333, protocol: 0, tls: false });
    expect(applyPoolUrl({ ...blankPool(), url: 'stratum+ssl://ltc.pool.example:443' })).toMatchObject({ url: 'ltc.pool.example', port: 443, protocol: 0, tls: true });
    expect(applyPoolUrl({ ...blankPool(), url: `stratum2+tcp://ltc.pool.example:3354/${KEY}` })).toMatchObject({ url: 'ltc.pool.example', port: 3354, protocol: 1, tls: false, sv2AuthorityPubkey: KEY });
    const plain = { ...blankPool(), url: 'ltc.pool.example' }; expect(applyPoolUrl(plain)).toBe(plain);
  });
  it('authority key: optional, Base58 format only', () => {
    expect(validateSv2Key('')).toBeNull(); expect(validateSv2Key(KEY)).toBeNull(); expect(validateSv2Key('0OIl' + KEY)).toMatch(/Base58/); expect(validateSv2Key('abc')).toMatch(/length/); expect(validateSv2Key('a'.repeat(64))).toMatch(/hex/);
  });
});
describe('editor model', () => {
  it('loads configured pools with their split; failover with one pool offers an empty fallback card (off)', () => {
    const e = editorFromInfo(info([P(1)])); expect(e.mode).toBe(MODE_FAILOVER); expect(e.cards.map(c => [c.on, c.sourceIndex, c.password])).toEqual([[true, 0, '*****'], [false, -1, '']]);
    const m = editorFromInfo(info([P(1, { weight: 40 }), P(2, { weight: 30 }), P(3, { weight: 20 }), P(4, { weight: 10 })], { poolMode: 1 })); expect(m.mode).toBe(MODE_MULTI); expect(m.cards.map(c => c.share)).toEqual([40, 30, 20, 10]);
    const b = editorFromInfo(info([P(1), P(2)], { poolMode: 1, poolBalance: 70 })); expect(b.cards.map(c => c.share)).toEqual([70, 30]);
  });
  it('empty stock slots are ignored', () => { const e = editorFromInfo(info([P(1), { ...P(2), url: '', user: '' }])); expect(e.cards.length).toBe(2); expect(e.cards[1].on).toBe(false); });
  it('rebalance: even, make-100, and giving a removed pool\'s share to the first', () => {
    const c = [{ on: true, share: 40 }, { on: true, share: 40 }, { on: true, share: 40 }]; rebalance(c, 'make100'); expect(c.map(x => x.share)).toEqual([34, 33, 33]);
    const d = [{ on: true, share: 50 }, { on: false, share: 20 }, { on: true, share: 30 }]; rebalance(d, 'fix'); expect(d.filter(x => x.on).map(x => x.share)).toEqual([70, 30]);
    const e = [{ on: true, share: 0 }, { on: true, share: 0 }, { on: true, share: 0 }, { on: true, share: 0 }]; rebalance(e, 'even'); expect(e.map(x => x.share)).toEqual([25, 25, 25, 25]);
  });
});
describe('validation', () => {
  const C = (n, o = {}) => ({ ...P(n), password: '*****', on: true, share: 25, sourceIndex: n - 1, ...o });
  it('split must total 100', () => { const v = validateEditor({ mode: MODE_MULTI, cards: [C(1, { share: 40 }), C(2, { share: 40 }), C(3, { share: 10 })] }); expect(v.split).toMatch(/90%.*100%/); expect(v.ok).toBe(false); expect(validateEditor({ mode: MODE_MULTI, cards: [C(1, { share: 40 }), C(2, { share: 30 }), C(3, { share: 20 }), C(4, { share: 10 })] }).ok).toBe(true); });
  it('two pools: 1-99 like the firmware slider; whole numbers only', () => { expect(validateEditor({ mode: MODE_MULTI, cards: [C(1, { share: 100 }), C(2, { share: 0 })] }).split).toMatch(/1-99/); expect(validateEditor({ mode: MODE_MULTI, cards: [C(1, { share: 33.5 }), C(2, { share: 66.5 })] }).split).toMatch(/whole/); });
  it('failover: at most a primary and one fallback; at least one pool', () => {
    expect(validateEditor({ mode: MODE_FAILOVER, cards: [C(1), C(2), C(3)] }).mode).toMatch(/Failover/); expect(validateEditor({ mode: MODE_FAILOVER, cards: [C(1, { on: false })] }).mode).toMatch(/at least one/i);
    expect(validateEditor({ mode: MODE_FAILOVER, cards: [C(1), C(2, { on: false, url: '' })] }).ok).toBe(true);
  });
  it('per-pool errors: host, user, V2 key; an off pool is not validated', () => {
    const v = validateEditor({ mode: MODE_FAILOVER, cards: [C(1, { url: 'stratum+tcp://x' }), C(2, { protocol: 1, sv2AuthorityPubkey: 'nope!' })] }); expect(v.perPool[0]).toMatch(/host only/); expect(v.perPool[1]).toMatch(/Base58/);
    expect(validateEditor({ mode: MODE_FAILOVER, cards: [C(1), C(2, { on: false, url: 'junk:x' })] }).ok).toBe(true);
  });
  it('warns (does not block) when every pool is V2 or two pools are identical', () => {
    const v = validateEditor({ mode: MODE_MULTI, cards: [C(1, { protocol: 1, share: 50 }), C(2, { protocol: 1, share: 50 })] }); expect(v.ok).toBe(true); expect(v.warnings.join(' ')).toMatch(/V1 or V1\+TLS pool/);
    expect(validateEditor({ mode: MODE_MULTI, cards: [C(1, { share: 50 }), C(1, { share: 50 })] }).warnings.join(' ')).toMatch(/same host/);
  });
  it('more pools than the miner supports is refused', () => { expect(validateEditor({ mode: MODE_MULTI, maxPools: 2, cards: [C(1, { share: 34 }), C(2, { share: 33 }), C(3, { share: 33 })] }).mode).toMatch(/up to 2/); });
});
describe('save payload (stock API)', () => {
  const four = info([P(1, { weight: 40 }), P(2, { weight: 30, protocol: 1, sv2AuthorityPubkey: KEY, sv2ChannelType: 1 }), P(3, { weight: 20, tls: 1 }), P(4, { weight: 10 })], { poolMode: 1, poolBalance: 63 });
  it('4 pools: poolMode 1, weights = %, unchanged pools keep all fields and send no password', () => {
    const e = editorFromInfo(four); const b = buildSave(four, e);
    expect(b.patch.poolMode).toBe(1); expect(b.patch.pools.map(p => p.weight)).toEqual([40, 30, 20, 10]); expect(b.patch.poolBalance).toBe(63);
    expect(b.patch.pools.map(p => p.sourceIndex)).toEqual([0, 1, 2, 3]); expect(b.patch.pools.every(p => !('password' in p))).toBe(true);
    expect(b.patch.pools[1]).toMatchObject({ protocol: 1, sv2AuthorityPubkey: KEY, sv2ChannelType: 1, tls: false }); expect(b.patch.pools[2]).toMatchObject({ protocol: 0, tls: true });
    expect(b.patch.pools).toEqual(poolsPayload(four));   // an untouched editor round-trips the miner's own pool block exactly
    expect(b.restart.needed).toBe(false); expect('restartRequired' in b.patch).toBe(false);
  });
  it('2 pools in split mode: poolBalance = pool 1 % and weights in step', () => {
    const two = info([P(1), P(2)], { poolMode: 1, poolBalance: 50 }); const e = editorFromInfo(two); e.cards[0].share = 70; e.cards[1].share = 30; const b = buildSave(two, e);
    expect(b.patch.poolBalance).toBe(70); expect(b.patch.pools.map(p => p.weight)).toEqual([70, 30]); expect(b.restart.needed).toBe(false);
  });
  it('reordering keeps sourceIndex (so the firmware keeps each pool\'s password) and the shares follow the pool', () => {
    const e = editorFromInfo(four); [e.cards[0], e.cards[2]] = [e.cards[2], e.cards[0]]; const b = buildSave(four, e);
    expect(b.patch.pools.map(p => p.sourceIndex)).toEqual([2, 1, 0, 3]); expect(b.patch.pools.map(p => p.url)).toEqual(['p3.example', 'p2.example', 'p1.example', 'p4.example']); expect(b.patch.pools.map(p => p.weight)).toEqual([20, 30, 40, 10]);
    expect(b.restart.needed).toBe(false);   // protocols per slot are unchanged (V1, V2, V1, V1), so the stock UI rule needs no restart
    const e2 = editorFromInfo(four); [e2.cards[1], e2.cards[2]] = [e2.cards[2], e2.cards[1]]; const b2 = buildSave(four, e2);
    expect(b2.restart.needed).toBe(true); expect(b2.restart.reasons.join()).toMatch(/pool 2 changes protocol \(V2 to V1\).*pool 3 changes protocol \(V1 to V2\)/);   // V2 moved to another slot: same rule as the stock UI
  });
  it('a pool switched off is dropped from the payload; count change = restart, restartRequired sent', () => {
    const e = editorFromInfo(four); e.cards[3].on = false; rebalance(e.cards, 'fix'); const b = buildSave(four, e);
    expect(b.patch.pools.length).toBe(3); expect(b.patch.pools.map(p => p.weight)).toEqual([50, 30, 20]); expect(b.dropped.length).toBe(1); expect(b.restart).toMatchObject({ needed: true }); expect(b.restart.reasons[0]).toMatch(/number of pools/); expect(b.patch.restartRequired).toBe(1);
    expect(saveSummary(four, e, b)).toMatch(/Restart needed/);
  });
  it('V1 -> V2 and V1 -> TLS: only the protocol change asks for a restart', () => {
    const one = info([P(1), P(2)]); let e = editorFromInfo(one); e.cards[1] = { ...e.cards[1], ...setProto(e.cards[1], 'v2'), sv2AuthorityPubkey: KEY }; let b = buildSave(one, e);
    expect(b.patch.pools[1]).toMatchObject({ protocol: 1, tls: false, enonceSubscribe: false, sv2AuthorityPubkey: KEY, sv2ChannelType: 0 }); expect(b.restart.needed).toBe(true); expect(b.restart.reasons.join()).toMatch(/pool 2 changes protocol \(V1 to V2\)/);
    e = editorFromInfo(one); e.cards[1] = { ...e.cards[1], ...setProto(e.cards[1], 'tls') }; b = buildSave(one, e); expect(b.patch.pools[1]).toMatchObject({ protocol: 0, tls: true }); expect(b.restart.needed).toBe(false);
  });
  it('adding a fallback to a one-pool failover miner: 2 pools, poolMode 0, restart (count)', () => {
    const one = info([P(1)]); const e = editorFromInfo(one); Object.assign(e.cards[1], { url: 'backup.example', user: 'ltc1q.b', on: true }); const b = buildSave(one, e);
    expect(b.patch).toMatchObject({ poolMode: 0, poolBalance: 50 }); expect(b.patch.pools.length).toBe(2); expect(b.patch.pools[1]).toMatchObject({ sourceIndex: -1, url: 'backup.example' }); expect(b.restart.reasons[0]).toMatch(/number of pools/);
  });
  it('a pasted password is sent, "*****" never is', () => { const one = info([P(1)]); const e = editorFromInfo(one); e.cards[0].password = 'secret'; expect(buildSave(one, e).patch.pools[0].password).toBe('secret'); e.cards[0].password = '*****'; expect('password' in buildSave(one, e).patch.pools[0]).toBe(false); });
  it('mode change failover <-> split needs a restart', () => { const two = info([P(1), P(2)]); const e = editorFromInfo(two); e.mode = MODE_MULTI; e.cards[0].share = 60; e.cards[1].share = 40; const b = buildSave(two, e); expect(b.patch).toMatchObject({ poolMode: 1, poolBalance: 60 }); expect(b.restart.reasons.join()).toMatch(/pool mode/); });
});
describe('profiles and schedules never wipe the pool settings', () => {
  const mixed = info([P(1, { weight: 40 }), P(2, { weight: 30, protocol: 1, sv2AuthorityPubkey: KEY, sv2ChannelType: 1 }), P(3, { weight: 20, tls: 1 }), P(4, { weight: 10 })], { poolMode: 1, poolBalance: 63 }, { frequency: 1300, coreVoltage: 1300, autoscreenoff: 0 });
  const asic = { defaultFrequency: 1300, defaultVoltage: 1300, absMaxFrequency: 1500, absMinVoltage: 1100, absMaxVoltage: 1400, ecoFrequency: 1100, ecoVoltage: 1200, frequencyOptions: [1000, 1100, 1200, 1300, 1350, 1400], voltageOptions: [1150, 1200, 1250, 1300, 1350, 1400] };
  it('a profile write carries the current 4-pool block unchanged (mode, balance, weights, protocols, keys, no passwords)', () => {
    const w = withPools(mixed, profilePatch('eco', asic, mixed)); expect(w).toMatchObject({ frequency: 1100, coreVoltage: 1200, poolMode: 1, poolBalance: 63 });
    expect(w.pools).toEqual(poolsPayload(mixed)); expect(w.pools.map(p => p.weight)).toEqual([40, 30, 20, 10]); expect(w.pools[1]).toMatchObject({ protocol: 1, sv2AuthorityPubkey: KEY, sv2ChannelType: 1 }); expect(w.pools.every(p => !('password' in p))).toBe(true);
  });
  it('a schedule patch contains no pool fields of its own, and the page adds the unchanged block', () => {
    const sched = { ...blankSchedule(), enabled: true, windows: [{ ...blankWindow(), on: true, days: 127, start: 0, end: 0, profile: 'eco', screen: 'autooff' }] };
    const d = decide({ sched, now: new Date('2026-12-02T20:00:00Z'), info: mixed, asic, last: null }); expect(d.type).toBe('patch');
    expect(Object.keys(d.patch).sort()).toEqual(['autoscreenoff', 'coreVoltage', 'frequency']); const w = withPools(mixed, d.patch);
    expect(w.pools).toEqual(poolsPayload(mixed)); expect(w.poolMode).toBe(1);
  });
  it('splitPatch for failover keeps balance and weights', () => { const fo = splitPatch(MODE_FAILOVER, poolsPayload(mixed), [], 63); expect(fo.pools.map(p => p.weight)).toEqual([40, 30, 20, 10]); expect(fo.poolBalance).toBe(63); });
});
