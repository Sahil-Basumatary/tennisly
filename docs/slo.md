# Service level objectives

These targets cover the warm public path. Cold starts and deployments are recorded separately.

## Scope

Production targets currently include the Vercel web app, API gateway, tennis-data service, match service, Render Redis, and Neon.

Auth, user, notification, analytics, and replay stay outside the production gates until they are always on.

## Service targets

| Measurement | p50 | p95 | p99 | Error rate |
|---|---:|---:|---:|---:|
| Same-region Redis operation | Report | < 3 ms | < 10 ms | Misses reported separately |
| Indexed Neon query | Report | < 25 ms | < 75 ms | Not set |
| Warm backend endpoint | Report | < 100 ms | < 200 ms | < 0.1% |
| Warm public gateway from the UK | < 100 ms | < 250 ms | < 500 ms | < 0.1% |

Selected in-process JMH hot paths have a p99 target below **1 ms**. This target does not apply to HTTP or database commits.

For public HTTP tests, only status 200 counts as success. Responses with 401, 403, 429, or any other status count as failures.

## Browser targets

| Metric | Target |
|---|---:|
| Largest Contentful Paint | < 2.5 s |
| Interaction to Next Paint | < 200 ms |
| Cumulative Layout Shift | < 0.1 |

These targets cover the home page, catalogue, and match centre.

## Local WebSocket targets

| Scenario | p99 delivery | Unrecovered gaps |
|---|---:|---:|
| Healthy delivery | < 50 ms | 0 |
| Failover reconnect | < 80 ms | 0 |

These are local lab targets rather than public internet SLOs. Delivery time starts at `commitObservedAt` and ends when the STOMP client receives the event. Slow clients are excluded from the healthy-client p99 and may be disconnected. The latest staged evidence lives in [the live-capacity baseline](../tests/load/baselines/2026-08-22-live-capacity.md).

## Measure a result

1. Warm the three Render Starter services
2. Set `BASE_URL` and run `SCENARIO=smoke ./scripts/k6-load.sh`
3. Run `make jmh` for the forked in-process benchmark
4. Record hardware, regions, dataset, concurrency, warm-up, and sample size
5. Store raw JSON under `.run/performance/`
6. Commit a reviewed summary under `tests/load/baselines/`

Test `/api/v1` separately with `tests/load/public-api-v1.js`. It requires an API key and a warm user service.

Do not combine cold and warm samples, average percentile values from separate workers, or describe in-process latency as public HTTP latency. See [Performance](performance.md) for commands, current results, and known limits.
