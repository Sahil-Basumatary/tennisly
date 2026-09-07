# Live WebSocket delivery, 22 August 2026

This local run measured delivery from the Postgres commit callback to STOMP client receipt. It was not a production or 100,000-client test.

## Run

| Field | Value |
|---|---|
| Date | `2026-08-22` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 |
| Topology | Match service and k6 on the host, with Postgres 16.11 and Redis 7 on local container ports |
| Disabled | Kafka and upstream ingestion |
| Warm-up | 5 unmeasured point writes per match before subscribers connected |
| Payload | Full `MatchLiveEventResponse` snapshots over raw WebSocket STOMP |

## Results

| Profile | Shape | Messages | p50 | p95 | p99 | Max | Result |
|---|---|---:|---:|---:|---:|---:|---|
| Realistic | 100 clients, 8 topics, 8 writers, 250 ms pause | 3,500 | 6 ms | 21 ms | 33 ms | 35 ms | Pass |
| Hot match | 100 clients, 1 topic, 1 writer, 100 ms pause | 7,400 | 6 ms | 19 ms | 28 ms | 39 ms | Pass |
| Two-node hot | 100 clients split across 2 nodes and 1 topic | 7,200 | 8 ms | 26 ms | 35 ms | 56 ms | Pass |
| Two-node realistic | 100 clients, 2 nodes, 8 topics, 8 writers | 3,100 | 12 ms | 78 ms | 109 ms | 123 ms | Fail, p99 above 50 ms |

The realistic and hot single-node profiles each used a 10-second write stage. Their STOMP connection p99 values were 160.01 ms and 125.01 ms. Both connected 100 of 100 clients and recorded 0 write failures, sequence gaps, duplicate sequences, malformed frames, or database sequence violations.

The realistic profile recorded 336 event-log rows and 336 outbox rows. The hot profile recorded 81 of each.

For two-node fanout, HTTP writes entered node one while subscribers were divided evenly between both nodes. Redis Pub/Sub sent each envelope to both local STOMP brokers. The hot profile delivered 3,672 messages through node one and 3,528 through node two. It recorded 79 event-log rows, 79 outbox rows, and 0 write failures, gaps, duplicates, malformed frames, or sequence violations.

The two-node realistic profile recorded 304 event-log rows and 304 outbox rows with 0 correctness failures. Its 109 ms p99 missed the latency gate while both service JVMs, Postgres, Redis, and k6 shared 10 CPU cores.

## Reconnect exercise

Twenty hot-topic clients completed 3 connections each. The harness observed 40 planned reconnects, 60 of 60 successful STOMP connections, 580 messages, 9 ms delivery p99, and 0 gaps or duplicates.

This run validates reconnect and resubscribe measurement. Missed-event replay, slow-client isolation and node-kill recovery are in [2026-08-22-live-capacity.md](2026-08-22-live-capacity.md).

## Cold-run observation

The first un-warmed 10-client run measured 57 ms delivery p99 and failed the 50 ms gate. After adding explicit unmeasured point warm-up, the equivalent run measured 9 ms p99 with 0 correctness failures.

## Run it again

```bash
make load-websocket
WS_MODE=hot WS_CLIENTS=100 POINT_INTERVAL_MS=100 make load-websocket
MATCH_INSTANCE_COUNT=2 WS_MODE=hot WS_CLIENTS=100 POINT_INTERVAL_MS=100 make load-websocket
SUBSCRIBER_ITERATIONS=3 WS_HOLD_MS=3000 make load-websocket
```

The harness stores raw output under `.run/performance/`, validates durable event/outbox counts, verifies per-match sequence continuity, removes only rows bearing its run prefix, and refuses more than 10,000 local clients unless explicitly overridden.

## Limits

- The load generator, services, databases, and clocks shared one laptop
- `commitObservedAt` came from Spring immediately after commit rather than the Postgres WAL
- Each node used Spring's in-memory broker for its connected clients
- Redis Pub/Sub was at-most-once, with Postgres sequence replay as the recovery source
- The distributed 100,000-client test did not run. Backpressure, replay, and node-kill evidence is in the [live-capacity baseline](2026-08-22-live-capacity.md)
