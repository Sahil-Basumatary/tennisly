# Replay physics, 25 August 2026

This local JMH run measured generated replay frames inside the process. It kept the full solver-to-frame pipeline separate from assembler-only throughput.

The engine 1.0 SHA-256 values were captured on the unoptimised array-of-structures engine and checked again after allocation cuts, structure-of-arrays path buffers, and parallel point generation. The hashes remained identical. They live in the [engine 1.0 fixture](replay-golden-sha256-v1.txt).

## Run

| Field | Value |
|---|---|
| Time | `2026-08-25T21:42Z` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 and JMH 1.37 |
| Command | `make jmh-replay`, which runs `./scripts/replay-physics-bench.sh` |
| Forks | 1 isolated JVM |
| Heap | `-Xms512m -Xmx512m` |
| Warm-up | 3 iterations of 1 second |
| Measurement | 5 iterations of 1 second in `Mode.Throughput` |
| Profiler | JMH `GCProfiler` |
| Engine | `fps=60`, `step=0.002`, `max_flight=6.0`, `solver_iters=48`, and `tolerance=0.05` |
| Seeds | Point `123456789` and match `0xC0FFEE1234` |
| Golden sizes | 363 point frames and 4,341 match frames |

## Results

| Operation | Throughput | Derived frames/s | alloc/op | GC time (sum) |
|---|---:|---:|---:|---:|
| RK4 step | 6,512,571 ops/s | n/a | 384 B | 32 ms |
| Launch solve | 196.05 ops/s | n/a | 33,403 B | ≈ 0 |
| Assembler-only (one production-shaped point) | 84,751 points/s | **30,764,462 assembler frames/s** | 77,240 B | 90 ms |
| Full solver-to-frame (one point) | **40.208 points/s** | **14,596 full-pipeline frames/s** | 1,045,975 B | ≈ 0 |
| Full solver-to-frame (12-point match) | 3.434 matches/s | 14,905 full-pipeline frames/s | 12,515,704 B | 1 ms |

The full solver-to-frame point pipeline produced **14,596 frames/s**. The assembler-only result interpolates an already-solved path and remains a separate measurement.

The run did not reach the 250k, 500k, or 1M full-pipeline frames/s targets on this laptop. Accuracy was not relaxed.

## Correctness

| Output | SHA-256 |
|---|---|
| Point frames | `85aa9d59c8eb0def096284198c61853c0673af4a6c0d8b4ba927fc5555e32ab5` |
| Point shots | `ce4c9fcfe100215c794ee8b286e084b833dbd8d0a2ba5a3e79bf40ee4b638c75` |
| Match frames | `7597e358ba23f43b629423f48b36c95124f30e9336eabf86402bcd08fc9114ce` |

The `BenchmarkRunner.gateScale` regression floor requires `fullPointPipeline` to remain at or above 10 points/s.

## Limits

This was one JMH fork in throughput mode on one laptop JVM. It did not measure sample-time p99, HTTP replay downloads, stored-artifact serving, or a later engine version.
