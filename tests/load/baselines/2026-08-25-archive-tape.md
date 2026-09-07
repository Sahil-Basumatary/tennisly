# In-memory archive processing, 25 August 2026

This local JMH run processed a deterministic tape of generated events in memory. It did not include HTTP, Postgres commits, or Elasticsearch indexing.

## Run

| Field | Value |
|---|---|
| Time | `2026-08-25T21:43Z` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 and JMH 1.37 |
| Command | `JMH_HEAP=1024m make jmh-archive`, which runs `./scripts/archive-tape-bench.sh` |
| Forks | 1 isolated JVM |
| Heap | `-Xms1024m -Xmx1024m` |
| Warm-up | 3 iterations of 1 second |
| Measurement | 5 iterations of 1 second in `Mode.Throughput` |
| Profiler | JMH `GCProfiler` |
| Dataset | `ArchiveEventGenerator.Spec.million()` with 1,000 matches, 1,000,000 unique events, 2,000 duplicates, 1,000 gaps, and seed `0xA11CE5EED` |

## Results

| Workers | Million-event tapes/s | Unique events/s | alloc/op | GC time (sum) |
|---|---:|---:|---:|---:|
| 1 | 13.086 | 13,086,000 | 53.4 MB | 25 ms |
| 8 | **36.176** | **36,176,000** | 77.1 MB | 50 ms |

The unit tests preserved `accepted + duplicates == sourceRows`. SHA-256 fingerprints matched with 1 and 10 workers. Gaps were recorded without inventing missing events.

The `processMillionEvents` regression floor is 0.1 tapes/s, or 100k events/s. Both worker counts remained above 1M events/s.

## Limits

This was one JMH fork over a generated tape rather than a committed 150 to 250 MB fixture. It did not measure durable ingest, SQL, or Elasticsearch.
