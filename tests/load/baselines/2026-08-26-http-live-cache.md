# HTTP cache stampede, 26 August 2026

This historical run exposed a recovery stampede. The mock origin advanced `liveSequence` every **2 seconds**, and viewers requested recovery whenever `sequence > cursor + 1`, including their first join after the sequence moved. At 1,000 VUs, uncached `/events` calls accounted for 3,568 of 3,582 origin fetches.

The current behaviour uses a 20-second mock cadence and skips recovery on joins and one-step advances. Its results are in the [corrected recovery baseline](2026-08-26-http-live-recovery.md).

This measured CDN viewer request rate against origin request rate. It did not test WebSocket capacity, Vercel, or 100,000 concurrent viewers.

## Run

| Field | Value |
|---|---|
| Date | `2026-08-26` |
| Origin | Local Python origin and in-process edge cache from `scripts/live-http-edge.py` |
| Hardware | Apple M1 Pro, 10 cores, 16 GB, darwin arm64 |
| Command | `make load-http-live` with `HTTP_LIVE_CLIENTS=100`, then `1000` |
| k6 | Ramping VUs, cursor polling about every 3 seconds with jitter, and ticker polling every third cursor request |
| Historical timing | 2-second point cadence and 12-second hold |
| Limits | Python GIL stand-in rather than Vercel CDN. `/events` remained uncached, and Vercel quotas were not used |

## Results

Viewers poll `GET /api/matches/{id}/cursor` with `If-None-Match`. When `liveSequence` jumps more than one, they recover through `GET /events?afterSequence=`, which must not be CDN-cached. The ticker is a second shared document.

| Stage | Viewer reqs | Cacheable hit rate | Score/ticker origin misses | Uncached event fetches | Origin total | Unrecovered gaps | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|
| 100 VUs, 3s ramp + 12s hold | 1,137 | 98.47% (775 / 787) | 12 | 350 | 362 | 0 | 0 |
| 1,000 VUs, 5s ramp + 12s hold | 11,487 | 99.82% (7,905 / 7,919) | 14 | 3,568 | 3,582 | 0 | 0 |

| Stage | Score-document collapse |
|---|---:|
| 100 viewers | 787 / 12 = **65.6×** |
| 1,000 viewers | 7,919 / 14 = **565×** |

These ratios cover the cacheable ticker and cursor documents rather than recovery requests. They do not represent a 100,000-viewer run.

## Local latency

| Stage | p50 | p95 | p99 | max | notes |
|---|---:|---:|---:|---:|---|
| 100 VUs (`k6-live-http-100-20260826T002350Z`) | 0.68 ms | 14.8 ms | not in that export; **max 47.3 ms** | 47.3 ms | first passing run |
| 100 VUs p99 export (`...T002555Z`) | 1.14 ms | 486 ms | 744 ms | 1.00 s | later pass; Python tail, recorded |
| 1,000 VUs (`k6-live-http-1000-20260826T002614Z`) | 0.85 ms | 74.5 ms | 293 ms | 574 ms | p99 is the GIL stand-in, not Vercel |

The stale-while-revalidate age on cache hits measured 1 to 2 seconds at p95, matching `s-maxage=2`.

At 1,000 VUs over about 20 seconds, the clients received **1.59 MB** across 11,487 requests. That is about 139 bytes per request, including 304 responses and recovery pages.

## Correctness

- Unrecovered sequence gaps were **0** at 100 and 1,000 VUs
- HTTP errors were **0** in the published rows. An earlier 100-VU pass without listen-backlog coalescing had 14 dial timeouts, which led to origin-fetch coalescing at the edge
- Duplicate applications were counted, and none blocked the run

## Limits

- `ALLOW_VERCEL_LIVE_HTTP=1` was not set, so this did not test tennisly.tv or Vercel
- The local harness refuses more than 2,000 VUs
- The Python mock with coalesced GETs did not measure Render under production TLS
- Court replay uses a separate cache policy and was outside this test

## Vercel budget context

The included limits at the time were 100 GB of Fast Data Transfer, 10 GB of Fast Origin Transfer, 1M function invocations, and 4 CPU-hours. Reaching them would pause the project.

Without a CDN, 100,000 browsers polling an approximately 200-byte cursor every 3 seconds would create about 33k origin requests/s and hundreds of GB per day. A 500× score-document collapse and 304 responses reduce origin traffic to about one revalidation per document per `s-maxage`, plus uncached recovery. Sending court tapes to all 100,000 viewers would still exceed the bandwidth, so court replay remains optional.

The measured ceiling was **1,000 local HTTP viewers**, with 0 errors, 0 unrecovered gaps, and 565× score-document collapse. The 100,000-viewer design was not tested.
