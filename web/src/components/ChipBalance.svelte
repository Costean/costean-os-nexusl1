<script>
  // Read-only chip balance from the firmware's "history: nonce distribution" log line. Work counts, not temperatures.
  import { logs, startMeasuring, stopMeasuring } from '../lib/logstore.svelte.js';
  import { balance, sinceBaseline } from '../lib/chipbalance.js';
  import { fmtClock } from '../lib/logs.js';
  let { compact = false } = $props();
  let ch = $derived(logs.chips);
  let all = $derived(ch ? balance(ch.counts) : null);
  let since = $derived.by(() => { if (!ch?.baseline) return null; const r = sinceBaseline(ch.baseline.counts, ch.counts); return r.delta ? balance(r.delta, { minTotal: 300 }) : null; });
  let live = $derived(logs.state === 'open');
  const pct = v => (v > 0 ? '+' : '') + v.toFixed(2) + '%';
</script>
<section class="card c-gold cb" class:compact data-testid={compact ? 'chip-balance-compact' : 'chip-balance'}>
  <div class="row"><h2>{compact ? 'Chip balance' : 'Chip Balance'}</h2>
    <span class="pill small"><span class="dot {live ? 'ok' : 'warn'}"></span>log stream {logs.state}</span>
    <span class="sp"></span>
    {#if !compact}
      {#if ch?.baseline}<button onclick={stopMeasuring} data-testid="cb-stop">Stop measuring</button>
      {:else}<button onclick={startMeasuring} disabled={!ch} data-testid="cb-start">Start measuring</button>{/if}
    {/if}
    {#if compact}<a class="small" href="#/diagnostics">Details →</a>{/if}
  </div>
  {#if !ch}
    <div class="mute small" data-testid="cb-empty">No "nonce distribution" line received yet. It arrives on the log stream (/api/ws) while this interface is open.</div>
  {:else}
    <div class="mute small" data-testid="cb-last">Last reading {fmtClock(ch.at)}{live ? '' : ' · log stream not connected, showing the last reading'} · updates only while the log stream is connected.</div>
    {#if !compact}
      <div class="views">
        <div>
          <div class="eyebrow">Since boot (running totals)</div>
          <div class="bars">{#each all.chips as c}
            <div class="cr" class:behind={c.behind} data-testid="cb-chip-{c.chip}"><span class="cn">Chip {c.chip}</span><span class="track"><i style:width="{c.bar}%" class:bad={c.behind}></i></span><span class="mono cv">{c.count.toLocaleString()}</span><span class="mono cv">{c.share.toFixed(2)}%</span><span class="mono cv" class:warn={c.behind}>{pct(c.diffPct)}</span>{#if c.behind}<span class="pill small warn">behind</span>{/if}</div>
          {/each}</div>
        </div>
        <div>
          <div class="eyebrow">Since "Start measuring"{ch.baseline ? ' · from ' + fmtClock(ch.baseline.at) : ''}</div>
          {#if ch.baselineReset}<div class="small warn" data-testid="cb-reset">Counts went down (miner restarted), so measuring restarted from the new reading.</div>{/if}
          {#if since}
            <div class="bars">{#each since.chips as c}
              <div class="cr" class:behind={c.behind} data-testid="cb-since-{c.chip}"><span class="cn">Chip {c.chip}</span><span class="track"><i style:width="{c.bar}%" class:bad={c.behind}></i></span><span class="mono cv">+{c.count.toLocaleString()}</span><span class="mono cv">{c.share.toFixed(2)}%</span><span class="mono cv" class:warn={c.behind}>{pct(c.diffPct)}</span>{#if c.behind}<span class="pill small warn">behind</span>{/if}</div>
            {/each}</div>
            {#if !since.enough}<div class="mute small">Collecting: flags wait until at least 300 new counts.</div>{/if}
          {:else}<div class="mute small" data-testid="cb-nobase">Press "Start measuring" to compare chips from now on. The counts look cumulative since boot, so this view uses the difference between readings.</div>{/if}
        </div>
      </div>
      <div class="mute small note">Columns: count · share of all chips (even = {all.even.toFixed(2)}%) · difference from the average. A chip is flagged "behind" when it is 5% or more below the average. These are nonce (work) counts from the firmware log, not temperatures; the Nexus L1 firmware cannot read per-chip temperatures. Read-only.</div>
    {:else}
      {@const b = since || all}
      <div class="bars">{#each b.chips as c}
        <div class="cr" class:behind={c.behind}><span class="cn">{c.chip}</span><span class="track"><i style:width="{c.bar}%" class:bad={c.behind}></i></span><span class="mono cv">{c.share.toFixed(1)}%</span><span class="mono cv" class:warn={c.behind}>{pct(c.diffPct)}</span></div>
      {/each}</div>
      <div class="mute small">{since ? 'Since measuring started ' + fmtClock(ch.baseline.at) : 'Running totals since boot'} · work counts, not temperatures{b.behind.length ? '' : ' · no chip clearly behind'}</div>
      {#if b.behind.length}<div class="small warn">Chip {b.behind.join(', ')} behind the average.</div>{/if}
    {/if}
  {/if}
</section>
<style>
.cb h2{margin:0}.bars{display:grid;gap:4px;margin-top:6px}
.cr{display:grid;grid-template-columns:52px 1fr 84px 58px 64px auto;gap:8px;align-items:center;font-size:12px}
.compact .cr{grid-template-columns:18px 1fr 48px 60px}
.cn{color:var(--mute)}.track{height:12px;border-radius:6px;background:#1d2027;border:1px solid var(--line);overflow:hidden}.track i{display:block;height:100%;background:linear-gradient(90deg,#d9733a,#ee8a4c)}.track i.bad{background:var(--warn)}
.cv{text-align:right}.views{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin-top:8px}.note{margin-top:10px}
.cr.behind{background:#ffb54710;border-radius:6px}
@media (max-width:1000px){.views{grid-template-columns:1fr}}
@media (max-width:600px){.cr{grid-template-columns:44px 1fr 60px 56px}.cv:nth-child(3){display:none}}
</style>
