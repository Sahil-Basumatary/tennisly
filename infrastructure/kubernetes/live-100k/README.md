# 100,000-client live test harness

These Kubernetes manifests run the staged STOMP capacity test on a temporary cluster. They support kind, k3s, EKS, GKE, and AKS, but they are not a completed 100,000-client result.

The manifests use the `perf` profile, wildcard WebSocket origins, and ephemeral Prometheus storage. They are test infrastructure rather than production configuration.

## Requirements

- A working Kubernetes context with enough allocatable CPU and memory
- An immutable `MATCH_SERVICE_IMAGE` digest that the cluster can pull
- An external Postgres database with at least 160 pooled connections for 8 replicas, plus administration capacity
- Cost review followed by `APPROVE_SCALE_PROVISION=true`
- The checks in the [dated preflight](../../../tests/load/baselines/2026-08-22-live-100k-preflight.md)

## Topology

| Component | Count | Requests per instance | Limits per instance |
|---|---:|---:|---:|
| Match service | 8 | 1 CPU and 2 GiB | 4 CPU and 3 GiB |
| k6 worker | Up to 10 | 2 CPU and 16 GiB | 4 CPU and 24 GiB |
| Redis | 1 | 500m CPU and 512 MiB | 2 CPU and 2 GiB |
| Prometheus | 1 | 500m CPU and 1 GiB | 2 CPU and 2 GiB |

The runner uses 1 k6 worker at 100 clients, 2 at 1,000, and 10 from 10,000 onward. Below 10,000 clients it reduces each k6 worker to a 2 GiB memory request and 4 GiB limit. The cluster jobs use `grafana/k6:0.54.0`.

Eight match-service replicas share Postgres and Redis Pub/Sub. Prometheus receives native k6 histograms and scrapes each service pod. The realistic job spreads clients across 8 match topics, while the hot job uses 1 topic.

Never run the realistic and hot jobs together.

## Prepare the cluster

Create the namespace and database secret before starting the runner.

```bash
kubectl apply -f infrastructure/kubernetes/live-100k/namespace.yaml
kubectl -n tennisly-live create secret generic tennisly-live-db \
  --from-literal=host=HOST \
  --from-literal=port=5432 \
  --from-literal=username=USER \
  --from-literal=password=PASS \
  --from-literal=database=tennisly_matches
export MATCH_SERVICE_IMAGE=registry.example/match-service@sha256:REPLACE
export APPROVE_SCALE_PROVISION=true
PROFILE=realistic make load-live-scale
```

The runner applies Redis, Prometheus, and the rendered match-service deployment. It also creates the `k6-live-scripts` ConfigMap, waits for readiness, and then starts the stages.

## Stages

| Clients | Workers | Ramp | Hold |
|---:|---:|---:|---:|
| 100 | 1 | 5 s | 15 s |
| 1,000 | 2 | 20 s | 15 s |
| 10,000 | 10 | 2 min | 2 min |
| 25,000 | 10 | 2 min | 2 min |
| 50,000 | 10 | 2 min | 2 min |
| 100,000 | 10 | 10 min | 10 min |

The runner stops at the first failed gate. Run the hot profile only after the realistic 100,000-client profile passes.

```bash
PROFILE=hot APPROVE_SCALE_PROVISION=true MATCH_SERVICE_IMAGE=registry.example/match-service@sha256:REPLACE make load-live-scale
```

Local mode follows the same stages but stops above 10,000 clients unless `ALLOW_LARGE_LOCAL_RUN=true`. A local laptop is not suitable evidence for the full test.

## Measurements

Worker 0 creates the benchmark matches. Other workers join through `GET /api/matches/external/{id}` after HTTP 409, and k6 execution segments divide subscriber VUs between workers.

Use Prometheus native histograms for global percentiles. Do not average percentile summaries from individual workers.

```promql
histogram_quantile(0.99, sum by (le) (rate(k6_live_ws_delivery_ms{client="normal"}[10m])))
sum(match_live_session_active)
sum(match_live_subscribe_active)
```

## Publish a result

A publishable 100,000-client baseline must record all of the following.

- Connected clients and successful subscriptions
- Global p50, p95, and p99 delivery latency
- Disconnects, replay gaps, and duplicate applications
- Service CPU, memory, garbage collection, and network throughput
- Load-generator CPU, memory, and saturation
- Immutable image digest and cluster shape
