# Tennisly

[tennisly.tv](https://tennisly.tv) is a live tennis visualisation platform for scores, rankings, match replays, and point-level analytics.

## What it includes

- Live, upcoming, and completed matches with major tournaments shown first
- ATP and WTA rankings, player profiles, schedules, and results
- Interactive 2D court replays with an optional 3D view
- Match and player analytics built from point history
- Saved analytics views, account settings, API keys, and webhooks

## How it works

The web app uses Next.js 16, React 19, TypeScript, Zustand, and Babylon.js. Requests pass through an API gateway to Java 21 and Spring Boot services for tennis data, matches, replays, analytics, users, and notifications.

PostgreSQL stores match, account, and delivery state. Redis holds live snapshots and recovery data, while Kafka carries events between services. Elasticsearch supports analytics, MinIO or S3-compatible storage holds replay files, and Clerk handles authentication.

```text
Next.js web app
  -> API gateway
     -> tennis-data service
     -> match service
     -> replay service
     -> analytics service
     -> user and notification services

BallDontLie + Live Tennis API -> tennis data -> matches
matches -> Kafka -> replays, analytics, and notifications
public live scores -> Vercel CDN HTTP (sequence ETag) -> browsers
optional WebSocket wake-up -> Redis pub/sub -> capped cohort
```

Live scores use short-lived, edge-cached HTTP by default. An optional WebSocket connection wakes a capped group of clients when new data is ready.

## local setup

### Requirements

- Java 21
- Node.js 22
- pnpm 9
- Docker
- GNU Make

```bash
git clone https://github.com/Sahil-Basumatary/tennisly.git
cd tennisly

corepack enable
pnpm install

cp infrastructure/docker/.env.example infrastructure/docker/.env
cp apps/web/.env.local.example apps/web/.env.local
```

Set `TENNIS_BALLDONTLIE_API_KEY` and `TENNIS_LIVETENNIS_API_KEY` in `infrastructure/docker/.env`. Set the Clerk keys in `apps/web/.env.local` for signed-in features.

Start the platform with

```bash
make up
make ports-print
```

Stop everything with

```bash
make down
```

## Checks

```bash
make test
pnpm lint
pnpm --filter @tennisly/web type-check
pnpm --filter @tennisly/web test
make e2e
```

## Contact

- [Email](mailto:sahil@sahilbasumatary.dev)
- [Website](https://sahilbzy.com)
- [GitHub](https://github.com/Sahil-Basumatary)
- [LinkedIn](https://www.linkedin.com/in/sahil-basumatary/)

## License

Tennisly is open source under the [MIT License](LICENSE).
