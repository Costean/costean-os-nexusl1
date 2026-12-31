# Costean OS for the BitLuck Nexus L1, v1.0.4.4-costean.12 (experimental)

Logs release. Only the web UI changed. The app image (mining firmware and LCD) is byte-for-byte the costean.11 one. Nothing in this release changes miner settings or adds automatic miner actions.

- **Diagnostics & Logs, detailed:** every log line shows the browser's local date and time, worked out from the line's uptime and the miner's `uptimeSeconds`. ANSI colour codes are stripped.
- **Event timeline:** built in this browser from changes in `/api/system/info` (restart seen as uptime going back, with the last reset reason; fallback pool on/off; pool connected/disconnected; ASIC shutdown and resume, marked overheat when the temperature is near the limit; temperature within 3 °C of the overheat limit; frequency/voltage changes; pool setting changes; miner not answering) plus warning and error log lines. Kept in this browser (up to 200 events) and collected while any Costean OS page is open, not only Diagnostics. **Events are only recorded while the interface is open in a browser.**
- **Filters:** severity (all / warnings+ / errors), category, search, pause/resume, follow new lines, and **Download .txt** (timeline plus every buffered line).
- **Noise hidden by default**, with toggles: share submits and their accepted replies, ping task, power_management and "tmp1075 vs tps" repeats, http_cors. Warnings and errors are always shown. When the buffer is full, noisy lines are dropped before useful ones.
- **Chip Balance (read-only):** from the firmware log line `history: nonce distribution: …` (one work count per chip). One bar per chip with its share of the total and its difference from the average; a chip 5% or more below the average is flagged. **Start measuring** compares chips from that point using the difference between readings, and restarts the baseline if the counts drop (miner restart). The last reading and its time are remembered. A compact version is on the Dashboard under the hash board. It updates only while the log stream is connected. These are work counts, not temperatures, and there are no per-chip tuning controls.
- **Install:** if you are on costean.10 or costean.11, upload only `www.bin` (the app is identical). Otherwise OTA-upload `esp-miner-NexusL1.bin`, wait for the reboot, then `www.bin`. Over USB, flash the factory image at 0x0 (this resets settings).

| File | SHA-256 |
| --- | --- |
| `esp-miner-factory-NexusL1-v1.0.4.4-costean.12.bin` | `80020a152af39c9d7bc24706217677d6ba283976ccc1e9efd455d50c6d5e953e` |
| `costean-nexusl1-factory-v1.0.4.4-costean.12.zip` | `e3a418d44bcfd2dccf8be456ecd5b1b8546a233b29c375526656ef963e031c52` |
| `esp-miner-NexusL1.bin` | `2481da17c30fe02515ddfc9348e3e5fffafc4c51dd85d4c4134c8bf2ad660db8` |
| `www.bin` | `4e2ff17ee7f25583423b4c217eb5860c66c7f8f34699450d78cab4652b34537d` |
