import { describe, it, expect } from 'vitest';
import { stripAnsi, parseLine, bootFromInfo, timeText, fmtClock, noiseGroup, createBuffer, filterRows, buildExport } from '../src/lib/logs.js';
import { diffInfo, eventFromLog, pushEvents, filterEvents } from '../src/lib/events.js';
import { parseNonceLine, balance, sinceBaseline } from '../src/lib/chipbalance.js';

const UP = 1783871841;
const boot = new Date(2026, 11, 7, 10, 0, 0).getTime();
const line = (s, o = {}) => parseLine(s, { bootMs: boot, ...o });

describe('log parsing', () => {
  it('strips ANSI colour codes, including bare SGR tokens', () => {
    expect(stripAnsi('\u001b[0;31mE (5) x: bad\u001b[0m')).toBe('E (5) x: bad');
    expect(stripAnsi('[0;32mI (5) x: ok[0m')).toBe('I (5) x: ok');
  });
  it('parses level, uptime, tag and message', () => {
    const r = line('I (' + UP + ') stratum task (Pri): message result accepted');
    expect(r).toMatchObject({ level: 'info', uptimeMs: UP, tag: 'stratum task (Pri)', message: 'message result accepted', category: 'pool' });
    expect(line('\u001b[0;33mW (10) stratum task (Pri): something\u001b[0m')).toMatchObject({ level: 'warn', tag: 'stratum task (Pri)' });
  });
  it('gives each line a real date and time from uptime and uptimeSeconds', () => {
    const receivedAt = boot + 1783872 * 1000 + 400;
    const b = bootFromInfo({ uptimeSeconds: 1783872 }, receivedAt);
    expect(b).toBe(boot + 400);
    const r = parseLine('I (' + UP + ') history: hashrate: 1m:307.819MH', { bootMs: b });
    expect(timeText(r, b)).toBe(fmtClock(boot + 400 + UP));
    expect(timeText(r, b)).toMatch(/^Dec 28, \d\d:\d\d:\d\d$/);
    expect(timeText(r, null)).toMatch(/^up 20d /);
  });
  it('keeps lines that are not in the usual format', () => {
    expect(line('plain text')).toMatchObject({ kind: 'raw', message: 'plain text' });
  });
});

describe('noise groups', () => {
  const cases = [
    ['I (1) stratum_api: tx: {"id": 8554, "method": "mining.submit", "params": ["USER.1", "8dc7"]}', 'shares'],
    ['I (1) stratum task (Pri): rx: {"error":null,"id":8554,"result":true}', 'shares'],
    ['I (1) stratum task (Pri): message result accepted', 'shares'],
    ['I (1) ping task (pri): 64 bytes from 192.0.2.1: icmp_seq=5 ttl=49 time=31 ms', 'ping'],
    ['I (1) ping task (pri): Recent 15-min packet loss: 0.0%', 'ping'],
    ['I (1) NexusL1: tmp1075 vs tps: 56.62 vs 80.00 (diff: 23.38)', 'power'],
    ['I (1) power_management: vin: 11.70, iin: 6.80, pin: 79.54', 'power'],
    ['I (1) power_management: Temperature 0: 60.25 C', 'power'],
    ['I (1) http_cors: Client IP: 192.0.2.10', 'web'],
    ['I (1) http_cors: allowed: both IPs private', 'web'],
  ];
  it('classifies the repeating lines', () => { for (const [s, g] of cases) expect(line(s).noise, s).toBe(g); });
  it('does not hide useful lines', () => {
    expect(line('I (1) history: hashrate: 1m:307.819MH  10m:315.876MH').noise).toBe(null);
    expect(line('I (1) history: nonce distribution: 1/2/3/4/5/6').noise).toBe(null);
  });
  it('never treats warnings or errors as noise', () => {
    expect(noiseGroup('power_management', 'overheat', 'warn')).toBe(null);
    expect(line('E (1) http_cors: failure').noise).toBe(null);
    expect(line('W (1) ping task (pri): loss').noise).toBe(null);
  });
  it('hides noise by default, shows it with toggles, keeps warnings visible', () => {
    const rows = [...cases.map(([s]) => line(s)), line('I (1) history: hashrate: x'), line('W (1) ping task (pri): loss'), line('E (1) power_management: fault')];
    const d = filterRows(rows, {});
    expect(d.hiddenTotal).toBe(10); expect(d.visible.map(r => r.message)).toEqual(['hashrate: x', 'loss', 'fault']);
    expect(filterRows(rows, { show: { shares: true, ping: true, power: true, web: true } }).visible.length).toBe(13);
    expect(filterRows(rows, { show: { ping: true } }).hidden).toMatchObject({ ping: 0, shares: 3 });
    expect(filterRows(rows, { level: 'warn' }).visible.length).toBe(2);
    expect(filterRows(rows, { level: 'error' }).visible.length).toBe(1);
    expect(filterRows(rows, { category: 'asic' }).visible.map(r => r.tag)).toEqual(['history']);
    expect(filterRows(rows, { search: 'FAULT' }).visible.length).toBe(1);
  });
});

describe('buffer', () => {
  it('drops noise first so useful lines survive a flood of noise', () => {
    const b = createBuffer({ useful: 50, noise: 100 });
    b.push(line('W (1) stratum task (Pri): important warning'));
    for (let k = 0; k < 2000; k++) b.push(line('I (' + (k + 2) + ') ping task (pri): 64 bytes'));
    for (let k = 0; k < 40; k++) b.push(line('I (' + k + ') history: hashrate: ' + k));
    const all = b.all();
    expect(all.some(r => r.message === 'important warning')).toBe(true);
    expect(all.filter(r => r.tag === 'history').length).toBe(40);
    expect(b.counts().noise).toBeLessThanOrEqual(100);
  });
  it('caps useful lines when there is no noise', () => {
    const b = createBuffer({ useful: 10, noise: 5 });
    for (let k = 0; k < 30; k++) b.push(line('I (' + k + ') history: hashrate: ' + k));
    expect(b.all().length).toBe(10); expect(b.all()[0].message).toBe('hashrate: 20');
  });
});

describe('event timeline from /api/system/info', () => {
  const base = { uptimeSeconds: 100000, lastResetReason: 'Power on', shutdown: false, frequency: 1300, coreVoltage: 1300, temp: 57, overheat_temp: 70, pools: [{ url: 'pool.example', port: 3333, user: 'USER.1' }], stratum: { poolMode: 0, usingFallback: false, pools: [{ connected: true }] } };
  it('records the boot and reset reason on first sight', () => {
    const r = diffInfo(null, base, 1000);
    expect(r.events[0]).toMatchObject({ code: 'boot', category: 'system' }); expect(r.events[0].message).toContain('last reset reason: Power on');
  });
  it('detects a restart from uptime going back', () => {
    const a = diffInfo(null, base).state;
    const r = diffInfo(a, { ...base, uptimeSeconds: 12, lastResetReason: 'Panic' });
    expect(r.events[0]).toMatchObject({ code: 'restart', severity: 'warn' });
  });
  it('detects fallback, pool drops, shutdown, overheat, profile and pool changes', () => {
    let s = diffInfo(null, base).state;
    let r = diffInfo(s, { ...base, stratum: { ...base.stratum, usingFallback: true } }); s = r.state;
    expect(r.events.map(e => e.code)).toEqual(['fallback']);
    r = diffInfo(s, { ...base, stratum: { ...base.stratum, pools: [{ connected: false }] } }); s = r.state;
    expect(r.events.map(e => e.code)).toContain('pool-down');
    r = diffInfo(s, { ...base, shutdown: true, temp: 69, stratum: { ...base.stratum, pools: [{ connected: false }] } }); s = r.state;
    expect(r.events[0]).toMatchObject({ code: 'overheat', severity: 'error' });
    r = diffInfo(s, { ...base, frequency: 1200, stratum: { ...base.stratum, pools: [{ connected: false }] } }); s = r.state;
    expect(r.events.map(e => e.code)).toEqual(['resume', 'overheat-clear', 'profile']);
    r = diffInfo(s, { ...base, frequency: 1200, pools: [{ url: 'other.example', port: 3333, user: 'USER.1' }] });
    expect(r.events.map(e => e.code)).toEqual(['pool-up', 'pool-change']);
  });
  it('warns when the ASIC temperature gets within 3 °C of the limit', () => {
    const s = diffInfo(null, base).state;
    expect(diffInfo(s, { ...base, temp: 68 }).events[0].code).toBe('overheat-near');
  });
  it('turns warning and error log lines into events and bounds the list', () => {
    expect(eventFromLog(line('I (1) history: x'))).toBe(null);
    expect(eventFromLog(line('W (1000) stratum task (Pri): pool.example: connection lost'))).toMatchObject({ severity: 'warn', category: 'pool' });
    let list = []; for (let k = 0; k < 250; k++) list = pushEvents(list, [{ t: k * 1000, code: 'c' + k, message: 'm' + k }]);
    expect(list.length).toBe(200);
    const d = pushEvents([], [{ t: 1, code: 'a', message: 'x' }, { t: 2, code: 'a', message: 'x' }]); expect(d.length).toBe(1);
    expect(filterEvents([{ category: 'pool' }, { category: 'system' }], 'pool').length).toBe(1);
  });
});

describe('export', () => {
  it('writes timeline and all lines with times, noise included', () => {
    const txt = buildExport({ events: [{ t: boot, severity: 'warn', category: 'pool', message: 'Switched to the fallback pool' }], rows: [line('I (' + UP + ') ping task (pri): 64 bytes')], bootMs: boot, miner: 'nexus' });
    expect(txt).toContain('=== EVENT TIMELINE'); expect(txt).toContain('Switched to the fallback pool');
    expect(txt).toMatch(/\[Dec 28, \d\d:\d\d:\d\d\] \[INFO\] ping task \(pri\): 64 bytes/);
  });
});

describe('chip balance', () => {
  const sample = [352602, 353114, 351960, 351972, 352610, 351327];
  it('parses the nonce distribution line', () => {
    expect(parseNonceLine('nonce distribution: 352602/353114/351960/351972/352610/351327')).toEqual(sample);
    expect(parseNonceLine('hashrate: 1m:307MH')).toBe(null);
  });
  it('computes share and difference from average; even chips are not flagged', () => {
    const b = balance(sample);
    expect(b.chips.length).toBe(6); expect(b.even).toBeCloseTo(16.667, 2);
    expect(b.chips.reduce((a, c) => a + c.share, 0)).toBeCloseTo(100, 6);
    expect(b.chips[1].diffPct).toBeGreaterThan(0); expect(b.chips[5].diffPct).toBeLessThan(0);
    expect(b.behind).toEqual([]);
  });
  it('flags a chip clearly behind', () => {
    const b = balance([100000, 100000, 100000, 100000, 90000, 100000]);
    expect(b.behind).toEqual([5]);
    expect(balance([10, 10, 10, 10, 2, 10]).behind).toEqual([]); // too few counts to judge
  });
  it('measures since a baseline by difference and detects a restart', () => {
    const r = sinceBaseline(sample, sample.map((c, k) => c + (k === 2 ? 50 : 100)));
    expect(r.delta).toEqual([100, 100, 50, 100, 100, 100]); expect(r.reset).toBe(false);
    expect(balance(r.delta, { minTotal: 300 }).behind).toEqual([3]);
    expect(sinceBaseline(sample, [5, 5, 5, 5, 5, 5])).toEqual({ delta: null, reset: true });
    expect(sinceBaseline(null, sample).delta).toBe(null);
  });
});
