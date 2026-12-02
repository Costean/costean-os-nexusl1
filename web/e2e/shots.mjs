// Costean OS (NexusL1) v1.0.4.4-costean.11 web UI: screenshots + checks against the DEMO mock only (never a real miner).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process'; import fs from 'node:fs';
const OUT = process.env.SCREENS || 'shots/main'; fs.mkdirSync(OUT, { recursive: true });
let fail = 0; const ok = (c, m) => { console.log(c ? '  ✓' : '  ✗', m); if (!c) fail++; };
async function withMock(scenario, port, fn, extraEnv = {}) {
  const srv = spawn('node', ['e2e/mock-server.mjs'], { stdio: 'ignore', env: { ...process.env, PORT: String(port), SCENARIO: scenario, ...extraEnv } });
  await new Promise(r => setTimeout(r, 700)); const URL = `http://127.0.0.1:${port}/`;
  const v = await (await fetch(URL + 'version.json')).json(); if (v.www !== (extraEnv.SERVED_WWW_VERSION || '1.0.4.4-costean.11')) throw new Error('port ' + port + ' is serving another build: ' + v.www);
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  try { await fn(browser, URL); } finally { await browser.close(); srv.kill(); }
}
const writes = async URL => (await (await fetch(URL + '__writes')).json());
const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const confirm = async p => { await p.waitForSelector('[data-testid=confirm]'); await p.click('[data-testid=confirm-ok]'); await p.waitForTimeout(700); };
await withMock('normal', 8491, async (browser, URL) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } }); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await page.goto(URL); await page.waitForSelector('[data-testid=demo]'); await page.waitForTimeout(16000);
  const navs = await page.locator('nav a').allTextContents();
  ok(JSON.stringify(navs.map(s => s.replace(/^\W+/, '').replace(/\d+$/, '').trim())) === JSON.stringify(['Dashboard', 'Mining & Tuning', 'Profiles', 'Schedules', 'History', 'Pools & Stratum', 'Thermal & Safe Mode', 'Block Found', 'Swarm', 'InfluxDB & Alerts', 'System & Network', 'Diagnostics & Logs', 'Update & Recovery']), 'nav = Costean page set incl. Profiles / Schedules / History: ' + navs.length);
  const shots = [
    ['web-01-dashboard', 'dashboard', async p => { const t = await p.textContent('body'); const mx = await p.textContent('[data-testid=matrix]');
      return t.includes('MH/s') && !t.includes('TH/s') && (await p.locator('.chip').count()) === 0 && /^5[67]\.\d/.test(await p.textContent('[data-testid=board-temp]')) && (await p.textContent('[data-testid=chip-count]')).includes('6 × BM1491')
        && (await p.textContent('.pill.mono')).includes('×6') && !/×\s?4|4 chips|Chip [1-6]|hottest|Chip max/.test(t) && !/(^|[^0-9])0\.0\s*°C/.test(mx) && (await p.textContent('[data-testid=ui-version]')).includes('1.0.4.4-costean.11') && t.includes('VR temp')
        && (await p.locator('[data-testid=summary-strip]').count()) === 1 && /^\d+/.test(await p.textContent('[data-testid=health-score]')) && (await p.textContent('[data-testid=insights]')).includes('All checks passed') && (await p.textContent('[data-testid=pool-split-card]')).includes('% loss'); }],
    ['web-02-mining', 'mining', async p => (await p.textContent('[data-testid=mode-pill]')).includes('STOCK | 1300 MHz | 1300 mV')],
    ['web-02b-profiles', 'profiles', async p => (await p.textContent('[data-testid=active-profile]')) === 'Stock' && (await p.textContent('[data-testid=profile-eco]')).includes('1100') && (await p.textContent('[data-testid=profile-turbo]')).includes('1350') && await p.locator('[data-testid=apply-stock]').isDisabled()],
    ['web-02c-schedules', 'schedules', async p => (await p.textContent('[data-testid=sched-banner]')).includes("Schedules run from this page; keep a browser tab open on an always-on device. The miner itself can't run them.") && (await p.textContent('[data-testid=sched-now]')).includes('off') && (await p.inputValue('[data-testid=sched-tz]')) === 'America/New_York' && /\w{3} \d\d:\d\d/.test(await p.textContent('[data-testid=sched-clock]'))],
    ['web-02d-history', 'history', async p => { await p.waitForTimeout(1500); return (await p.locator('[data-testid=hist-summary] .big').first().textContent()).includes('MH/s') && (await p.locator('.chart svg').count()) >= 2 && !(await p.textContent('body')).includes('Collecting data'); }],
    ['web-03-pools', 'pools', async p => (await p.locator('[data-testid^=pool-]').count()) >= 2 && (await p.locator('[data-testid=pool-3]').count()) === 0 && (await p.textContent('body')).includes('Fallback pool')],
    ['web-04-thermal', 'thermal', async p => (await p.locator('[data-testid=safe-card]').count()) === 1 && (await p.locator('[data-testid=thermal-no-perchip]').count()) === 1 && (await p.locator('[data-testid=lcd-card]').count()) === 1],
    ['web-05-block-found', 'block', async p => (await p.textContent('[data-testid=block-state]')).includes('HUNTING')],
    ['web-06-swarm', 'swarm', async p => (await p.textContent('[data-testid=swarm]')).includes('6× BM1491')],
    ['web-07-alerts', 'influx', async p => (await p.locator('[data-testid=alerts]').count()) === 1 && (await p.locator('[data-testid=influx]').count()) === 1 && await p.locator('[data-testid=al-block]').isChecked()],
    ['web-08-network', 'network', async p => (await p.textContent('[data-testid=sys-model]')).includes('6× BM1491') && !(await p.textContent('[data-testid=sys-model]')).includes('asicCount')],
    ['web-09-diagnostics', 'diagnostics', async p => (await p.textContent('[data-testid=diag-health]')).includes('All checks passed')],
    ['web-10-update', 'update', async p => (await p.textContent('[data-testid=recovery]')).includes('/recovery') && (await p.locator('[data-testid=backup]').count()) === 1 && (await p.locator('[data-testid=otp]').count()) === 1],
  ];
  for (const [name, hash, check] of shots) { await page.goto(URL + '#/' + hash); await page.waitForTimeout(1500); if (check) ok(await check(page), name); ok(await noOverflow(page), name + ' no horizontal overflow'); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); }
  const body = await page.textContent('body'); ok(!/nerd|octaxe|nexus miner|raspberry|\bpi\b/i.test(body), 'no other-firmware branding in UI text');
  ok((await page.locator('footer').count()) === 0, 'no footer / licence line in UI');
  ok((await writes(URL)).length === 0, 'browsing sends no writes');
  // tuning: cancel -> nothing; above-stock needs phrase; confirm -> one PATCH incl. unchanged pools, no password
  await page.goto(URL + '#/mining'); await page.waitForTimeout(800);
  await page.selectOption('[data-testid=freq]', '1350'); await page.click('[data-testid=apply-tune]'); await page.waitForSelector('[data-testid=confirm]');
  await page.screenshot({ path: `${OUT}/web-11-confirm-above-stock.png` });
  ok(await page.locator('[data-testid=confirm-ok]').isDisabled(), 'above-stock confirm disabled until phrase typed');
  await page.click('text=Cancel'); await page.waitForTimeout(300); ok((await writes(URL)).length === 0, 'cancel sends nothing');
  await page.selectOption('[data-testid=freq]', '1200'); await page.click('[data-testid=apply-tune]'); await confirm(page);
  let w = await writes(URL); ok(w.length === 1 && w[0].method === 'PATCH' && w[0].path === '/api/system' && w[0].body.frequency === 1200 && Array.isArray(w[0].body.pools) && w[0].body.pools[0].url === 'demo-ltc-pool.example' && !('password' in w[0].body.pools[0]), 'tuning PATCH carries change + unchanged pools, no password');
  // pools: add a fallback (auto-switches on when a host is typed), switch to split 70/30
  await page.goto(URL + '#/pools'); await page.waitForTimeout(1000);
  ok((await page.locator('[data-testid=pool-on-2]').isChecked()) === false, 'pools: empty fallback card starts switched off');
  await page.fill('[data-testid=host-2]', 'demo-backup.example'); await page.dispatchEvent('[data-testid=host-2]', 'change'); await page.fill('[data-testid=user-2]', 'ltc1qDEMOdemo.backup');
  ok(await page.locator('[data-testid=pool-on-2]').isChecked(), 'pools: typing a host switches the card on');
  await page.click('[data-testid=mode-multi]'); await page.fill('[data-testid=split-1]', '70'); await page.fill('[data-testid=split-2]', '30'); await page.waitForTimeout(200);
  ok((await page.textContent('[data-testid=split-total]')).trim() === '100%', 'pools: split total 100%');
  await page.click('[data-testid=save-pools]'); await page.waitForSelector('[data-testid=confirm]'); await page.screenshot({ path: `${OUT}/web-12-pools-confirm.png` }); await page.click('[data-testid=confirm-ok]'); await page.waitForTimeout(900);
  w = await writes(URL); const pw = w.filter(x => x.path === '/api/system').pop();
  ok(pw.body.poolMode === 1 && pw.body.poolBalance === 70 && pw.body.pools.length === 2 && pw.body.pools[1].url === 'demo-backup.example' && JSON.stringify(pw.body.pools.map(p => p.weight)) === '[70,30]' && !('password' in pw.body.pools[0]) && pw.body.restartRequired === 1, 'split PATCH: 2 pools, poolMode 1, poolBalance 70 + weights 70/30, restartRequired');
  await page.waitForSelector('[data-testid=confirm]'); ok((await page.textContent('[data-testid=confirm]')).includes('Restart the miner now'), 'pools: asks to restart after a pool-count/mode change'); await page.click('[data-testid=confirm] button:text-is("Cancel")'); await page.waitForTimeout(300);
  ok(!(await writes(URL)).some(x => x.path === '/api/system/restart'), 'pools: Cancel on the restart prompt sends no restart');
  // alerts: toggle + webhook -> POST /api/alert/update with stock field names
  await page.goto(URL + '#/influx'); await page.waitForTimeout(1200);
  await page.fill('[data-testid=webhook]', 'https://discord.com/api/webhooks/123/DEMO'); await page.check('text=New best difficulty'); await page.click('[data-testid=save-alert]'); await confirm(page);
  w = await writes(URL); const aw = w[w.length - 1]; ok(aw.method === 'POST' && aw.path === '/api/alert/update' && aw.body.alertDiscordBestDiffEnable === true && aw.body.alertDiscordBlockFoundEnable === true && aw.body.alertDiscordWebhook === 'https://discord.com/api/webhooks/123/DEMO', 'alert save -> POST /api/alert/update (stock fields)');
  await page.click('[data-testid=test-alert]'); await confirm(page); w = await writes(URL); ok(w[w.length - 1].path === '/api/alert/test', 'test alert -> POST /api/alert/test');
  // profiles: Eco -> one PATCH with the firmware eco point; Turbo needs the phrase
  await page.goto(URL + '#/profiles'); await page.waitForTimeout(900);
  await page.click('[data-testid=apply-turbo]'); await page.waitForSelector('[data-testid=confirm]'); ok(await page.locator('[data-testid=confirm-ok]').isDisabled(), 'profiles: turbo needs ABOVE STOCK'); await page.click('text=Cancel'); await page.waitForTimeout(300);
  let nW = (await writes(URL)).length; await page.click('[data-testid=apply-eco]'); await confirm(page); w = await writes(URL);
  ok(w.length === nW + 1 && w[w.length - 1].body.frequency === 1100 && w[w.length - 1].body.coreVoltage === 1200, 'profiles: Eco -> PATCH 1100 MHz / 1200 mV');
  await page.waitForTimeout(5500); ok((await page.textContent('[data-testid=active-profile]')) === 'Eco', 'profiles: active profile inferred as Eco');
  // network: ethernet static IP validation + POST
  await page.goto(URL + '#/network'); await page.waitForTimeout(900); await page.click('[data-testid=eth-static]'); await page.fill('[data-testid=eth-ip]', '192.168.1.50'); await page.fill('[data-testid=eth-gw]', '10.0.0.1');
  ok((await page.textContent('[data-testid=eth-err]')).includes('same subnet') && await page.locator('[data-testid=eth-save]').isDisabled(), 'ethernet: gateway outside subnet blocked');
  await page.fill('[data-testid=eth-gw]', '192.168.1.1'); await page.click('[data-testid=eth-save]'); await confirm(page); w = await writes(URL);
  ok(w[w.length - 1].path === '/api/system/ethernet/config' && w[w.length - 1].body.ethUseDHCP === 0 && w[w.length - 1].body.ethStaticIP === '192.168.1.50' && w[w.length - 1].body.ethGateway === '192.168.1.1', 'ethernet: POST /api/system/ethernet/config (stock fields)');
  await page.screenshot({ path: `${OUT}/web-08b-network-ethernet.png`, fullPage: true });
  // command palette
  await page.keyboard.press('Control+k'); await page.waitForSelector('[data-testid=palette]'); await page.keyboard.type('stock'); await page.screenshot({ path: `${OUT}/web-13-command-palette.png` });
  await page.keyboard.press('Enter'); await confirm(page); w = await writes(URL); ok(w[w.length - 1].body.frequency === 1300 && w[w.length - 1].body.coreVoltage === 1300, 'palette "stock" -> 1300 MHz / 1300 mV');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); const mp = await m.newPage(); await mp.goto(URL); await mp.waitForTimeout(3000);
  await mp.screenshot({ path: `${OUT}/web-14-mobile-dashboard.png`, fullPage: true }); ok(await noOverflow(mp), 'mobile: no horizontal overflow');
  for (const h of ['profiles', 'schedules', 'history', 'network', 'pools', 'influx', 'update']) { await mp.goto(URL + '#/' + h); await mp.waitForTimeout(900); ok(await noOverflow(mp), 'mobile ' + h + ': no horizontal overflow'); }
});
// Schedules: browser-run. Build a schedule in the UI, save (confirm), and the open page applies it with one PATCH.
await withMock('normal', 8497, async (browser, URL) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  // 7 days of browser-kept 15-min history for the History preview (demo data, this mock's MAC)
  await ctx.addInitScript(() => { if (localStorage.getItem('costean.hist.DE:MO:00:00:00:01')) return; const B = 900e3, now = Date.now(), a = [];
    for (let t = Math.floor((now - 7 * 86400e3) / B) * B; t < now - B; t += B) { const d = (t - now) / 86400e3; if (d > -3.3 && d < -2.9) continue; const k = t / 3600e3;
      a.push({ t, mh: 324 + 6 * Math.sin(k / 5) + 2 * Math.sin(k), mhn: 180, asic: 55 + 2 * Math.sin(k / 24 * 6.28), asicn: 180, vr: 61 + Math.sin(k / 9), vrn: 180, w: 26.5 + 0.4 * Math.sin(k / 7), wn: 180 }); }
    localStorage.setItem('costean.hist.DE:MO:00:00:00:01', JSON.stringify(a)); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL + '#/history'); await p.waitForTimeout(3000); await p.click('text=7 days'); await p.waitForTimeout(800);
  ok(Number((await p.locator('[data-testid=hist-summary] .big').last().textContent()).replace(/\D/g, '')) >= 80, 'history: 7-day browser history shown with coverage');
  await p.screenshot({ path: `${OUT}/web-17-history-7d.png`, fullPage: true });
  ok((await writes(URL)).length === 0, 'history: reading device history sends no writes');
  await p.goto(URL + '#/schedules'); await p.waitForTimeout(1200);
  // window 1 = Eco + auto screen-off from 1 h ago to 2 h from now (New York time), so it is active now and has a next edge
  const ny = d => new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const q = ms => new Date(Math.round((Date.now() + ms) / 900e3) * 900e3);
  await p.click('[data-testid=add-window]'); await p.fill('[data-testid=win-1-start]', ny(q(-3600e3))); await p.fill('[data-testid=win-1-end]', ny(q(7200e3)));
  await p.selectOption('[data-testid=sched-base]', 'stock');
  await p.click('text=+ Workday eco'); await p.selectOption('[data-testid=win-2-profile]', 'stock');
  await p.check('[data-testid=sched-enabled]'); await p.waitForTimeout(300);
  ok((await p.locator('[data-testid=sched-err]').count()) === 0, 'schedules: editor valid');
  await p.click('[data-testid=save-sched]'); await p.waitForSelector('[data-testid=confirm]'); ok(!(await p.locator('[data-testid=confirm-ok]').isDisabled()), 'schedules: save needs no phrase without Turbo'); await p.click('[data-testid=confirm-ok]');
  await p.waitForTimeout(6500); const w = await writes(URL); const sw = w.filter(x => x.path === '/api/system');
  ok(sw.length === 1 && sw[0].body.frequency === 1100 && sw[0].body.coreVoltage === 1200 && sw[0].body.autoscreenoff === true && Array.isArray(sw[0].body.pools), 'schedules: page applied eco + auto screen-off with one PATCH (pools kept)');
  ok((await p.textContent('[data-testid=sched-log]')).includes('applied'), 'schedules: log shows the applied change');
  ok(/\w{3} \d\d:\d\d.*Stock 1300 MHz \/ 1300 mV/.test(await p.textContent('[data-testid=sched-next]')), 'schedules: next action = back to Stock at the window end');
  await p.waitForTimeout(5500); ok((await writes(URL)).filter(x => x.path === '/api/system').length === 1, 'schedules: no repeat writes while the target is unchanged');
  await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/web-18-schedules-active.png`, fullPage: true });
  // Turbo in a schedule needs the phrase at save time
  await p.selectOption('[data-testid=win-2-profile]', 'turbo'); await p.click('[data-testid=save-sched]'); await p.waitForSelector('[data-testid=confirm]');
  ok(await p.locator('[data-testid=confirm-ok]').isDisabled(), 'schedules: saving a Turbo schedule needs ABOVE STOCK'); await p.click('text=Cancel');
  // a second tab does not run it twice
  const p2 = await ctx.newPage(); await p2.goto(URL + '#/schedules'); await p2.waitForTimeout(6000);
  ok((await p2.textContent('[data-testid=sched-status]')).includes('Another tab'), 'schedules: second tab defers to the running tab');
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); const mp = await m.newPage();
  await mp.goto(URL + '#/schedules'); await mp.waitForTimeout(2000); await mp.click('[data-testid=add-window]'); await mp.waitForTimeout(300);
  ok(await noOverflow(mp), 'mobile schedules (with a window): no horizontal overflow'); await mp.evaluate(() => scrollTo(0, 0)); await mp.waitForTimeout(300); await mp.screenshot({ path: `${OUT}/web-19-mobile-schedules.png`, fullPage: true });
  ok(errs.length === 0, 'schedules: no page errors ' + errs.join(' | '));
});
await withMock('factory', 8492, async (browser, URL) => {
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 960 } })).newPage(); await p.goto(URL + '#/pools'); await p.waitForTimeout(2500);
  ok((await p.locator('[data-testid=factory-addr]').count()) === 1, 'factory: warns about stock default payout address');
});
await withMock('multi4mixed', 8493, async (browser, URL) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 } }); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto(URL + '#/pools'); await p.waitForTimeout(2500);
  ok((await p.locator('[data-testid=pool-1], [data-testid=pool-2], [data-testid=pool-3], [data-testid=pool-4]').count()) === 4 && (await p.locator('[data-testid=extra-pools]').count()) === 0, '4 pools: four cards, no "only 2 pools" warning');
  ok((await p.locator('[data-testid=split-editor]').count()) === 1 && (await p.textContent('[data-testid=split-total]')).trim() === '100%', '4 pools: split editor shows total 100%');
  ok(JSON.stringify(await Promise.all([1, 2, 3, 4].map(n => p.inputValue(`[data-testid=split-${n}]`)))) === '["40","30","20","10"]', '4 pools: percentages read from the firmware weights');
  ok(JSON.stringify(await Promise.all([1, 2, 3, 4].map(n => p.inputValue(`[data-testid=proto-${n}]`)))) === '["v1","v2","tls","v1"]', '4 pools: protocol selectors show V1 / V2 / TLS / V1');
  ok((await p.locator('[data-testid=sv2-2]').count()) === 1 && (await p.locator('[data-testid=sv2-1]').count()) === 0 && (await p.textContent('[data-testid=sv2-2]')).includes('experimental'), '4 pools: V2 fields only on the V2 pool, labelled experimental');
  ok((await p.textContent('[data-testid=live-2]')).includes('SV2') && (await p.textContent('[data-testid=live-3]')).includes('🔒'), '4 pools: live status shows SV2 and the TLS lock');
  ok(!(await p.locator('[data-testid=save-pools]').isDisabled()) && (await p.locator('[data-testid=restart-banner]').count()) === 0, '4 pools: untouched = save enabled, no restart banner');
  await p.screenshot({ path: `${OUT}/web-20-pools-4-split.png`, fullPage: true });
  await p.locator('[data-testid=pool-2]').screenshot({ path: `${OUT}/web-21-pool-v2-fields.png` });
  await p.locator('[data-testid=pool-3]').screenshot({ path: `${OUT}/web-22-pool-tls.png` });
  // validation: total 95% blocks the save; a bad V2 key blocks the save
  await p.fill('[data-testid=split-4]', '5'); await p.waitForTimeout(200);
  ok((await p.textContent('[data-testid=split-err]')).includes('95%') && await p.locator('[data-testid=save-pools]').isDisabled() && (await p.textContent('[data-testid=split-total]')).trim() === '95%', 'validation: total 95% shows an error and blocks save');
  await p.click('[data-testid=make-100]'); await p.waitForTimeout(200); ok((await p.textContent('[data-testid=split-total]')).trim() === '100%' && !(await p.locator('[data-testid=save-pools]').isDisabled()), 'validation: "Make it 100%" fixes it');
  await p.fill('[data-testid=split-3]', '45'); await p.fill('[data-testid=sv2key-2]', 'not a key!'); await p.waitForTimeout(200);
  ok((await p.textContent('[data-testid=pool-err-2]')).includes('Base58') && (await p.textContent('[data-testid=split-err]')).includes('%') && await p.locator('[data-testid=save-pools]').isDisabled(), 'validation: bad key + total != 100 show errors, save blocked');
  await p.screenshot({ path: `${OUT}/web-23-pools-validation-error.png`, fullPage: true });
  await p.click('[data-testid=revert-pools]'); await p.waitForTimeout(400);
  // V1 -> V2 on pool 4: restart banner + tag; save sends protocol 1 and the key, then offers a restart
  await p.selectOption('[data-testid=proto-4]', 'v2'); await p.waitForTimeout(200);
  ok((await p.locator('[data-testid=proto-restart-4]').count()) === 1 && (await p.textContent('[data-testid=restart-banner]')).includes('pool 4 changes protocol'), 'protocol switch V1->V2: restart note + banner');
  await p.fill('[data-testid=sv2key-4]', '9auqWEzQDVyd2oe1JVGFLMLHZtCo2FFqZwtKA5gd9xbuEu7PH72'); await p.selectOption('[data-testid=sv2chan-4]', '1');
  await p.screenshot({ path: `${OUT}/web-24-protocol-switch-v2.png`, fullPage: true });
  await p.click('[data-testid=save-pools]'); await confirm(p);
  let w = await writes(URL); const pw = w.filter(x => x.path === '/api/system').pop();
  ok(JSON.stringify(pw.body.pools.map(q => q.protocol)) === '[0,1,0,1]' && pw.body.pools[3].sv2ChannelType === 1 && pw.body.pools[3].tls === false && JSON.stringify(pw.body.pools.map(q => q.weight)) === '[40,30,20,10]' && pw.body.pools.every(q => !('password' in q)) && pw.body.restartRequired === 1 && pw.body.poolMode === 1, 'save: protocols 0/1/0/1, channel standard on pool 4, weights 40/30/20/10, no passwords, restartRequired');
  await p.waitForSelector('[data-testid=confirm]'); await p.click('[data-testid=confirm-ok]'); await p.waitForTimeout(500);
  ok((await writes(URL)).some(x => x.path === '/api/system/restart' && x.method === 'POST'), 'protocol switch: confirming the prompt sends the restart');
  // move + switch off: order follows the cards, sourceIndex is kept, the pool count change asks for a restart
  await p.goto(URL + '#/pools'); await p.waitForTimeout(1500);
  await p.click('[data-testid=up-2]'); await p.waitForTimeout(150); await p.click('[data-testid=pool-on-4]'); await p.waitForTimeout(200);
  ok(JSON.stringify(await Promise.all([1, 2, 3].map(n => p.inputValue(`[data-testid=split-${n}]`)))) !== '[]' && (await p.textContent('[data-testid=split-total]')).trim() === '100%', 'switching a pool off keeps the total at 100%');
  await p.click('[data-testid=save-pools]'); await p.waitForSelector('[data-testid=confirm]'); const txt = await p.textContent('[data-testid=confirm]'); ok(txt.includes('Removed from the miner') && txt.includes('Restart needed'), 'save summary lists removed pool and restart need'); await p.click('[data-testid=confirm] button:text-is("Cancel")'); await p.waitForTimeout(300);
  // profiles do not wipe the pool block
  const before = (await (await fetch(URL + 'api/system/info')).json()).pools.map(q => ({ url: q.url, protocol: q.protocol, w: q.weight }));
  await p.goto(URL + '#/profiles'); await p.waitForTimeout(1200); const n0 = (await writes(URL)).filter(x => x.path === '/api/system').length; await p.click('[data-testid=apply-eco]'); await confirm(p);
  const pr = (await writes(URL)).filter(x => x.path === '/api/system'); const last = pr[pr.length - 1];
  ok(pr.length === n0 + 1 && last.body.frequency === 1100 && last.body.poolMode === 1 && last.body.pools.length === 4 && JSON.stringify(last.body.pools.map(q => ({ url: q.url, protocol: q.protocol, w: q.weight }))) === JSON.stringify(before.map(q => ({ ...q }))) && last.body.pools.every(q => !('password' in q)), 'profile write keeps all 4 pools (urls, protocols, weights, no password)');
  const after = (await (await fetch(URL + 'api/system/info')).json()); ok(after.stratum.poolMode === 1 && after.pools.length === 4 && after.pools[1].protocol === 1 && after.pools[1].sv2AuthorityPubkey.length > 40, 'miner state after the profile write still has 4 pools, SV2 key kept');
  // mobile
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2 }); const m = await mctx.newPage(); await m.goto(URL + '#/pools'); await m.waitForTimeout(2200);
  ok(await noOverflow(m), 'mobile pools (4 pools): no horizontal overflow'); await m.screenshot({ path: `${OUT}/web-25-mobile-pools.png`, fullPage: true });
  ok(errs.length === 0, 'pools: no page errors ' + errs.join(' | '));
});
await withMock('hot', 8494, async (browser, URL) => {
  const p = await (await browser.newContext({ viewport: { width: 1440, height: 960 } })).newPage(); await p.goto(URL); await p.waitForTimeout(2500);
  ok(/warm|overheat/i.test(await p.textContent('[data-testid=insights]')), 'hot: insights show thermal warning'); await p.screenshot({ path: `${OUT}/web-16-dashboard-hot.png`, fullPage: true });
});
// Version reload logic: matching version.json = no reload; a different one = exactly one reload, never a loop.
await withMock('normal', 8495, async (browser, URL) => {
  const p = await (await browser.newContext()).newPage(); await p.goto(URL); await p.waitForTimeout(4000);
  const s = await (await fetch(URL + '__served')).json();
  ok(s.index === 1 && (await p.evaluate(() => sessionStorage.getItem('costean.wwwReload'))) === null, 'version reload: same www version, no reload (index loads ' + s.index + ')');
});
await withMock('normal', 8496, async (browser, URL) => {
  const p = await (await browser.newContext()).newPage(); await p.goto(URL); await p.waitForTimeout(6000);
  const s = await (await fetch(URL + '__served')).json();
  ok(s.index === 2 && (await p.evaluate(() => sessionStorage.getItem('costean.wwwReload'))) === '1.0.4.4-costean.12', 'version reload: other www version on the miner, reloaded exactly once (index loads ' + s.index + ')');
  ok((await p.textContent('[data-testid=ui-version]')).includes('1.0.4.4-costean.11'), 'version reload: page still works after reload');
}, { SERVED_WWW_VERSION: '1.0.4.4-costean.12' });
console.log(fail ? `${fail} FAILED` : 'ALL OK'); process.exit(fail ? 1 : 0);
