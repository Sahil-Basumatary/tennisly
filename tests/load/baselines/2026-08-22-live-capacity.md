# Live capacity stages, 22 August 2026

This local run covered backpressure, reconnect replay, and node-kill recovery. It was not a production or 100,000-client test.

## Run

| Field | Value |
|---|---|
| Date | `2026-08-22` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 |
| Topology | Match service and k6 on the host, with Postgres 16.11 and Redis 7 on local container ports |
| Disabled | Kafka and upstream ingestion |
| Method | `make load-live-capacity`, followed by focused reruns after harness fixes |
| Latency | `now - commitObservedAt` for in-order live frames |
| Slow clients | Tagged `{client:slow}` and excluded from the p99 gate |

## First run

The first combined run at `.run/performance/live-capacity-20260822T161248Z.txt` passed sanity-hot and failed the other 3 stages.

| Stage | First result |
|---|---|
| sanity-hot | Pass |
| backpressure | 66 ms healthy p99 against a 50 ms gate, with 0 unrecovered gaps |
| recovery-replay | 1 unrecovered gap, 43 ms p99, and 438 recovered events |
| failover | 241 ms p99 against an 80 ms gate, with 0 unrecovered gaps and 20 failovers |

Three harness changes preceded the reruns.

- Live sequence jumps remain `ahead` until HTTP replay fills the gap
- Replay HTTP runs before reconnect rather than inside the STOMP message handler
- Send limits are 500 ms and 16 KiB, with a 250 ms slow-client delay

## Rerun results

| Stage | Clients | Topology | p50 | p95 | p99 | Gate | Unrecovered | Recovered | Result |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|
| sanity-hot | 20 | 1 node, 1 topic | 6 ms | 12 ms | 15 ms | 50 ms | 0 | n/a | pass |
| backpressure | 40 (20% slow) | 1 node, 1 topic | 8 ms | 25 ms | 37 ms | 50 ms healthy | 0 | n/a | pass |
| recovery-replay | 20 × 3 sessions | 1 node, 1 topic | 5 ms | 9 ms | 13 ms | 50 ms | 0 | 460 | pass |
| failover | 20 × 3 sessions | 2 nodes, kill node 2 at 6s | 5 ms | 33 ms | 58 ms | 80 ms | 0 | 169 | pass |

The p50 column is k6 `med` for `live_ws_delivery_ms{client:normal}`.

## Stage details

- Sanity-hot delivered 1,200 messages with 20 of 20 clients connected. Write failures, gaps, duplicates, malformed frames, and sequence violations were 0, and event-log rows equalled outbox rows
- Backpressure delivered 1,764 messages, including 630 tagged slow. Healthy-client p99 was 37 ms, while the combined p99 was seconds by design. `AbortPolicy`, the 500 ms send limit, and the 16 KiB buffer disconnected slow sessions without blocking the fanout pool
- Recovery-replay completed 40 planned reconnects and 60 of 60 STOMP connections. It delivered 640 live messages and filled 460 events through `GET /api/matches/{id}/events`, with 0 replay HTTP failures or unrecovered gaps
- Failover killed node 2 at 6 seconds while writers stayed on node 1. All 20 clients failed over, with 1,304 live messages, 169 replayed events, and 0 unrecovered gaps. A curl failure against the dead node after the run was expected

## Run it again

```bash
make load-websocket-backpressure
make load-websocket-recovery
make load-live-capacity
```

Raw k6 JSON stays under `.run/performance/` (gitignored).

## Limits

- The load generator, service JVMs, Postgres, Redis, and clocks shared one laptop
- `commitObservedAt` was the Spring after-commit timestamp rather than the Postgres WAL flush
- Each node used Spring's in-memory broker. Redis Pub/Sub was the at-most-once cross-node bus
- Failover used an 80 ms gate because reconnect and node loss differ from the healthy 50 ms path
- The separate two-node, eight-topic, 100-client run recorded 109 ms p99 and was not repeated here
- The provider-neutral objects under `infrastructure/kubernetes/live-100k/` were not executed
