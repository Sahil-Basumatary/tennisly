# Forked JMH, 22 August 2026

This run measured selected Java hot paths inside the process. It did not measure public HTTP latency.

## Run

| Field | Value |
|---|---|
| Time | `2026-08-22T10:24Z` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 and JMH 1.37 |
| Command | `./scripts/jmh-run.sh`, which runs `java -jar services/performance-benchmarks/target/benchmarks.jar` |
| Forks | 2 isolated JVMs with `ForkedMain` on the shaded classpath |
| Heap | `-Xms256m -Xmx256m` |
| Warm-up | 3 iterations of 1 second |
| Measurement | 5 iterations of 1 second in `Mode.SampleTime` |
| Samples | 230,000 to 298,000 operations per benchmark |
| Profiler | JMH `GCProfiler` for allocation per operation |
| Gate | p99 below 1 ms through `BenchmarkRunner` |

## Results

| Benchmark | p50 | p95 | p99 | alloc/op | 1 ms p99 |
|---|---:|---:|---:|---:|---|
| `apiKeyHash` | 7.74 µs | 11.5 µs | **61.3 µs** | 17,404 B | **hit** |
| `matchStateValidation` | 41 ns | 42 ns | **208 ns** | ~0 B | **hit** |
| `rateLimitDecision` | 41 ns | 42 ns | **167 ns** | 40 B | **hit** |
| `tapeAggregator` | 83 ns | 125 ns | **333 ns** | 504 B | **hit** |

`apiKeyHash` measured 512 µs at p99.9 and 3.5 ms at p99.99. Those tails came from garbage collection rather than SHA-256. This left about 16x headroom at p99.

## Scope

This result shows that the selected hot paths stayed below 1 ms p99 in forked JVMs on this hardware. The CI gate also rejects an empty benchmark result.

It does not cover browser, Vercel, Render, Redis, Neon, or k6 public-gateway latency. The [public smoke baseline](2026-08-22-smoke-live.md) recorded a 1.84 s p95.

Earlier `forks=0` and `exec:java` numbers were debug only and are not part of this baseline.
