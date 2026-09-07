# Performance baselines

This directory contains reviewed benchmark summaries. Each record keeps its original environment, method, result, and limitations. The current overview lives in [Performance](../../../docs/performance.md).

## Evidence index

| Date | Record | Scope |
|---|---|---|
| 26 Aug 2026 | [v2 evidence](2026-08-26-v2-evidence.md) | Three-fork engine 2.0, archive, atomic-write, and streaming-ingest session |
| 26 Aug 2026 | [HTTP live cache](2026-08-26-http-live-cache.md) | Initial local cache-collapse run that exposed a recovery stampede |
| 26 Aug 2026 | [HTTP live recovery](2026-08-26-http-live-recovery.md) | Corrected recovery and real-stack runs at 100 and 1,000 VUs |
| 25 Aug 2026 | [Replay physics](2026-08-25-replay-physics.md) | Historical single-fork engine 1.0 replay throughput |
| 25 Aug 2026 | [Archive tape](2026-08-25-archive-tape.md) | Historical single-fork in-memory archive throughput |
| 25 Aug 2026 | [Durable match write](2026-08-25-durable-match-write.md) | Historical single-run JDBC atomic-write throughput |
| 25 Aug 2026 | [Bulk ingest](2026-08-25-bulk-ingest.md) | Historical transactional batch and staging throughput |
| 22 Aug 2026 | [Public smoke](2026-08-22-smoke-live.md) | First public gateway run, which missed the latency target |
| 22 Aug 2026 | [Forked JMH](2026-08-22-jmh-forked.md) | Two-fork in-process hot-path latency |
| 22 Aug 2026 | [CPU decision throughput](2026-08-22-cpu-decision-throughput.md) | Before-and-after throughput and allocation |
| 22 Aug 2026 | [Durable match write](2026-08-22-durable-match-write.md) | Before-and-after Postgres commit throughput |
| 22 Aug 2026 | [Live WebSocket](2026-08-22-live-websocket.md) | 100-client and two-node profiles, including a failed eight-topic latency gate |
| 22 Aug 2026 | [Live capacity](2026-08-22-live-capacity.md) | Backpressure, replay, and node-kill stages with zero unrecovered gaps |
| 22 Aug 2026 | [100k preflight](2026-08-22-live-100k-preflight.md) | Tooling was present, but no cluster or kubeconfig was available |
| 22 Aug 2026 | [100k realistic](2026-08-22-live-100k-realistic.md) | 100 clients passed, 1,000 failed, and 100,000 did not run |
| 22 Aug 2026 | [100k hot](2026-08-22-live-100k-hot.md) | Did not run because the realistic 100,000-client stage had not passed |

## Supporting files

| File | Purpose |
|---|---|
| [Replay engine 2.0 hashes](replay-golden-sha256.txt) | Current deterministic replay fixtures |
| [Replay engine 1.0 hashes](replay-golden-sha256-v1.txt) | Compatibility fixtures for stored engine 1.0 artifacts |
| [v2 local floors](v2-floors.json) | Local regression floors with 20% slack, separate from pull-request CI |

## Reading the results

- A result applies only to its recorded revision, hardware, regions, dataset, concurrency, and warm-up
- JMH latency, replay frames per second, archive events per second, Postgres commits per second, and ingest rows per second are separate measurements
- Cold and warm runs, single and multiple forks, and local and public environments must remain separate
- Local HTTP tests use a CDN stand-in rather than Vercel
- WebSocket runs measure a selected client cohort rather than total viewer capacity
- The distributed 100,000-viewer test has not run
- Percentiles from separate workers must not be averaged
- Failed targets remain part of the evidence

## Add a baseline

Store raw output under the gitignored `.run/performance/` directory. Commit only a reviewed Markdown summary with a dated filename.

```text
date:
revision:
origin:
scenario:
hardware:
regions:
dataset:
warmup:
concurrency:
p50_ms:
p95_ms:
p99_ms:
throughput:
error_rate:
result:
limitations:
```
