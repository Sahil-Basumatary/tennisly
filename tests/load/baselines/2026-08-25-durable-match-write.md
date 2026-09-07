# Atomic match writes, 25 August 2026

This local run measured durable HTTP writes to Postgres. It was separate from in-memory benchmarks, bulk COPY, and production Render traffic.

## Committed data

One successful `POST /api/matches/{id}/points` returns HTTP 201 after one Postgres transaction commits all four records.

- New `match_points` row
- One `UPDATE matches ... RETURNING` for `point_count`, `live_sequence`, and `current_score`
- `match_event_logs` audit row
- `match_outbox` event row

Redis snapshot and Kafka realtime publication run after commit. Kafka was disabled. `fsync` was not disabled. `synchronous_commit=on`.

## Run

| Field | Value |
|---|---|
| Time | `2026-08-25T21:44Z` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 |
| Topology | Match service and k6 on the host, with Postgres 16.11 Alpine and Redis 7 in local Docker |
| Ports | Postgres 15432, Redis 16379, match service 18094 |
| Hikari pool | 16 |
| Load | 8 measured VUs, each writing sequentially to its own match |
| Timing | 10 seconds at 2 VUs for warm-up, then 30 seconds measured |
| Postgres | `synchronous_commit=on`, `wal_compression=off`, and `shared_buffers=128MB` |
| Pending container settings | Compose requested `shared_buffers=256MB` and `wal_compression=on` for the next recreation. This run used the existing container |

## Change

The [22 August baseline](2026-08-22-durable-match-write.md) used JPA entity-graph writes, stored the outbox row inside the transaction, and ran fanout after commit.

This run used a slim snapshot read, one `UPDATE ... RETURNING`, prepared JDBC inserts, and post-commit `fanoutAfterCommit` without a second outbox write.

## Results

| Metric | 22 August | 25 August | Observed change |
|---|---:|---:|---:|
| Measured commits | 8,119 | 19,160 |  |
| Durable throughput | 270.63 commits/s | **638.67 commits/s** | 2.36× |
| p50 | 20.99 ms | 10.03 ms | 52.2% lower |
| p95 | 72.09 ms | 24.87 ms | 65.5% lower |
| p99 | 150.51 ms | 41.56 ms | 72.4% lower |
| Errors | 0 | 0 |  |

The current durability check found 21,581 point counters, point rows, audit events, and outbox events, with 0 sequence violations and no missing or duplicate records.

The run passes the local p95 < 100 ms, p99 < 250 ms, and error rate < 0.1% gates.

## Run it again

Run `make load-durable`. The harness refuses non-loopback targets, starts its own match service on port 18094, verifies all four Postgres durability counts, and stores raw output under `.run/performance/`.

## Limits

This result does not represent 639 concurrent users, multiple service nodes, Kafka acknowledgement, or crash recovery. It records 638.67 committed point transactions/s for this local single-instance topology.
