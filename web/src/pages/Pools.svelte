<script>
  // Up to 4 pools on the stock NexusL1 v1.0.4.4 API: failover or a percentage split, and a protocol per pool
  // (Stratum V1, V1 over TLS, or V2 - experimental). Nothing is sent until you review and confirm.
  import { app, applySettings, runAction } from '../lib/store.svelte.js';
  import { api } from '../lib/api.js';
  import { fmtDiff, fmtMH, chipCount } from '../lib/model.js';
  import { MAX_POOLS, MODE_FAILOVER, MODE_MULTI, liveAllocation, poolHash, diffErrPools, POOL_COLORS } from '../lib/split.js';
  import { PROTOCOLS, CHANNEL_TYPES, protoOf, protoLabel, setProto, applyPoolUrl, validateSv2Key, blankPool, editorFromInfo, rebalance, enabled, validateEditor, buildSave, saveSummary } from '../lib/pools.js';
  let i = $derived(app.info);
  let ed = $state(null), show = $state([false, false, false, false]);
  $effect(() => { if (i && ed == null) ed = editorFromInfo(i); });
  let maxPools = $derived(Math.min(MAX_POOLS, i?.maxPools || MAX_POOLS));
  let on = $derived(ed ? enabled(ed.cards) : []);
  let v = $derived(ed ? validateEditor({ mode: ed.mode, cards: ed.cards, maxPools }) : null);
  let built = $derived(ed && v?.ok ? buildSave(i, ed) : null);
  let total = $derived(on.reduce((a, c) => a + (+c.share || 0), 0));
  let live = $derived(i?.stratum?.pools || []);
  let dErr = $derived(diffErrPools(i));
  let multi = $derived(ed?.mode === MODE_MULTI);
  const num = k => ed.cards.slice(0, k + 1).filter(c => c.on).length;       // 1-based position among the pools that will be saved
  const title = k => { const c = ed.cards[k]; if (!c.on) return `${multi ? 'Pool ' + (k + 1) : k === 0 ? 'Primary pool' : k === 1 ? 'Fallback pool' : 'Pool ' + (k + 1)} · off`; const n = num(k); return multi ? `Pool ${n}` : n === 1 ? 'Primary pool' : 'Fallback pool'; };
  const color = k => { const c = ed.cards[k]; return c.on && multi ? POOL_COLORS[num(k) - 1] : 'var(--line2)'; };
  const origOf = c => (c.sourceIndex >= 0 ? i?.pools?.[c.sourceIndex] : null);
  const protoChanged = c => !!origOf(c) && (+origOf(c).protocol || 0) !== (+c.protocol || 0);
  function setMode(m) { ed.mode = m; if (m === MODE_MULTI) { const t = on.reduce((a, c) => a + (+c.share || 0), 0); if (t !== 100) rebalance(ed.cards, 'even'); } }
  function toggle(k, val) { ed.cards[k].on = val; rebalance(ed.cards, val ? 'even' : 'fix'); }
  function add() { if (ed.cards.length >= maxPools || (!multi && ed.cards.length >= 2)) return; ed.cards.push({ ...blankPool(), on: true, share: 0 }); rebalance(ed.cards, 'even'); }
  function remove(k) { ed.cards.splice(k, 1); if (!ed.cards.length) ed.cards.push({ ...blankPool(), on: true, share: 100 }); rebalance(ed.cards, 'fix'); }
  function move(k, d) { const j = k + d; if (j < 0 || j >= ed.cards.length) return; const c = ed.cards; [c[k], c[j]] = [c[j], c[k]]; [show[k], show[j]] = [show[j], show[k]]; }
  function host(k) { const c = ed.cards[k]; ed.cards[k] = { ...applyPoolUrl(c), on: c.on, share: c.share }; if (!ed.cards[k].on && ed.cards[k].url) toggle(k, true); }
  function proto(k, val) { const c = ed.cards[k]; ed.cards[k] = { ...setProto(c, val), on: c.on, share: c.share }; }
  const even = () => rebalance(ed.cards, 'even'), make100 = () => rebalance(ed.cards, 'make100');
  async function save() {
    const b = buildSave(i, ed); const need = b.restart.needed;
    const ok = await applySettings(b.patch, 'Save pool configuration', { summary: saveSummary(i, ed, b) });
    if (ok) { ed = null; if (need) await runAction('Restart the miner now so the pool changes take effect', t => api.restart(t), { detail: 'Restart needed: ' + b.restart.reasons.join('; ') + '.\nChoose Cancel to restart later (the miner shows a pending-restart notice).' }); }
  }
</script>
<h1>Pools & Stratum</h1><div class="mute">Up to four pools for Scrypt mining. Choose failover (backup pool) or share the hashrate between pools by percentage, and pick Stratum V1, V1 over TLS or Stratum V2 (experimental) for each pool. Nothing is sent until you review and confirm.</div>
{#if i && ed}
<div class="card row" data-testid="pools">
  <label class="f" style="min-width:230px"><span>Pool mode</span>
    <div class="seg" data-testid="pool-mode"><button class:on={!multi} data-testid="mode-failover" onclick={() => setMode(MODE_FAILOVER)}>Failover</button><button class:on={multi} data-testid="mode-multi" onclick={() => setMode(MODE_MULTI)}>Split (1-4 pools)</button></div></label>
  <span class="mute small" style="flex:1;min-width:200px">{multi ? 'Percentages are set below. The miner shares jobs for all ' + chipCount(i) + ' chips over time in these proportions.' : 'Pool 1 gets all the work. The next pool is only a backup, used while pool 1 is unreachable.'}</span>
  <span class="pill" data-testid="live-mode"><span class="dot {i.stratum?.usingFallback ? 'warn' : 'ok'}"></span>{i.stratum?.usingFallback ? 'Using fallback' : i.stratum?.poolMode === 1 ? 'Split active' : 'Primary active'}</span>
</div>
{#if (i.stratum?.poolMode === 1) !== multi}<div class="small warn" data-testid="mode-unsaved">Not saved yet: the miner is still in {i.stratum?.poolMode === 1 ? 'split' : 'failover'} mode. Changing the mode needs a restart.</div>{/if}
{#if dErr.length}<div class="card warnbox small" data-testid="diff-err">⚠ <b>Pool difficulty too low for multi-pool mode on {dErr.map(k => 'Pool ' + (k + 1)).join(', ')}.</b> The firmware reports <span class="mono">poolDiffErr</span>: use a pool port or setting with a higher starting difficulty.</div>{/if}

{#if multi}
<section class="card c-blue split" data-testid="split-editor">
  <div class="row"><h2 style="margin:0">Split</h2><span class="small mute">total <b class={total === 100 ? 'ok' : 'crit'} data-testid="split-total">{total}%</b></span><span class="sp"></span>
    <button data-testid="even-split" onclick={even} disabled={on.length < 2}>Even split</button>{#if total !== 100 && total > 0}<button data-testid="make-100" onclick={make100}>Make it 100%</button>{/if}</div>
  <div class="wgrid">
    {#each ed.cards as c, k}{#if c.on}
      <div class="wrow" data-testid="split-row-{k + 1}">
        <span class="swatch" style:background={POOL_COLORS[num(k) - 1]}></span>
        <span class="nm mono">{c.url || 'Pool ' + (k + 1) + ' (no host yet)'}</span><span class="tag small">{protoLabel(c)}</span>
        <input class="rg" type="range" min="1" max={on.length === 2 ? 99 : 100} step="1" bind:value={c.share} disabled={on.length === 1} aria-label="Split for pool {num(k)}" />
        <input class="pc mono" type="number" min="1" max={on.length === 2 ? 99 : 100} step="1" data-testid="split-{k + 1}" bind:value={c.share} disabled={on.length === 1} /><span class="mute">%</span>
      </div>{/if}{/each}
  </div>
  <div class="bar5" data-testid="split-preview" aria-label="Split preview">{#each ed.cards as c, k}{#if c.on}<i style:width="{Math.max(0, +c.share || 0) / Math.max(100, total) * 100}%" style:background={POOL_COLORS[num(k) - 1]} title="Pool {num(k)}: {c.share}%">{+c.share >= 9 ? `P${num(k)} ${c.share}%` : ''}</i>{/if}{/each}</div>
  {#if v.split}<div class="crit small" data-testid="split-err">⚠ {v.split}</div>{/if}
  <div class="mute small">{on.length === 2 ? 'Two pools: saved as the firmware\'s pool balance (pool 1 % / pool 2 %), with the per-pool weights kept in step.' : on.length >= 3 ? 'Three or four pools: saved as the firmware\'s per-pool weight, which is a relative share of jobs. Percentages that total 100 are exact percentages of jobs.' : 'One pool gets all the work. Add a pool to split.'}
    The order of the cards is the pool order (pool 1 is the primary). What the firmware does when a pool in the split goes offline is not documented; the live "% of work now" figure on each card shows what it is really doing.</div>
</section>
{/if}

<div class="grid g2">
  {#each ed.cards as c, k}
    {@const l = c.sourceIndex >= 0 ? live[c.sourceIndex] : null}
    {@const pe = v.perPool[k]}
    <div class="card fm pool" class:off={!c.on} data-testid="pool-{k + 1}" style:--pc={color(k)}>
      <div class="row"><h3 style="margin:0">{title(k)}</h3>
        {#if c.on && multi}<span class="tag acc" data-testid="share-tag-{k + 1}">{c.share}%</span>{/if}
        <span class="sp"></span>
        <button class="sm" title="Move up (earlier in the order)" aria-label="Move pool up" data-testid="up-{k + 1}" disabled={k === 0} onclick={() => move(k, -1)}>↑</button>
        <button class="sm" title="Move down (later in the order)" aria-label="Move pool down" data-testid="down-{k + 1}" disabled={k === ed.cards.length - 1} onclick={() => move(k, 1)}>↓</button>
        {#if ed.cards.length > 1}<button class="sm" data-testid="remove-{k + 1}" onclick={() => remove(k)}>Remove</button>{/if}</div>
      <label class="chk"><input type="checkbox" checked={c.on} data-testid="pool-on-{k + 1}" onchange={e => toggle(k, e.currentTarget.checked)} /> Use this pool</label>
      {#if !c.on}<div class="mute small">{c.sourceIndex >= 0 ? 'Off: this pool is removed from the miner when you save (the stock firmware has no per-pool on/off switch). A restart is needed after the pool count changes.' : 'Off: not saved. Type a host to switch it on.'}</div>{/if}
      {#if c.on || c.sourceIndex < 0}
      {#if l}{@const h = poolHash(i, c.sourceIndex)}<div class="row small"><span class="pill" data-testid="live-{k + 1}"><span class="dot {l.connected ? 'ok' : 'crit'}"></span>{l.connected ? 'connected' : 'offline'}{#if l.activeProtocol != null} · {+l.activeProtocol === 1 ? 'SV2' : 'SV1'}{/if}{#if l.encrypted} · 🔒{/if}</span>
        <span class="mute">{liveAllocation(i, c.sourceIndex).toFixed(0)}% of work now · {h.est ? '~' : ''}{fmtMH(h.mh)} · {l.pingRtt ? l.pingRtt.toFixed(0) + ' ms' : '—'}{l.pingLoss != null ? ' / ' + (+l.pingLoss).toFixed(0) + '% loss' : ''} · diff {fmtDiff(l.poolDifficulty)} · {l.accepted ?? 0} acc / {l.rejected ?? 0} rej · best {fmtDiff(l.bestDiff)}</span>
        {#if l.poolDiffErr}<span class="tag warn" data-testid="diff-err-{k + 1}">⚠ diff below chip minimum</span>{/if}</div>{/if}
      <div class="r2"><label class="f" style="flex:3"><span>Stratum host</span><input bind:value={c.url} onchange={() => host(k)} placeholder="ltc.pool.example" data-testid="host-{k + 1}" /></label><label class="f" style="flex:1"><span>Port</span><input type="number" bind:value={c.port} data-testid="port-{k + 1}" /></label></div>
      <label class="f"><span>Worker / user (LTC wallet or account.worker)</span><input bind:value={c.user} placeholder="ltc1q….nexusl1" data-testid="user-{k + 1}" /></label>
      <label class="f"><span>Password {#if c.password === '*****'}(unchanged){/if}</span>
        <div class="row nowrap"><input type={show[k] ? 'text' : 'password'} bind:value={c.password} placeholder="x  or  DOGE=D… for merged mining" autocomplete="new-password" data-testid="pass-{k + 1}" /><button onclick={() => show[k] = !show[k]}>{show[k] ? 'Hide' : 'Show'}</button></div></label>
      <div class="r2"><label class="f"><span>Protocol</span><select value={protoOf(c)} onchange={e => proto(k, e.currentTarget.value)} data-testid="proto-{k + 1}">{#each PROTOCOLS as [val, lab]}<option value={val}>{lab}</option>{/each}</select></label>
        {#if protoOf(c) !== 'v2'}<label class="chk"><input type="checkbox" bind:checked={c.enonceSubscribe} data-testid="esub-{k + 1}" /> Extranonce subscribe</label>{/if}</div>
      {#if protoChanged(c)}<div class="small warn" data-testid="proto-restart-{k + 1}">⟳ Switching between V1 and V2 takes effect after a restart (the miner starts a different stratum task at boot).</div>{/if}
      {#if protoOf(c) === 'tls'}<div class="mute small">Encrypts the connection with TLS (stratum+ssl). The stock firmware has no certificate options, so use the pool's TLS port. If the pool does not connect, switch back to plain V1 or check the port.</div>{/if}
      {#if protoOf(c) === 'v2'}
        {@const kerr = validateSv2Key(c.sv2AuthorityPubkey)}
        <div class="sv2 fm" data-testid="sv2-{k + 1}">
          <div class="row small"><span class="eyebrow">Stratum V2 · Noise encrypted · <b class="warn">experimental</b></span></div>
          <label class="f"><span>Pool authority public key (optional) {#if c.sv2AuthorityPubkey}{#if kerr}<b class="warn">· {kerr}</b>{:else}<b class="ok">· format ok</b>{/if}{/if}</span><input class="mono" bind:value={c.sv2AuthorityPubkey} placeholder="Base58 key from the pool's SV2 page" data-testid="sv2key-{k + 1}" /></label>
          <label class="f"><span>Channel type</span><select bind:value={c.sv2ChannelType} data-testid="sv2chan-{k + 1}">{#each CHANNEL_TYPES as [val, lab]}<option value={val}>{lab}</option>{/each}</select></label>
          <div class="mute small">With a key, the miner checks the pool's certificate against it; without one the connection is encrypted but the pool is not verified. Extended is the firmware's default channel. Standard is marked experimental by the firmware. Stratum V2 has not been tested on a NexusL1 by the authors: keep a V1 or V1+TLS pool as the fallback or in the split so work keeps flowing if V2 setup fails.</div>
        </div>{/if}
      {#if pe}<div class="crit small" data-testid="pool-err-{k + 1}">{pe}</div>{/if}
      {/if}
    </div>
  {/each}
</div>
<div class="row"><button disabled={ed.cards.length >= maxPools || (!multi && ed.cards.length >= 2)} data-testid="add-pool" onclick={add}>+ Add pool ({ed.cards.length}/{multi ? maxPools : 2}{multi ? '' : ', failover'})</button><span class="sp"></span></div>
{#if v.mode}<div class="crit small" data-testid="mode-err">⚠ {v.mode}</div>{/if}
{#each v.warnings as w}<div class="warn small" data-testid="pool-warn">⚠ {w}</div>{/each}
{#if built?.restart.needed}<div class="card warnbox small" data-testid="restart-banner">⟳ <b>Saving needs a restart:</b> {built.restart.reasons.join('; ')}. You will be asked to restart after the save; weight and balance changes alone apply immediately.</div>{/if}
<div class="row"><span class="sp"></span><button onclick={() => ed = null} data-testid="revert-pools">Revert</button><button class="pri" disabled={!v.ok} data-testid="save-pools" onclick={save}>Review &amp; save</button></div>

<section class="card c-gold">
  <h2>Good to know</h2>
  <ul class="small notes">
    <li>The split is <b>over time across all {chipCount(i)} chips</b>: the miner hands out jobs to the whole board in these proportions. It does not dedicate chips to pools, so short-term numbers wobble and even out over hours.</li>
    <li>This uses the multi-pool feature that is already in the stock NexusL1 v1.0.4.4 firmware; Costean OS only changes how it is shown and set. Three or four pool weights are the firmware's relative share of jobs: with percentages that total 100 they are percentages, but this build has not measured them on a miner. The "of work now" figure on each card is what the firmware reports.</li>
    <li>Pool order is the failover order. The first pool is the primary. Moving a pool keeps its saved password.</li>
    <li>There is no on/off switch for a pool in the stock firmware: "Use this pool" off means the pool is removed from the miner when you save.</li>
    <li>Stratum V1 ↔ V2 changes, adding or removing a pool, and the pool mode need a restart. Percentages and the two-pool balance apply immediately.</li>
  </ul>
</section>
<section class="card c-gold">
  <h2>LTC + DOGE merged mining</h2>
  <div class="small">Scrypt lets the same work count for Litecoin and Dogecoin at once if the pool supports merged mining. The firmware passes your user and password to the pool; set up merged-mining payouts the way your pool documents it (many solo pools take the LTC address as user and <span class="mono">DOGE=&lt;your DOGE address&gt;</span> as password). DOGE credit shows on the pool's own dashboard. Costean OS adds no fee and no pool of its own.</div>
  {#if /LfwNtTUZXEMY2jRjisQfxGzK72o46uaAib/.test(i.stratumUser || '')}<div class="card crit small" data-testid="factory-addr">⚠ This miner still uses the factory-default payout user from the stock image (<span class="mono">LfwNtTUZ…aAib.nexusl1</span>, not your wallet). Enter your own LTC address above.</div>{/if}
  <div class="mute small gap6">Make Pool 1 your own pool and wallet. After a clean install the miner starts on the factory-default pool until you change it.</div>
</section>
{:else}<div class="card mute">Connecting…</div>{/if}
<style>
.fm{display:grid;gap:10px;align-content:start}.r2{display:flex;gap:10px;flex-wrap:wrap;align-items:end}.r2>*{flex:1;min-width:140px}.nowrap{flex-wrap:nowrap}
.pool{box-shadow:inset 3px 0 0 var(--pc,var(--line2)),var(--shadow)}.pool.off{opacity:.7}.sm{padding:3px 9px;font-size:12px}
.split{margin:10px 0;display:grid;gap:10px}
.wgrid{display:grid;gap:8px}.wrow{display:grid;grid-template-columns:12px minmax(0,1.3fr) auto minmax(90px,2fr) 64px 14px;gap:10px;align-items:center}
.wrow .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.wrow .rg{padding:0;accent-color:var(--acc)}.wrow .pc{padding:5px 6px;text-align:right}.swatch{width:12px;height:12px;border-radius:4px}
.bar5{display:flex;height:26px;border-radius:8px;overflow:hidden;border:1px solid var(--line2);background:#0e1013}.bar5 i{display:flex;align-items:center;justify-content:center;font:700 11px var(--mono);color:#1a0f08;font-style:normal;white-space:nowrap;overflow:hidden;transition:width .15s}
.sv2{border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:#121418}
.warnbox{border:1px solid var(--warn);background:color-mix(in srgb,var(--warn) 10%,transparent);margin:10px 0}.notes{margin:0;padding-left:18px;display:grid;gap:4px}.gap6{margin-top:6px}
@media (max-width:700px){.wrow{grid-template-columns:12px minmax(0,1fr) 64px 14px;grid-template-areas:"s n p u" "r r r r"}.wrow .tag{display:none}.wrow .swatch{grid-area:s}.wrow .nm{grid-area:n}.wrow .rg{grid-area:r}.wrow .pc{grid-area:p}.wrow>.mute{grid-area:u}.seg{flex-wrap:wrap}}
</style>
