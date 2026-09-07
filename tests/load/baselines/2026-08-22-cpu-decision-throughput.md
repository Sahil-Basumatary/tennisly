# CPU decision throughput, 22 August 2026

This run measured one in-process decision pipeline. It did not include HTTP or durable database writes.

## Measured operation

One `pointDecisionPipeline` operation performs four steps.

1. Validate that an in-progress match can record a point
2. Validate the transition to completed
3. Calculate an in-memory rate-limit decision
4. Aggregate eight point summaries into match-side metrics

The operation does not open a socket, authenticate a user, commit to Postgres, publish to Kafka, or execute the outbox.

## Run

| Field | Value |
|---|---|
| Date | `2026-08-22` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 and JMH 1.37 |
| Threads | 1 benchmark thread |
| Forks | 3 isolated JVMs |
| Warm-up | 5 iterations of 1 second per fork |
| Measurement | 10 iterations of 1 second per fork |
| Heap | 256 MiB fixed |
| Profiler | JMH GC profiler |

## Change

The aggregator used streams, two mutable buckets and temporary side lookup objects.

The revised aggregator resolves sides in one pass, counts with local primitives, and allocates only the returned metric records.

## Results

| Metric | Before | After | Observed change |
|---|---:|---:|---:|
| Mean throughput with 99.9% CI | 9.47M operations/s ± 1.63M | 12.40M operations/s ± 3.03M | 30.9% higher |
| Allocation | 544 B/operation | 112 B/operation | 79.4% lower |
| GC collections across 30 measurement iterations | 975 | 263 | 73.0% fewer |
| GC time | 845 ms | 260 ms | 69.2% lower |

The throughput confidence intervals overlap because this laptop was not CPU-isolated. Allocation per operation is stable to within 0.001 B and is the strongest regression metric. Do not present 30.9% as a laboratory-grade causal estimate.

## Regression gate

The normal two-fork `make jmh` run measured 9.25M operations/s after the change and passed all three checks.

- Point-decision floor of 1M operations/s
- Selected hot-path p99 below 1 ms
- Non-empty result enforcement

Raw JMH JSON remains under the gitignored `.run/performance/` directory.
