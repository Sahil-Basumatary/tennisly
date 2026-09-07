# Public gateway smoke, 22 August 2026

All 39 HTTP requests returned 200, but the run missed the public-gateway latency target.

## Run

| Field | Value |
|---|---|
| Time | `2026-08-22T09:50Z` |
| Origin | `https://api-gateway-lryh.onrender.com` |
| Client | UK laptop, arm64, Temurin 21.0.10 |
| Scenario | k6 `smoke` with 1 VU, 10 seconds of warm-up, and 30 seconds measured |
| Warm-up | Dedicated k6 stage. Custom trends contain 13 catalogue loops, about 4 warm and 9 measured |
| Result | 0 of 39 HTTP requests failed, giving a 0% error rate |
| Throughput | 0.89 requests/s |
| Dataset | Live catalogue with `gender=MALE` and `status=IN_PROGRESS` |

## Results

| Metric | p50 | p95 | p99 | SLO (p95 / p99) |
|---|---:|---:|---:|---|
| all `http_req_duration` | 682 ms | 1.84 s | 1.97 s | 250 ms / 500 ms, **miss** |
| players `GET /api/tennis/players?gender=MALE` | 682 ms | 937 ms | 1.15 s | **miss** |
| rankings `GET /api/tennis/rankings?gender=MALE&type=SINGLES` | 288 ms | 434 ms | 463 ms | p95 **miss**, p99 **hit** |
| matches `GET /api/matches?status=IN_PROGRESS` | 1.41 s | 1.96 s | 1.98 s | **miss** |

Single-request curl checks after a health ping were not percentile samples. Health TTFB was 409 ms. Players took 469 ms to first byte and 734 ms in total, rankings took 848 ms and 1.10 s, and matches took 1.77 s and 1.94 s.

Follow-up GET responses contained 539 KB for 1,450 players, 92 KB for 422 rankings, and 263 KB for 230 in-progress matches.

## Limits

- Traffic travelled from the UK through Cloudflare to Render, whose region was not pinned and was often in the US, then to Neon, with `eu-west-2` used in examples
- Player, ranking, and match responses were unbounded because pagination had not been deployed
- The local `forks=0` JMH result was a discarded debug run. Use the [forked JMH baseline](2026-08-22-jmh-forked.md)
- This run did not measure same-region Redis, indexed Neon from inside Render, Vercel LCP, INP, or CLS, WebSocket delivery, `/api/v1`, burst, soak, or JFR
