# Monthly ledger

React and TypeScript client, Express API, MongoDB storage and optional Redis report caching. The old public HTML is historical and excluded from the build. This version uses new account, ledger and budget collections. Legacy transactions have no verified owner and are never automatically assigned.

## Local demo

Generate a new local secret, then start the three services on a trusted machine.

```sh
export JWT_SECRET=$(openssl rand -hex 32)
docker compose up --build
```

Open http://localhost:3000 and register with a password of at least 10 characters. Access tokens expire after one hour and live in memory, so refresh requires signing in. For native Node 22.12+ set JWT_SECRET and MONGODB_URI, optionally REDIS_URL, then run npm ci, npm run build and npm start. Never commit environment files. Rotate previously exposed credentials before connecting a database.

## Behaviour and limits

- Integer paise (API field cents), monthly categories, budget warnings and CSV downloads capped at 10,000 rows. Expenses only.
- Mark an expense monthly and explicitly copy recurring items into the following month. A unique source index prevents repeated imports. Removing a copied expense stops the chain unless copied again.
- Each query scopes by token owner and month. Reports use a MongoDB aggregation. Redis snapshots expire in 60 seconds and writes change the cache version. Cache outages can leave stale data up to that TTL.
- Local demo only. Use authenticated databases, HTTPS, secret management and shared rate limiting before hosting publicly.

## Checks

npm test runs Supertest with a test store. TEST_MONGO=1 npm test also starts an isolated temporary MongoDB via mongodb-memory-server-core and may download a binary. Import openapi.json in an OpenAPI viewer for request examples.
