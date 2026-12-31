<script>
  import { app } from '../lib/store.svelte.js';
  import { health, redact } from '../lib/model.js';
  import { logs, reconnectLogs, clearLogs, clearEvents } from '../lib/logstore.svelte.js';
  import { filterRows, timeText, fmtClock, buildExport, NOISE_GROUPS, CATEGORIES } from '../lib/logs.js';
  import { EVENT_CATEGORIES, filterEvents } from '../lib/events.js';
  import { download } from '../lib/download.js';
  import ChipBalance from '../components/ChipBalance.svelte';

  let checks = $derived(health(app.info, app.asic));
  let evCat = $state('all');
  let level = $state('all'), cat = $state('all'), search = $state('');
  let show = $state({ shares: false, ping: false, power: false, web: false });
  let paused = $state(false), frozen = $state(null), follow = $state(true);
  let box;

  let source = $derived(paused && frozen ? frozen : logs.rows);
  let filtered = $derived(filterRows(source, { level, category: cat, search, show }));
  let timeline = $derived(filterEvents(logs.events, evCat).slice().reverse());
  let bootMs = $derived(logs.bootMs);
  let tz = $derived.by(() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return ''; } });

  function togglePause() { if (paused) { paused = false; frozen = null; } else { frozen = logs.rows.slice(); paused = true; } }
  function downloadTxt() {
    const text = buildExport({ events: logs.events, rows: logs.rows, bootMs, miner: app.info?.hostname || '', version: __WWW_VERSION__ });
    download(`costean-nexusl1-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`, text);
  }
  $effect(() => { filtered.visible.length; if (follow && !paused && box) requestAnimationFrame(() => { if (box) box.scrollTop = box.scrollHeight; }); });
  const sev = s => s === 'error' ? 'crit' : s === 'warn' ? 'warn' : 'ok';
  const lv = l => l === 'error' ? 'ERR' : l === 'warn' ? 'WARN' : l === 'debug' ? 'DBG' : l === 'verbose' ? 'VRB' : 'INFO';
</script>
<h1>Diagnostics & Logs</h1>
<section class="card" data-testid="diag-health"><h2>Health checks</h2>
  {#each checks as c}<div class="row hc"><span class="dot {c.level}"></span><b class={c.level}>{c.title}</b><span class="mute small">{c.why}</span></div>{/each}
  {#if app.info}<div class="row small mute" style="margin-top:6px"><span>Uptime <b class="mono">{Math.floor((app.info.uptimeSeconds || 0) / 60)} min</b></span><span>Last reset reason <b class="mono" data-testid="reset-reason">{app.info.lastResetReason || '—'}</b></span><span>Free heap <b class="mono">{app.info.freeHeap ?? '—'}</b></span></div>{/if}
</section>

<section class="card c-gold" data-testid="event-timeline-card">
  <div class="row" style="margin-bottom:10px">
    <h2 style="margin:0">Event Timeline</h2>
    {#if tz}<span class="pill small mono">{tz}</span>{/if}
    <span class="sp"></span>
    <button onclick={downloadTxt} data-testid="logs-download">Download .txt</button>
    <button onclick={clearEvents} data-testid="events-clear">Clear timeline</button>
  </div>
  <div class="note-box small" data-testid="events-note">Events are only recorded while this interface is open in a browser. This browser compares the miner's status every 5 seconds and notes warnings and errors from the log stream. Anything that happens while no Costean OS tab is open is not recorded. The timeline is kept in this browser (up to 200 events).</div>
  <div class="row" style="gap:6px;margin:10px 0" data-testid="timeline-filters">
    {#each EVENT_CATEGORIES as [k, lbl]}<button class="chip {evCat === k ? 'on' : ''}" onclick={() => evCat = k}>{lbl}</button>{/each}
    <span class="sp"></span><span class="mute small mono">{timeline.length} event{timeline.length === 1 ? '' : 's'}</span>
  </div>
  {#if !timeline.length}
    <div class="mute small" style="padding:10px 0">No timeline events recorded yet for this filter.</div>
  {:else}
    <div class="tl" data-testid="event-timeline-list">
      {#each timeline as ev, k (ev.t + '-' + ev.code + '-' + k)}
        <div class="tl-row"><span class="dot {sev(ev.severity)}"></span><span class="tl-time mono small">{fmtClock(ev.t)}</span><span class="pill small tl-cat">{ev.category}</span><span class="tl-msg">{ev.message}</span></div>
      {/each}
    </div>
  {/if}
</section>

<ChipBalance />

<section class="card c-blue" data-testid="system-logs-card">
  <div class="row" style="margin-bottom:10px">
    <h2 style="margin:0">System Logs</h2>
    <span class="pill small"><span class="dot {logs.state === 'open' ? 'ok' : 'warn'}"></span>{logs.state}</span>
    <span class="mute small mono" data-testid="logs-counts">Showing {filtered.visible.filter(r => r.kind !== 'restart').length} of {source.filter(r => r.kind !== 'restart').length} lines{#if filtered.hiddenTotal} · {filtered.hiddenTotal} noisy lines hidden{/if}{paused ? ' · paused' : ''}</span>
    <span class="sp"></span>
    <button onclick={togglePause} data-testid="logs-pause">{paused ? 'Resume' : 'Pause'}</button>
    <button onclick={reconnectLogs}>Reconnect</button>
    <button onclick={clearLogs}>Clear</button>
  </div>
  <div class="row small" style="gap:12px;margin-bottom:10px" data-testid="noise-toggles">
    <span class="mute">Show noisy lines:</span>
    {#each NOISE_GROUPS as [k, lbl]}
      <label class="row" style="gap:5px;cursor:pointer"><input type="checkbox" style="width:auto;margin:0" bind:checked={show[k]} data-testid="toggle-{k}" />{lbl}{#if filtered.hidden[k]} <span class="mute">({filtered.hidden[k]})</span>{/if}</label>
    {/each}
    <label class="row" style="gap:5px;cursor:pointer"><input type="checkbox" style="width:auto;margin:0" bind:checked={follow} />Follow new lines</label>
  </div>
  <div class="row" style="gap:6px;margin-bottom:10px" data-testid="log-filters">
    {#each [['all','All levels'],['warn','Warnings+'],['error','Errors']] as [k, lbl]}<button class="chip {level === k ? 'on' : ''}" onclick={() => level = k}>{lbl}</button>{/each}
    <select bind:value={cat} style="width:auto;min-width:130px" data-testid="log-cat-select">
      <option value="all">All categories</option>
      {#each CATEGORIES as [k, lbl]}<option value={k}>{lbl}</option>{/each}
    </select>
    <input type="search" bind:value={search} placeholder="Search tag or message…" style="flex:1;min-width:180px" data-testid="log-search" />
  </div>
  <div class="log-box mono small" bind:this={box} data-testid="log-viewer">
    {#if !source.length}
      <div class="mute" style="padding:12px">Waiting for log lines from /api/ws…</div>
    {:else if !filtered.visible.length}
      <div class="mute" style="padding:12px">No log lines match the current filters.</div>
    {:else}
      {#each filtered.visible as r (r.id)}
        {#if r.kind === 'restart'}
          <div class="log-restart">── {r.message} ──</div>
        {:else}
          <div class="log-line lv-{r.level}">
            <span class="log-t">{timeText(r, bootMs)}</span>
            <span class="log-lv">{r.kind === 'log' ? lv(r.level) : ''}</span>
            <span class="log-tag">{r.tag}</span>
            <span class="log-msg">{r.message}</span>
          </div>
        {/if}
      {/each}
    {/if}
  </div>
  <div class="mute small" style="margin-top:6px">Times are this browser's local date and time, worked out from each line's uptime and the miner's uptime. Warnings and errors are always shown, even when their noisy group is hidden. Download .txt includes the timeline and every buffered line.</div>
</section>

<section class="card"><h2>Raw /api/system/info (passwords redacted)</h2>
  <pre class="raw mono">{app.info ? JSON.stringify(redact({ ...app.info, history: undefined }), null, 2) : '—'}</pre>
</section>

<style>
.hc{padding:4px 0}
.note-box{padding:8px 10px;border-radius:8px;background:#f6cb6e10;border:1px solid #f6cb6e33;color:var(--text)}
.chip{padding:4px 10px;border-radius:999px;background:var(--glass);border:1px solid var(--line);color:var(--mute);font-size:12px;cursor:pointer}
.chip.on{background:var(--acc);border-color:var(--acc);color:#111;font-weight:700}
.tl{display:flex;flex-direction:column;gap:6px;max-height:280px;overflow:auto;padding-right:4px}
.tl-row{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;background:var(--glass);border:1px solid var(--line);flex-wrap:wrap}
.tl-time{color:var(--ice);min-width:132px}.tl-cat{text-transform:uppercase;letter-spacing:.04em;color:var(--mute)}.tl-msg{flex:1;min-width:180px}
.log-box{background:#0b0d10;border:1px solid var(--line);border-radius:10px;max-height:460px;overflow:auto;padding:6px 0}
.log-line{display:grid;grid-template-columns:150px 44px 150px 1fr;gap:8px;padding:3px 10px;border-bottom:1px solid #ffffff08;align-items:baseline}
.log-line:hover{background:#ffffff06}.log-t{color:var(--mute);white-space:nowrap}.log-lv{font-weight:700;color:var(--ok)}
.log-line.lv-warn .log-lv,.log-line.lv-warn .log-msg{color:var(--warn)}.log-line.lv-error .log-lv,.log-line.lv-error .log-msg{color:var(--crit)}
.log-tag{color:var(--acc2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.log-msg{white-space:pre-wrap;word-break:break-word}
.log-restart{text-align:center;padding:6px 10px;margin:4px 0;color:var(--gold);background:#f6cb6e12;border-top:1px dashed var(--line2);border-bottom:1px dashed var(--line2);font-weight:600}
.raw{background:var(--bg2);border:1px solid var(--line);border-radius:10px;padding:10px;max-height:420px;overflow:auto;font-size:12px;white-space:pre-wrap;margin:8px 0 0}
@media (max-width:720px){.log-line{grid-template-columns:1fr;gap:2px;padding:6px 10px}}
</style>
