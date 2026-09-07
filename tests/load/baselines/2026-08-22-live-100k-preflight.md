# Cluster preflight, 22 August 2026

This was a read-only check before any 100,000-client workload. It did not create cluster objects or run a load test.

## Result

No Kubernetes API was reachable from this laptop. The previously selected existing cluster could not be inspected, sized, or billed without a kubeconfig.

| Check | Observation |
|---|---|
| kubectl | Version 1.36.4 installed through Homebrew as `kubernetes-cli` |
| Configuration | `~/.kube` absent, `KUBECONFIG` unset, and no current context |
| Local and cloud tools | docker, kind, minikube, colima, podman, gcloud, aws, and az absent |
| Desktop runtime | No Docker-compatible GUI under `/Applications` |

## Laptop

| Field | Value |
|---|---|
| Hardware | Apple M1 Pro, 10 cores, 16 GiB RAM, `hw.memsize=17179869184` |
| Local services | Postgres 16 and Redis 7 used for the 20 to 40 and 100-client evidence |
| Load tool | k6 v2.1.0 |
| Ceiling | Cannot host 100,000 VUs and 8 service replicas without swapping |

## Provisional cluster estimate

The following was the rough planning estimate recorded during this preflight. It was never provisioned and does not match the smaller resource requests in the current manifests. Use the [current harness guide](../../../infrastructure/kubernetes/live-100k/README.md) before provisioning.

| Workload | Intent | Requested resources |
|---|---|---|
| match-service × 8 | ~12.5k sockets/pod | 8 CPU / 16 Gi request; 32 CPU / 24 Gi limit |
| k6 workers × 10 | 10k VUs/worker at 100k | 40 CPU / 160 Gi request (16 Gi/worker) |
| Redis × 1 | Pub/Sub bus | 0.5–2 CPU / 0.5–2 Gi |
| Prometheus × 1 | global k6 histograms + JVM scrape | 1 CPU / 2 Gi |
| Postgres | outside the bundle | pool 20 per replica, giving 160 connections plus administration |

The unverified incremental estimate was **£4 to £8 per hour** for about 6 to 8 memory-heavy public-cloud nodes, plus the existing Postgres bill. The cloud invoice still needed review before setting `APPROVE_SCALE_PROVISION=true`.

## Blockers

Provisioning remained blocked until all four conditions were met.

1. A kubeconfig context works through `kubectl cluster-info`
2. `MATCH_SERVICE_IMAGE` contains an immutable digest that the cluster can pull
3. The `tennisly-live/tennisly-live-db` secret exists
4. `APPROVE_SCALE_PROVISION=true` is set after cost review
