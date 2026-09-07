# Corrected HTTP recovery, 26 August 2026

This run measured CDN viewer request rate against origin request rate after removing unnecessary `/events` recovery. It did not test WebSocket capacity, Vercel, or 100,000 concurrent viewers.

The earlier 2-second mock cadence recovered on first join and caused an origin stampede. It remains in the [historical cache baseline](2026-08-26-http-live-cache.md).

## Run

| Field | Value |
|---|---|
| Date | `2026-08-26` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| k6 | Grafana k6 v2.1.0 with ramping VUs |
| Polling | Cursor about every 3 seconds with jitter, and ticker every third cursor request |
| Point cadence | 20 seconds for the Python mock and 15 seconds for the real match-service writer |
| Limits | Local edge stand-in rather than Vercel CDN. Vercel quotas were not used |

## Recovery behaviour

Viewers poll `GET /api/matches/{id}/cursor` with `If-None-Match`. They call `/events` only when `liveSequence > cursor + 1` and `cursor > 0`. A join with `cursor === 0` and a one-sequence advance adopt the compact cursor directly. Recovery remains `private, no-store`, while identical pages coalesce through `singleFlight` in the BFF and for 1 second in Redis.

## Python stand-in

The `make load-http-live` path used the mock and edge in `scripts/live-http-edge.py`.

```bash
HTTP_LIVE_CLIENTS=100 HTTP_LIVE_HOLD_S=25 HTTP_LIVE_POINT_INTERVAL_S=20 make load-http-live
HTTP_LIVE_CLIENTS=1000 HTTP_LIVE_HOLD_S=25 HTTP_LIVE_POINT_INTERVAL_S=20 make load-http-live
```

| Stage | Viewer reqs | Score-cache hits | Origin fetches | `/events` fetches | Unrecovered gaps | Errors |
|---|---:|---:|---:|---:|---:|---:|
| 100 VUs, 3s ramp + 25s hold (`k6-live-http-100-20260826T110313Z`) | 2,644 | 99.16% (2,622 / 2,644) | 22 | 0 | 0 | 0 |
| 1,000 VUs, 5s ramp + 25s hold (`k6-live-http-1000-20260826T110407Z`) | 14,496 | 99.83% (14,472 / 14,496) | 24 | 0 | 0 | 0 |

| Stage | Score-document collapse |
|---|---:|
| 100 viewers | 2,644 / 22 = **120×** |
| 1,000 viewers | 14,496 / 24 = **604×** |

The recovery rate was **0%** at both stages, measured as event fetches divided by cursor polls. Duplicate applications were also **0**.

### Latency

| Stage | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|
| 100 VUs | 0.88 ms | 5.82 ms | 11.5 ms | 156 ms |
| 1,000 VUs | 0.50 ms | 38.6 ms | 55.9 ms | 75.0 ms |

The historical 1,000-VU stampede measured 293 ms p99 and 3,568 `/events` origin fetches. Removing those unnecessary requests reduced the tail. The CPU did not change.

## Real stack

The real stack used match service on port 18096, Postgres on 15432, Redis on 16379, and the Python edge on 18097. One writer VU called `POST /points` every 15 seconds, with HTTP 201 returned only after the atomic commit.

```bash
HTTP_LIVE_CLIENTS=100 POINT_INTERVAL_MS=15000 HTTP_LIVE_HOLD_S=30 make load-http-live-stack
HTTP_LIVE_CLIENTS=1000 POINT_INTERVAL_MS=15000 HTTP_LIVE_HOLD_S=30 make load-http-live-stack
```

| Stage | Cacheable viewer reqs | Score-cache hits | Edge-to-origin fetches | Recovery rate | Unrecovered gaps | Errors |
|---|---:|---:|---:|---:|---:|---:|
| 100 VUs (`k6-live-http-real-100-20260826T110507Z`) | 3,554 | 99.29% (3,529 / 3,554) | 25 | 0% | 0 | 0 |
| 1,000 VUs (`k6-live-http-real-1000-20260826T110625Z`) | 16,722 | 99.83% (16,694 / 16,722) | 28 | 0% | 0 | 0 |

Score-document collapse reached **142×** at 100 VUs from 3,554 requests and 25 origin fetches. At 1,000 VUs it reached **597×** from 16,722 requests and 28 origin fetches.

### Viewer latency (excludes writer POSTs)

| Stage | p50 | p95 | p99 | max |
|---|---:|---:|---:|---:|
| 100 VUs | 1.86 ms | 7.47 ms | 14.6 ms | 56.5 ms |
| 1,000 VUs | 0.40 ms | 22.4 ms | 64.4 ms | 175 ms |

All-request HTTP p99 includes the writer's durable commit. Its maximum was 374 ms at 100 VUs and 533 ms at 1,000 VUs. That time came from the Postgres write rather than viewer score polling.

## Gates

k6 fails the run unless all five gates pass.

- `http_req_failed < 1%`
- Unrecovered gaps equal 0
- Duplicate applications equal 0
- Recovery remains below `0.1%` of cursor polls
- Score-cache hit rate exceeds `98%` at 100 VUs and `99.7%` at 1,000 VUs

The 99.83% result at 1,000 VUs is the `s-maxage=2` and 3-second polling ceiling, with about one origin revalidation per document per TTL against hundreds of viewer requests/s. The 99.9% figure is arithmetic for 10,000 viewers at the same TTLs and was not measured by this run.

## Limits

- `ALLOW_VERCEL_LIVE_HTTP=1` was not set, so this did not test tennisly.tv or Vercel
- The local harness refuses more than 2,000 VUs
- This did not measure Render under production TLS
- Sealed court-replay artifacts use a separate cache policy and were outside this test

The measured ceiling was **1,000 local HTTP viewers** on both the Python stand-in and match-service plus Postgres. Both recorded 0 errors, 0 unrecovered gaps, and 0 recovery origin requests during normal play. The 100,000-viewer design was not tested.
