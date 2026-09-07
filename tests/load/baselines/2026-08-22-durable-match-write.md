# Durable match writes, 22 August 2026

This local run measured durable HTTP writes through one match-service instance. It was not an in-memory benchmark or a production Render test.

## Committed data

One successful `POST /api/matches/{id}/points` returns HTTP 201 after one Postgres transaction commits all four records.

- New `match_points` row
- Updated `matches.point_count` and score
- `match_event_logs` audit row
- `match_outbox` event row

Redis snapshot and Kafka realtime publication run after commit. Kafka was disabled for this run. Blank external fanout clients make the scheduled outbox relay a no-op after reading the durable row.

## Run

| Field | Value |
|---|---|
| Date | `2026-08-22` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 |
| Topology | Match service and k6 on the host |
| Data services | Postgres 16.11 Alpine and Redis 7 in local Docker |
| Hikari pool | 10 |
| Load | 8 measured VUs, each writing sequentially to its own match |
| Timing | 10 seconds at 2 VUs for warm-up, then 30 seconds measured |
| Dataset | 20 isolated benchmark matches covering every global k6 VU slot |

## Change

Every request cached Redis and published Kafka inside the database transaction, then submitted an immediate outbox-drain task after commit. The bounded executor eventually pushed drain work back onto request threads.

The transaction writes the outbox first. Realtime Redis/Kafka fanout starts only after a successful commit, and scheduled polling owns external outbox delivery.

## Results

| Metric | Before | After | Observed change |
|---|---:|---:|---:|
| Measured commits | 4,677 | 8,119 |  |
| Durable throughput | 155.90 commits/s | 270.63 commits/s | 73.6% higher |
| p50 | 34.07 ms | 20.99 ms | 38.4% lower |
| p95 | 129.42 ms | 72.09 ms | 44.3% lower |
| p99 | 367.70 ms | 150.51 ms | 59.1% lower |
| Errors | 0 | 0 |  |
| Equal durability counts | 5,232 | 9,378 | No missing or duplicate records |

Each durability count covers point counters, point rows, audit events, and outbox events.

The run passes the local p95 < 100 ms, p99 < 250 ms, and error rate < 0.1% gates.

## Run it again

Run `make load-durable`. The harness refuses non-loopback targets, starts its own match-service on port 18094, verifies all four Postgres durability counts, removes only rows bearing its run prefix, and stores raw output under `.run/performance/`.

## Limits

This result does not represent 270 concurrent users, multiple service nodes, cross-region latency, Kafka acknowledgement, external fanout capacity, or crash recovery. It records 270.63 committed point transactions/s for this local single-instance topology.
