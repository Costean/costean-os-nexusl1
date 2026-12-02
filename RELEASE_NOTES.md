# Costean OS for the BitLuck Nexus L1, v1.0.4.4-costean.11 (experimental)

Pools release. Only the web UI changed: the Pools & Stratum page now supports up to 4 pools and a protocol choice per pool. The app image (mining firmware and LCD) is byte-for-byte the costean.10 one. There is no auto-tune.

- **4-pool split:** Failover (primary + fallback) or Split. In Split mode each pool gets a whole-number percentage and the total must be 100. Two pools are saved as the firmware's `poolBalance` (1-99) plus matching weights; three or four pools are saved as per-pool `weight`. Pool order is the failover order. "Even split" and "Make it 100%" helpers, a preview bar and live per-pool status (connection, SV1/SV2, lock, % of work now, ping, difficulty) are included.
- **Stratum V2 is experimental and untested on the NexusL1.** Keep a Stratum V1 pool as the fallback.
- **Protocol per pool:** Stratum V1, Stratum V1 over TLS, or Stratum V2 (experimental), using the stock fields `protocol`, `tls`, `enonceSubscribe`, `sv2AuthorityPubkey`, `sv2ChannelType`. V2 shows an optional authority key (format check only) and a channel type. V1 stays the fallback; the page warns if all enabled pools are V2.
- **Restart rule (as in the stock UI):** a restart is needed when the pool count changes, a pool's protocol changes in its slot, or the pool mode changes. The page sends `restartRequired` and asks before restarting. Weight and balance changes apply immediately.
- **Pool off:** the stock API has no per-pool on/off flag, so a pool switched off is removed from the miner on save.
- **Profiles and schedules:** keep working; they re-send the current pool block unchanged (covered by tests).
- **Unchanged:** default pool and stratum user, mining/ASIC/power/fan code, LCD, partition layout.
- **Limitations:** 3-4 pool weights are the stock "relative share of jobs" (true percentages only when they total 100) and were not bench-measured. Behaviour when a split pool goes offline is undocumented. The `sv2ChannelType` meaning (0 extended / 1 standard) is inferred. V2 on this miner is untested; there is no certificate option in the stock API.
- **Install:** OTA-upload `esp-miner-NexusL1.bin` only if you are not already on costean.10 (it is identical), then upload `www.bin`. Over USB, flash the factory image at 0x0 (this resets settings).

| File | SHA-256 |
| --- | --- |
| `esp-miner-factory-NexusL1-v1.0.4.4-costean.11.bin` | `ede9f55e230e880a50086a453fec19fcff43d590dd76b96f076b676d4b0dd33e` |
| `costean-nexusl1-factory-v1.0.4.4-costean.11.zip` | `d1d96ec8e8dbd884d1ef89284e0296e394010a761fbeac630f26463690fb5696` |
| `esp-miner-NexusL1.bin` | `2481da17c30fe02515ddfc9348e3e5fffafc4c51dd85d4c4134c8bf2ad660db8` |
| `www.bin` | `cae8b5f504740e6b3a73f22546979d6802f6a0683f8be0b2698dd85c55a3b6ed` |
