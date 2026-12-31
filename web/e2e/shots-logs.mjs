// Costean OS (NexusL1) v1.0.4.4-costean.12: Diagnostics & Logs + Chip Balance checks and preview screenshots.
// DEMO mock only (SCENARIO=logs); never a real miner.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process'; import fs from 'node:fs';
const OUT = process.env.SCREENS || 'shots/logs'; fs.mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log(c ? '  ✓' : '  ✗', m); if (!c) fail++; };
const port = 8497; const srv = spawn('node', ['e2e/mock-server.mjs'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), SCENARIO: 'logs' } });
await new Promise(r => setTimeout(r, 800)); const URL = `http://127.0.0.1:${port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, acceptDownloads: true, timezoneId: 'America/Toronto' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  // Collect while on the dashboard, before Diagnostics is opened.
  await p.goto(URL + '#/dashboard'); await p.waitForTimeout(9000);
  ok((await p.locator('[data-testid=chip-balance-compact]').count()) === 1, 'dashboard: compact chip balance under the hash board');
  ok(/Last reading \w{3} \d\d, \d\d:\d\d:\d\d/.test(await p.textContent('[data-testid=chip-balance-compact]')), 'dashboard: compact chip balance shows last reading time');
  await p.screenshot({ path: `${OUT}/dashboard-chip-balance.png`, fullPage: true });
  await p.locator('[data-testid=chip-balance-compact]').screenshot({ path: `${OUT}/chip-balance-dashboard-compact.png` });
  await p.goto(URL + '#/diagnostics'); await p.waitForTimeout(1500);
  const view = await p.textContent('[data-testid=log-viewer]');
  ok(/\w{3} \d\d, \d\d:\d\d:\d\d/.test(view), 'logs: lines collected before opening Diagnostics, with date and time');
  ok(view.includes('hashrate: 1m:'), 'logs: useful history line visible by default');
  ok(!view.includes('mining.submit') && !view.includes('ping task') && !view.includes('http_cors') && !view.includes('tmp1075'), 'logs: noisy lines hidden by default');
  ok(view.includes('connection lost') && view.includes('demo fault line'), 'logs: warnings and errors stay visible');
  ok(!view.includes('[0;31m') && !view.includes('\u001b'), 'logs: ANSI codes stripped');
  const tl = await p.textContent('[data-testid=event-timeline-list]');
  ok(/fallback/i.test(tl), 'timeline: fallback event from /api/system/info: ' + tl.slice(0, 200));
  ok(/connection lost/.test(tl), 'timeline: warning log line recorded');
  ok((await p.textContent('[data-testid=events-note]')).includes('only recorded while this interface is open in a browser'), 'timeline: says events are only recorded while the interface is open');
  await p.screenshot({ path: `${OUT}/diagnostics-logs-default.png`, fullPage: true });
  await p.locator('[data-testid=chip-balance]').screenshot({ path: `${OUT}/chip-balance-panel.png` });
  // Chip balance
  const cb = await p.textContent('[data-testid=chip-balance]');
  ok((await p.locator('[data-testid^=cb-chip-]').count()) === 6, 'chip balance: one bar per chip (6)');
  ok(/not temperatures/.test(cb), 'chip balance: says work counts, not temperatures');
  ok((await p.locator('[data-testid=chip-balance] input, [data-testid=chip-balance] select').count()) === 0, 'chip balance: read-only, no tuning controls');
  await p.click('[data-testid=cb-start]'); await p.waitForTimeout(9000);
  ok((await p.locator('[data-testid^=cb-since-]').count()) === 6, 'chip balance: since-measuring view after Start measuring');
  const since5 = await p.textContent('[data-testid=cb-since-5]');
  ok(/behind/.test(since5), 'chip balance: slower demo chip 5 flagged behind since measuring: ' + since5.trim());
  await p.locator('[data-testid=chip-balance]').screenshot({ path: `${OUT}/chip-balance-measuring.png` });
  // Noise shown
  for (const k of ['shares', 'ping', 'power', 'web']) await p.check('[data-testid=toggle-' + k + ']');
  await p.waitForTimeout(500);
  const all = await p.textContent('[data-testid=log-viewer]');
  ok(all.includes('mining.submit') && all.includes('ping task') && all.includes('http_cors') && all.includes('power_management'), 'logs: toggles show noisy lines');
  await p.setViewportSize({ width: 1440, height: 1900 }); await p.waitForTimeout(800); await p.evaluate(() => { const b = document.querySelector('[data-testid=log-viewer]'); b.scrollTop = 0; }); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/diagnostics-logs-noise-shown.png` });
  // Filters
  await p.click('[data-testid=log-filters] button:has-text("Errors")'); await p.waitForTimeout(300);
  const errsOnly = await p.locator('[data-testid=log-viewer] .log-line').count();
  ok(errsOnly >= 1 && (await p.locator('[data-testid=log-viewer] .log-line:not(.lv-error)').count()) === 0, 'logs: Errors filter');
  await p.click('[data-testid=log-filters] button:has-text("All levels")');
  await p.fill('[data-testid=log-search]', 'nonce distribution'); await p.waitForTimeout(300);
  ok((await p.locator('[data-testid=log-viewer] .log-line').count()) >= 1 && !(await p.textContent('[data-testid=log-viewer]')).includes('mining.submit'), 'logs: search');
  await p.fill('[data-testid=log-search]', '');
  // Pause / resume
  await p.click('[data-testid=logs-pause]'); const c1 = await p.textContent('[data-testid=logs-counts]'); await p.waitForTimeout(5000);
  ok((await p.textContent('[data-testid=logs-counts]')) === c1 && /paused/.test(c1), 'logs: pause holds the view');
  await p.click('[data-testid=logs-pause]'); ok(!/paused/.test(await p.textContent('[data-testid=logs-counts]')), 'logs: resume');
  // Download
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-testid=logs-download]')]);
  const txt = fs.readFileSync(await dl.path(), 'utf8');
  ok(/\.txt$/.test(dl.suggestedFilename()) && txt.includes('=== EVENT TIMELINE') && txt.includes('mining.submit') && /\[\w{3} \d\d, \d\d:\d\d:\d\d\]/.test(txt), 'download: .txt with timeline and all lines incl. noise');
  fs.writeFileSync(`${OUT}/sample-download.txt`, txt);
  // Timeline persists across reload
  await p.reload(); await p.waitForTimeout(2500);
  ok(/fallback/i.test(await p.textContent('[data-testid=event-timeline-list]')), 'timeline: kept in localStorage across reload');
  ok((await p.locator('[data-testid=cb-since-1]').count()) === 1, 'chip balance: measuring baseline remembered across reload');
  // Mobile
  const m = await (await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Toronto' })).newPage();
  await m.goto(URL + '#/diagnostics'); await m.waitForTimeout(6000);
  ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile diagnostics: no horizontal overflow');
  await m.screenshot({ path: `${OUT}/diagnostics-logs-mobile.png`, fullPage: true });
  const w = await (await fetch(URL + '__writes')).json(); ok(w.length === 0, 'no writes to the miner at any point');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
} finally { await browser.close(); srv.kill(); }
console.log(fail ? `${fail} FAILED` : 'ALL OK'); process.exit(fail ? 1 : 0);
