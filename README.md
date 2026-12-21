# Twiggy commerce and MCP

Twiggy runs a local food-ordering simulation over the India AI Open organizer v1 catalog. One TypeScript service powers the REST API and eight Streamable HTTP tools. Ordering works without model credentials. All purchases and deliveries are simulated.

See [implementation progress and evidence](docs/progress.md), [architecture and Genie handoff](ARCHITECTURE.md), [tool schemas](docs/schema.json) and [SQL migrations](migrations/).

## Start from a fresh checkout

On Linux, use a non-root account with Node 24.18.0, npm 11.16.0, unzip and PostgreSQL 18.6. Put `postgres`, `initdb`, `pg_ctl`, `psql` and `createdb` on PATH. Keep the checkout path short enough for a Unix socket. The app uses a private PostgreSQL cluster in `.local/postgres` with peer authentication and no TCP listener. No existing database or cloud account is needed.

Put the permitted organizer v1 ZIP in `docs/` locally. Keep it out of Git. From the checkout root run

```sh
unzip -n docs/*twiggy_genie_v1.zip -d data
npm ci --ignore-scripts
npm run setup
npm test
npm start
```

Setup starts PostgreSQL, applies checksummed migrations and imports the verified JSON twice into `twiggy` and `twiggy_test`. An unexpected pack checksum or stored catalog difference stops the import without overwriting the existing catalog. Repeating setup preserves users and orders. Stop HTTP with Ctrl+C and then run `npm run db:stop`. For a subsequent session, run `npm run db:start && npm start`.

## Get a test token

With the server running, send the following request from a second Bash terminal. The command captures the token without printing it.

```sh
TOKEN=$(curl -fsS http://127.0.0.1:3100/api/eval/token \
  -H 'Content-Type: application/json' \
  --data '{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru","budget":500}' \
  | node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).token')
```

The response has only `{"token":"…"}`. Repeating the request creates another principal. Configure a Streamable HTTP client with `http://127.0.0.1:3100/mcp` and `Authorization: Bearer <token>` on **every** request. Never put a bearer in a URL, source file, screenshot or chat. The local server accepts same-origin requests and clients that omit Origin. It supports the 2025 initialization handshake and 2026-07-28 discovery. Sessions expire after 24 hours.

The same bearer works on REST. This example sends the header through standard input.

```sh
printf 'Authorization: Bearer %s\n' "$TOKEN" | curl -fsS http://127.0.0.1:3100/api/search_restaurants \
  -H @- -H 'Content-Type: application/json' \
  --data '{"under_inr":300,"max_eta_minutes":30,"min_spice":3}'
unset TOKEN
```

Supported cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Supported diets are `veg`, `jain`, `eggetarian` and `nonveg`. Money at the boundary is INR with up to two decimals. Budget is a hard cap. Labels and opening times follow the [catalog rules](ARCHITECTURE.md#catalog-and-policy).

## Account API

Send JSON. The first three routes are public. All other routes require a bearer.

| Method and path | Request and result |
| --- | --- |
| POST `/api/eval/token` | Exact profile above. Returns a fresh token. |
| POST `/api/auth/signup` | Same profile plus `email`, `password` of 12–256 characters and `address`. Optional `location` is an object with numeric `lat` and `lng`. Returns 201 with a token. |
| POST `/api/auth/login` | Email and password. Returns another token for the account. |
| POST `/api/auth/logout` | Revokes only this session. Returns 204. |
| GET `/api/profile` | Current profile including address, location and revision. |
| PATCH `/api/profile` | Supply one or more profile fields. Changing city clears an omitted address. A city or address change without coordinates uses the city reference point. Re-preview after a change. |

## Commerce API

Every MCP tool also accepts JSON at `POST /api/<tool_name>`. Use IDs from results. The [generated schema](docs/schema.json) defines the full success and input shapes. The tools return the same facts in structured content and in a JSON text block. Business failures carry `isError: true`, a code and a message. The SDK handles invalid protocol requests and schema validation.

| Tool | Example input and effect |
| --- | --- |
| `search_restaurants` | `{"under_inr":300,"max_eta_minutes":30,"min_spice":3}` finds qualifying meals. Optional `quantity` prices that many portions. Follow `next_offset` until null. |
| `get_menu` | `{"restaurant_id":"R001"}` returns all items, including eligibility and issues for one portion. |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` adds one serving if allowed. Use a unique `operation_id` for retryable edits. |
| `view_cart` | `{}` returns stable line IDs, current totals, revision, ETA and issues. |
| `preview_order` | `{}` returns the complete terms, five-minute `confirmation_id` and expiry. Pass any tighter order constraints again here. No purchase. |
| `place_order` | `{"confirmation_id":"<from preview>"}` after explicit approval. Retry the exact placement if its response is lost. |
| `track_order` | `{"order_id":"<from receipt>"}` returns the current simulated status and original terms. |
| `cancel_order` | Same order ID. Allowed through ACCEPTED. Repeated cancellation returns the cancelled order. |

For `add_to_cart`, use `operation: "set"` with `line_id` and `quantity`, `"remove"` with `line_id`, or `"replace"` with `line_id`, `dish_id` and optional quantity. Each line supports 1–99 portions. Include `cart_id` and `expected_revision` to reject stale edits. Switching kitchens clears the old basket only when explicitly authorized with `switch_restaurant: true` and the new basket qualifies.

**Above ₹2,000** the first placement returns `EXTRA_CONFIRMATION_REQUIRED` with `challenge_id`, total and expiry. Ask the user to acknowledge the amount again. Send the same `confirmation_id`, the issued `challenge_id` and the exact numeric `acknowledged_total_inr`. A lower profile budget still applies. Expired or changed terms require a new preview.

## Verify

`npm test` includes strict TypeScript checks, developer tests, an isolated test database and loopback SDK calls with a fixed test clock. It runs at any hour. It does not require an already running HTTP server.

With `npm start` running, use a second terminal for the live-clock checks below. They create fresh local accounts and simulated orders, then cancel the orders. Run them between 10:00 and 23:00 IST while the Bengaluru kitchens are open, allowing time to complete checkout before closing.

```sh
npm run smoke
npm install --prefix .local/inspector --ignore-scripts --no-fund --no-audit @modelcontextprotocol/inspector@2.13.0
node scripts/inspector.ts
```

The optional [Inspector CLI](https://modelcontextprotocol.io/docs/tools/inspector) check uses an isolated install and a private, temporary config. Regenerate tool schemas with `npm run schema`. A developer test checks for drift. No public endpoint, agent, UI or intent evaluation is included in this backend milestone.
