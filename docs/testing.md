# Testing

Tennisly tests behaviour at the unit, integration, browser, contract, security, and performance layers. CI runs the checks affected by each change and keeps optional tests behind explicit configuration.

## Test layers

| Layer | Tools | Main command |
|---|---|---|
| Backend unit | JUnit 5 and Mockito | `make test` |
| Backend integration | Testcontainers, Postgres 16, Flyway, and MockMvc | `make test-it` |
| Frontend | ESLint, TypeScript, Vitest, and Next.js | `pnpm lint`, type-check, test, and build |
| Browser | Playwright and Chromium | `make e2e` |
| Contracts | Pact JVM | `make test-pact` |
| Coverage | JaCoCo | `make test-coverage` |
| Security | Gitleaks and OWASP ZAP | CI and `make zap-api` |
| Performance | JMH and k6 | See [Performance](performance.md) |

## Run locally

```bash
make test
make test-it
make test-pact
make e2e
make test-coverage
```

Run the frontend checks from the repository root.

```bash
pnpm lint
pnpm turbo run type-check --filter='./apps/*' --filter='./packages/*'
pnpm test
pnpm build
```

Security test setup lives in [Security](security.md). Performance and load commands live in [Performance](performance.md).

## Integration tests

| Test | Coverage |
|---|---|
| `PublicWebhookApiIT` | Webhook create and list, loopback rejection, and tenant headers |
| `WebhookDeliveryWorkerIT` | Outbox enqueue, HMAC delivery, success state, and failed retry scheduling |

Both suites use the `it` profile, with Kafka listeners disabled for the notification test. `@Testcontainers(disabledWithoutDocker = true)` skips them when Docker is unavailable. Docker Engine 29 or later may need `docker-java.properties` with `api.version=1.44`.

## Browser tests

Playwright runs against a production build through `next start`. It does not support `next dev`. The managed server uses port `3110` unless `PLAYWRIGHT_BASE_URL` or `PLAYWRIGHT_PORT` overrides it.

The public suite checks health and security headers, public pages, authentication redirects, ranking URLs, and the homepage court replay. It also checks the replay without WebGL and with reduced motion.

Clerk test keys come from `apps/web/.env.local`. Setting `E2E_CLERK_USER_EMAIL` adds authenticated dashboard and notification-setting tests. The setup project signs in through `@clerk/testing` and writes the gitignored state file at `playwright/.clerk/user.json`. Use a `+clerk_test` user to suppress Clerk email delivery.

Install Chromium once with `pnpm --filter @tennisly/web exec playwright install chromium`. `make e2e` builds before testing. Use `test:e2e:only` only when `.next` already contains a production build.

## Pact contracts

| Consumer contract | Provider verification | Pact file |
|---|---|---|
| Gateway player requests | Tennis-data service | `api-gateway-tennis-data-service.json` |
| Gateway match list and detail requests | Match service | `api-gateway-match-service.json` |
| Gateway webhook list requests | User service | `api-gateway-user-service.json` |

The provider tests use standalone MockMvc without a database. Contract paths represent service paths after the gateway rewrite. Run `make test-pact` and commit the changed JSON under `tests/pacts/` after editing a consumer contract.

## Coverage

| Scope | Required line coverage |
|---|---:|
| Common webhook and notification packages | **80%** |
| Gateway filter and rate-limit packages | **70%** |
| User-service security package | **70%** |
| Notification worker, enqueue, backoff, and security code | **70%** |

JaCoCo reports are generated for every module, but only the scopes above currently fail CI. The parent property defaults `jacoco.skip.check` to `true`, and CI enables the selected floors with `-Djacoco.skip.check=false`. Do not claim 80% repository-wide coverage.

## CI

| Job | Checks |
|---|---|
| Frontend | Lint, type-check, Vitest, and production build |
| Backend | Checkstyle, tests, JaCoCo reports, coverage floors, and package build |
| Performance | Quick JMH hot-path budget |
| Gitleaks | Secret scanning on every run |
| Dependency review | High-severity dependency changes on pull requests |
| Playwright | Optional when `RUN_PLAYWRIGHT=true` and Clerk secrets are present |
| OWASP ZAP | Optional when `RUN_ZAP=true` and staging secrets are present |

## Known gaps

- Mutation testing has not been added
- The real staging ZAP scan still needs a configured target and disposable API key
- Authenticated Playwright in CI requires the `E2E_CLERK_USER_EMAIL` secret