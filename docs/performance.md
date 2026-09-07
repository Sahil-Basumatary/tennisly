# Performance

Tennisly measures each path separately. In-process CPU latency, replay generation, database writes, batch ingestion, HTTP cache collapse, and WebSocket delivery are not interchangeable.

Every published result records its hardware, environment, warm-up, concurrency, dataset, and limits. Cold starts and warm runs remain separate. The current targets live in [Service level objectives](slo.md).

## Current optimisations

| Area | Change | Why |
|---|---|---|
| Match list | `@EntityGraph(players)` + `point_count` column | Was 1+2N queries; list no longer counts points |
| Match get | Redis `live-match:{id}` snapshot, else DB row | Avoid loading point tapes for a count |
| Match indexes | `V3__match_list_indexes.sql` | Filtered catalogue sorts |
| Gateway API keys | Redis cache of successful validates (TTL 30s) | `/api/v1/**` was a user-service round-trip |
| Web rankings BFF | `Cache-Control: private, max-age=30, stale-while-revalidate=60` | Backend already Redis-cached |
| Match centre | `next/dynamic` court panel + `optimizePackageImports` | Keep 3D/chart code off the critical path |

## Run the tests

The paid public path covers the gateway, tennis-data service, and match service on Render Starter. Auth, user, notification, analytics, and replay remain outside production SLO gates until they are always on.

| Command | Measures |
|---|---|
| `make jmh` | In-process CPU latency and decision throughput |
| `make jmh-replay` | Replay solver and frame generation |
| `make jmh-archive` | In-memory archive processing |
| `make load-durable` | Atomic HTTP and Postgres match writes |
| `make load-bulk` | Transactional batches and staging promotion |
| `make load-http-live` | Near-live HTTP through a local edge stand-in |
| `make load-http-live-stack` | Near-live HTTP with match service, Postgres, and Redis |
| `make load-websocket` | STOMP delivery latency and correctness |
| `make load-live-capacity` | Backpressure, replay, and node failure |
| `make perf-evidence` | Three-fork JMH and cold and warm HTTP evidence |

```bash
export BASE_URL=https://api-gateway-lryh.onrender.com
SCENARIO=smoke ./scripts/k6-load.sh
SCENARIO=load ./scripts/k6-load.sh
# Use burst or soak when needed
```

The scenarios are `smoke` for 30 seconds with 1 VU, `load` ramping to 8 VUs, `burst` with 20 VUs, and `soak` for 30 minutes. Use `./scripts/perf-failure-modes.sh` for the failure-mode checks.

JFR is local only. Run it with `JFR_PID=... make jfr`. Never expose JFR or Prometheus on public Render.

## Live scores

The public site uses near-live HTTP rather than a WebSocket for every viewer. Animated court replay remains optional and cacheable. A point write returns HTTP 201 only after Postgres commits the point, counter, event log, and outbox row.

| Audience request | Edge TTL | Origin work |
|---|---|---|
| Ticker strip | `s-maxage=3`, `stale-while-revalidate=10`, 10s client / 30s hidden tab | Redis `live-ticker:v1`, else two bounded status pages (size 12) |
| Match-centre score | `s-maxage=2` while live; 24h immutable when completed | Compact live document keyed by `liveSequence` |
| Court point tape | sealed sequences `immutable`; newest point `s-maxage=2` | Replay-service miss only; engine version is part of the cache key |
| Event recovery | Never CDN-cached; BFF single-flight + Redis 1s private page | Genuine gaps only (`liveSequence > cursor + 1`); join and one-step skip `/events` |

Match-centre scores target **2 to 3 seconds** of freshness. The ticker targets about **10 seconds**. ETags return 304 when a sequence has not changed.

Do not run live HTTP load against tennisly.tv until the Vercel usage dashboard has been checked. `make load-http-live` uses a local Python CDN stand-in. `make load-http-live-stack` adds the match service, Postgres, and Redis.

Staging can enable WebSocket wake-up with `NEXT_PUBLIC_LIVE_TRANSPORT=hybrid` and `NEXT_PUBLIC_MATCH_WS_URL`. Public production uses HTTP.

The original recovery-stampede run and corrected recovery behaviour are recorded in [the cache baseline](../tests/load/baselines/2026-08-26-http-live-cache.md) and [the recovery baseline](../tests/load/baselines/2026-08-26-http-live-recovery.md).

## Public regions

| Piece | Typical region | Note |
|---|---|---|
| Vercel | `lhr1` (London) | `apps/web/vercel.json` |
| Render | Dashboard (often US) | Blueprint does not pin region |
| Neon | Check console (`eu-west-2` in examples) | Cross-region RTT is reported, not migrated here |

Record the actual regions with every public result. Do not infer them from local configuration.

## Current evidence

The table below is a short index. Each linked baseline contains the hardware, environment, run shape, raw summary, and limits.

| Path | Result | Evidence |
|---|---|---|
| In-process CPU pipeline | **13.2 µs p99** across 3 forks | [v2 session](../tests/load/baselines/2026-08-26-v2-evidence.md) |
| Replay full pipeline | **27,962 frames/s** across 3 forks | [v2 session](../tests/load/baselines/2026-08-26-v2-evidence.md) |
| Archive processing | **8.9M events/s** with 1 worker and **27.0M events/s** with 8 | [v2 session](../tests/load/baselines/2026-08-26-v2-evidence.md) |
| Atomic match write | Median **251.9 commits/s** with fsync on | [v2 session](../tests/load/baselines/2026-08-26-v2-evidence.md) |
| Streaming bulk ingest | Median **2,744 batch points/s**, **25,608 staging rows/s**, and **26,297 promote rows/s** | [v2 session](../tests/load/baselines/2026-08-26-v2-evidence.md) |
| Near-live HTTP real stack | **142×** collapse at 100 VUs and **597×** at 1,000, with 0 recovery requests during play | [recovery baseline](../tests/load/baselines/2026-08-26-http-live-recovery.md) |
| WebSocket delivery | **33 ms** realistic and **28 ms** hot-topic p99 across 100 clients, with 0 gaps, duplicates, or errors | [WebSocket baseline](../tests/load/baselines/2026-08-22-live-websocket.md) |
| Warm public gateway | **682 ms p50**, **1.84 s p95**, and **1.97 s p99**, missing the public target | [public baseline](../tests/load/baselines/2026-08-22-smoke-live.md) |

Historical one-fork runs, before-and-after tests, and every older result remain in the [baseline index](../tests/load/baselines/README.md).

## Known limits

- Sub-1 ms applies only to the in-process JMH CPU pipeline
- Replay reached 27,962 full-pipeline frames/s. The 50k, 100k, and 250k ladders missed
- Some warm atomic-write runs missed the 250 ms p99 target
- Public player, ranking, and in-progress match lists are still unbounded
- Near-live HTTP tests use a local edge stand-in rather than Vercel
- The local WebSocket run passed at 100 clients and failed its latency gate at 1,000 clients
- The 100,000-viewer test has not run on a distributed cluster
- Local load generators, services, databases, and clocks share one laptop

## 100,000-viewer testing

The target is 100,000 concurrent viewers, not 100,000 origin WebSockets. Public traffic uses compact, edge-cached HTTP. STOMP remains available to a capped hybrid cohort. This is a design target rather than a measured result.

- Postgres assigns each match event a sequence in the same transaction as the event log and outbox row
- WebSocket envelopes carry the event ID, sequence, timestamps, and current snapshot
- `GET /api/matches/{matchId}/events?afterSequence=N&limit=1000` replays missed events
- Redis Pub/Sub fans events out between service instances, while Postgres remains the recovery source
- A keyed scheduler preserves order per match, and backpressure disconnects slow clients before they stall healthy ones

`commitObservedAt` is captured after Spring reports a successful commit. It is an application-side lower bound rather than the Postgres WAL flush time. Client tests measure from that field and record clock synchronisation.

The provider-neutral jobs live in [the Kubernetes scale harness](../infrastructure/kubernetes/live-100k/README.md). `make load-live-scale` ramps from 100 to 100,000 and stops at the first failed gate. The local harness refuses more than 10,000 clients.

A publishable result requires a distributed run with global latency, connection, correctness, resource, network, load-generator, and image-digest evidence. Per-worker p99 values must not be averaged.

## Record a result

Commit a row in `tests/load/baselines/` after a reviewed warm run:

```
date:
origin:
scenario:
hardware:
warmup:
p50_ms / p95_ms / p99_ms:
rps:
error_rate:
dataset:
limitations:
```

Distinguish **JMH**, **service**, **public API**, and **browser** numbers. Cold start is a separate dataset.

## API key cache

Revoke can lag up to **TTL seconds** (default 30). Keep TTL short.

## Not yet included

- Paid Redis/Neon, region migration, service consolidation
- Analytics/replay production SLOs (no live ES/R2 yet)
