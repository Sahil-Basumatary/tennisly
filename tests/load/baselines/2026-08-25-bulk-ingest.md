# Bulk historical ingest, 25 August 2026

This run measured transactional batches and PostgreSQL COPY separately. Neither result is atomic four-row HTTP point throughput.

## Run

| Field | Value |
|---|---|
| Time | `2026-08-25T21:45Z` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Runtime | Temurin 21.0.10 |
| Topology | Match service on the host, with Postgres 16.11 Alpine and Redis 7 in local Docker |
| Ports | Postgres 15432, Redis 16379, match service 18094 |
| Durability | `synchronous_commit=on`, with `fsync` not disabled |
| Postgres | `wal_compression=off` and `shared_buffers=128MB` |
| Command | `BATCH_POINTS=2000 BATCH_SIZE=200 COPY_ROWS=1000000 make load-bulk` |
| Synthetic COPY | Requires `ARCHIVE_SYNTHETIC_INGEST=true`, which defaults to false |

## Transactional batch

The internal `POST /internal/matches/{id}/points/batch` endpoint accepts ordered multi-point inserts with a maximum of 1,000 points per request, an idempotency key, and all-or-nothing validation.

| Metric | Result |
|---|---:|
| Accepted points | 2,000 |
| Time | 0.366 s |
| Throughput | **5,457.90 points/s** |

## COPY and staging

The internal synthetic ingest uses PostgreSQL `COPY` into `match_archive_staging`, followed by `INSERT ... ON CONFLICT (match_id, sequence_number) DO NOTHING`.

| Metric | Result |
|---|---:|
| Source rows | 1,000,000 |
| Accepted rows | 1,000,000 |
| Duplicate rows | 0 |
| Time | 47.641 s |
| Throughput | **20,990.53 rows/s** |
| Distinct `(match_id, sequence_number)` pairs | 1,000,000 |
| `matches.point_count` | 1,000,000 |

Restarting promotion for a completed job in integration tests accepted 0 additional rows and counted the previous rows as duplicates.

## Limits

This is an internal archive API rather than the public single-point endpoint. Synthetic COPY stays disabled unless `ARCHIVE_SYNTHETIC_INGEST` is set. The 20,990 COPY rows/s result is not comparable to 638.67 atomic commits/s.
