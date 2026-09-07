# Realistic live-scale attempt, 22 August 2026

This staged attempt targeted 100,000 concurrent STOMP subscribers across 8 match topics. The laptop passed at 100 clients and failed at 1,000. The 100,000-client stage did not run.

## Run

| Field | Value |
|---|---|
| Date | `2026-08-22` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 and k6 v2.1.0 |
| Topology | 1 match-service JVM and k6 on the host, with Postgres 16.11 and Redis 7 on local container ports |
| Disabled | Kafka and upstream ingestion |
| Cluster access | No kubeconfig, Docker CLI, or cloud credentials, as recorded in the [preflight](2026-08-22-live-100k-preflight.md) |
| Ramp | Subscribers used `SUBSCRIBER_RAMP`, and writers started after the ramp |
| Latency | `now - commitObservedAt` for in-order live frames |

## Stages

| Stage | Clients | p50 | p95 | p99 | Subscribed | Unrecovered | Result |
|---|---:|---:|---:|---:|---:|---:|---|
| 100 realistic | 100 | 8 ms | 23 ms | 30 ms | 100/100 | 0 | pass |
| 1,000 realistic | 1,000 | 27 ms | 708 ms | 1,661 ms | 456/1000 | 0 | fail p99 and incomplete plateau |
| 10,000 | n/a | n/a | n/a | n/a | n/a | n/a | not run, previous gate failed |
| 25,000 / 50,000 / 100,000 | n/a | n/a | n/a | n/a | n/a | n/a | not run, no cluster |

## Stage details

- At 100 clients, the run delivered 5,400 messages across 8 topics and 1 node. Connect failures, duplicates, malformed frames, unrecovered gaps, and sequence violations were 0. The database held 488 event-log rows and 488 outbox rows, and the active-session gauge returned to 0
- At 1,000 clients, correctness still held with 0 unrecovered gaps, duplicates, malformed frames, or write failures. Only 456 subscriber functions completed, and 773 VUs were interrupted during graceful stop. Connect p99 reached 805 ms, delivery p99 reached 1.66 s against a 50 ms gate, and `publish_max` reached 725 ms

The failed stage had one JVM, k6, Postgres, and Redis sharing 10 cores. It is a laptop topology limit rather than a passing 1,000-client result.

## Cluster run

The cluster stages did not run because `APPROVE_SCALE_PROVISION` was not set, `MATCH_SERVICE_IMAGE` was unset, and `kubectl` had no context. The manifests and runner live under `infrastructure/kubernetes/live-100k/` and `scripts/match-live-scale.sh`.

## Run it again

```bash
WS_MODE=realistic WS_CLIENTS=100 SUBSCRIBER_RAMP=5s WRITER_START=5s WS_HOLD_MS=15000 WS_DURATION=15s make load-websocket
APPROVE_SCALE_PROVISION=true MATCH_SERVICE_IMAGE=...@sha256:... PROFILE=realistic make load-live-scale
```

The second command requires an approved cluster and immutable image digest.

## Limits

- One load generator and one match-service JVM shared 16 GiB
- Local percentiles came from one k6 process. Distributed runs require Prometheus native histograms
- Redis Pub/Sub was at-most-once, with Postgres replay as the recovery plane
