# Working on Twiggy

This was the README until 26 December 2026. The [new one](../README.md) is a short introduction. This page has everything else that a developer needs.

Twiggy runs a local food-ordering simulation over the India AI Open organizer v1 catalog. One TypeScript service powers the web interface, the REST API and eight Streamable HTTP tools. The external MCP client and the offline Genie demo work without model credentials. All purchases and deliveries are simulated.

See the [architecture](../ARCHITECTURE.md), its [details](architecture-details.md), the [audit of every answer](AUDIT.md), [tool schemas](schema.json), [SQL migrations](../migrations/), [implementation progress and evidence](progress.md) and the older [local engineering report](local-engineering.md).

## Start from a fresh checkout

On Linux, use a non-root account with Node 24.18.0, npm 11.16.0, unzip and PostgreSQL 18.6. Put `postgres`, `initdb`, `pg_ctl`, `psql` and `createdb` on PATH. Keep the checkout path short enough for a Unix socket. With no `DATABASE_URL`, the app uses a private PostgreSQL cluster in `.local/postgres` with peer authentication and no TCP listener. No existing database or cloud account is needed.

Put the permitted organizer v1 ZIP in `docs/` locally. Keep it out of Git. From the checkout root run

```sh
unzip -n docs/*twiggy_genie_v1.zip -d data
npm ci --ignore-scripts
npm run setup
npm run build
npm test
npm start
```

The build comes before the tests, because one of them looks at the finished page.

Local setup ignores `DATABASE_URL`, starts PostgreSQL, applies checksummed migrations and imports the verified JSON twice into `twiggy` and `twiggy_test`. An unexpected pack checksum or stored catalog difference stops the import without overwriting the existing catalog. Repeating setup preserves users and orders. Stop HTTP with Ctrl+C and then run `npm run db:stop`. For a subsequent session, run `npm run db:start && npm start`.

## Render

Build with `npm ci --include=dev && npm run build`. Start with `npm start`. Supply `DATABASE_URL` as a server secret. The server validates the PostgreSQL TLS certificate and hostname and allows 10 seconds to connect. Load the database from a local checkout with the verified organizer data before starting the service. The server needs neither the data directory nor a dotenv file at runtime.

From the repository root in Bash, use the following commands. The prompt hides the connection string. The subshell discards it on exit. Both commands print the database host and can be rerun.

```bash
(
  set -e
  read -rsp 'Database URL ' DATABASE_URL
  printf '\n'
  export DATABASE_URL
  npm run migrate
  npm run seed
)
```

When `PORT` is set, Express binds to `0.0.0.0` on that port. `RENDER_EXTERNAL_URL` adds the public HTTPS origin to the allowed loopback addresses and enables Secure session cookies. Set the health check path to `/healthz`. This endpoint accepts any Host and returns the commit from `RENDER_GIT_COMMIT` without making a database query. Use the public origin followed by `/mcp` for external clients. Genie still calls MCP through loopback.

## Order with Genie

The main service at [127.0.0.1:3100](http://127.0.0.1:3100) serves the production build and uses the real clock. Looking around, kitchen menus, the bill, ordering and tracking are buttons, and a button never calls a model. Without a model Genie still answers exact commands, dish names and every question about a label. For anything else it says that it can't chat right now, and guesses nothing. Direct MCP and REST remain available.

For an offline walkthrough, open a second terminal and run `npm run demo`. Open [127.0.0.1:3101](http://127.0.0.1:3101) and create an account using made-up details. This process uses a clearly labeled **test provider**, with the [offline planner](../scripts/offline-planner.ts) in the model's place, the official catalog in `twiggy_test`, real time and the same controller and HTTP MCP transport. Use separate browser profiles for the two ports because loopback cookies share a host. `GENIE_MODE=rules npm run demo` shows Genie without a model, as when its requests for the day are used up.

1. During opening hours, ask for “something spicy under 300 in 30 minutes”. The page asks you to sign in and goes on by itself afterwards. Every limit in the sentence at the top can be changed by pressing it.
2. Under My limits, set a budget, a diet and what you avoid. A dish that breaks a limit keeps its lid on, with the reason painted on it. One with an allergen you avoid can't be added from any screen. If it is on the bill already, the bill offers “Take it off” instead of “Place order”.
3. Open a dish, add it and check the bill. Nothing is bought until you press Place order. Above ₹2,000 a second yes is needed, and a price check runs out after five minutes.
4. Follow the order. It moves by itself and is still there after a reload. It can be cancelled until the kitchen starts cooking.

Run the chat driver against the demo while kitchens are open. It creates a fresh synthetic account per invocation.

```sh
npm run chat
node scripts/chat.ts "Find a spicy veg meal under ₹300, without peanuts, within 30 minutes" "The second one" "Yes, but make it two"
```

Two more checks look at the production build in an installed Google Chrome. Each starts its own local server with an offline provider and a clock that is always in the evening, so they run at any hour. `npm run browser` takes a laptop and a phone through whole orders, with a stand-in for Genie's model and without any model, and leaves pictures in `.local/browser`. `GENIE_MODE=model` or `GENIE_MODE=rules` runs only that one. `npm run speed` measures the page on a slow phone and fails when a number is over its limit.

```sh
npm run build
npm run browser
npm run speed
```

For reproducible offline checks at any hour, use `node --test test/acceptance.test.ts`. It reports HTTP timings, tool counts and test-provider proposals. It injects a clock in an isolated server. The app exposes no test controls.

### Optional provider pilot

No environment variables are needed for offline commands. Read the [Run 1 report](run1-report.md) and [frozen measurements](run1-baseline.md). Use `bash scripts/run1-frozen.sh offline` to reproduce the measured baseline. Run `node scripts/qualify.ts offline` for the current implementation. Each uses disposable database schemas and the same injected clock and cases.

The [server loader](../src/genie/config.ts) reads `LLM_PROVIDER`, `GROQ_MODEL` or `GEMINI_MODEL`, and the matching key from the environment first, then the ignored root `.env` for missing settings. Use `LLM_PROVIDER=groq npm start` for openai/gpt-oss-120b or `LLM_PROVIDER=gemini npm start` for gemini-3.8-flash. Credentials are `GROQ_API_KEY` and `GEMINI_API_KEY`. The selection and matching key are sufficient. Never put credentials in browser variables. Plain `npm start` with no selected provider keeps inference off.

The [live qualification report](live-qualification.md) records usage and limitations. The model reads every message that the code can't read for certain by itself. `GENIE_MODE=rules` switches it off without taking the key away. The [defaults](../src/genie/settings.json) are 20 attempts a day for Gemini and 100 for Groq, which also has limits per minute and for tokens. `GROQ_RPD`, `GROQ_RPM`, `GROQ_TPM` and `GROQ_TPD` change those. Set `GENIE_DAILY_LIMIT` to a nonnegative integer for the daily attempt cap per model. For Groq it can only lower the cap. Failures and retries count. The count resets at midnight UTC and provider cooldowns still apply. The private ledger survives restarts on the same filesystem. Replacing an ephemeral filesystem resets its counts, and separate instances do not share a ledger. No automatic provider switching. `bash scripts/run1-frozen.sh` defaults to the offline adapter. Explicit live routes run only outstanding cases. A single named follow-up on an incomplete case is supported.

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

Supported cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. Supported diets are `veg`, `jain`, `eggetarian` and `nonveg`. Money at the boundary is INR with up to two decimals. An explicit budget is a hard cap, including zero. Only evaluator token creation accepts an omitted budget. Omission leaves the profile uncapped and preserves all per-order constraints. Null is invalid. Labels and opening times follow the [catalog rules](architecture-details.md#catalog-and-policy).

## Account API

Direct API clients send JSON and a bearer after signup, login or token creation. The same-origin browser instead requests an HttpOnly cookie on signup or login and receives only a sign-in acknowledgement. See [Genie sessions](architecture-details.md#genie-sessions-and-authority).

| Method and path | Request and result |
| --- | --- |
| POST `/api/eval/token` | Exact profile above. Returns a fresh token. |
| POST `/api/auth/signup` | Same profile plus `email`, `password` of 12–256 characters and `address`. Optional `location` is an object with numeric `lat` and `lng`. Returns 201 with a token. |
| POST `/api/auth/login` | Email and password. Returns another token for the account. |
| POST `/api/auth/logout` | Revokes only this session. Returns 204. |
| GET `/api/profile` | Current profile including address, location and revision. |
| PATCH `/api/profile` | Supply one or more profile fields. Changing city clears an omitted address. A city or address change without coordinates uses the city reference point. Re-preview after a change. |

## Commerce API

Every MCP tool also accepts JSON at `POST /api/<tool_name>`. Use IDs from results. The [generated schema](schema.json) defines the full success and input shapes. The tools return the same facts in structured content and in a JSON text block. Business failures carry `isError: true`, a code and a message. The SDK handles invalid protocol requests and schema validation.

| Tool | Example input and effect |
| --- | --- |
| `search_restaurants` | `{"under_inr":300,"max_eta_minutes":30,"min_spice":3}` finds qualifying meals. The inputs [below](#search-in-plain-words) take plain words, bounds and an order. Optional `quantity` prices that many portions. Follow `next_offset` until null. When nothing qualifies, `nothing_fits` says why: a sentence for the customer, the inputs in the way, the nearest dishes and the smallest price or time that would be enough. |
| `get_menu` | `{"restaurant_id":"R001"}` returns all items, including eligibility and issues for one portion. |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` adds one serving if allowed. Use a unique `operation_id` for retryable edits. |
| `view_cart` | `{}` returns stable line IDs, current totals, revision, ETA and issues. |
| `preview_order` | `{}` returns the complete terms, five-minute `confirmation_id` and expiry. Pass any tighter order constraints again here. No purchase. |
| `place_order` | `{"confirmation_id":"<from preview>"}` after explicit approval. Retry the exact placement if its response is lost. |
| `track_order` | `{"order_id":"<from receipt>"}` returns the current simulated status and original terms. |
| `cancel_order` | Same order ID. Allowed through ACCEPTED. Repeated cancellation returns the cancelled order. |

For `add_to_cart`, use `operation: "set"` with `line_id` and `quantity`, `"remove"` with `line_id`, or `"replace"` with `line_id`, `dish_id` and optional quantity. Each line supports 1–99 portions. For a single atomic add or replacement, optional `additional_items` accepts up to two more pairs of `dish_id` and `quantity` from that kitchen. All selected lines pass the same policy and share a single edit receipt. Include `cart_id` and `expected_revision` to reject stale edits. Switching kitchens clears the old basket only when explicitly authorized with `switch_restaurant: true` and the new basket qualifies.

### Search in plain words

All of these inputs are optional and can be combined with the others. Everything in them has to hold for one and the same dish, on top of the profile.

| Input | Meaning |
| --- | --- |
| `with`, `with_any`, `without` | Lists of plain words: all of them, at least one, or none. A word can be an allergen, a cuisine, a category such as “spicy”, “mild”, “sweet”, “meat”, “egg” or “large”, a kitchen, or part of a dish name. The server works out which it is. |
| `ranges` | Bounds for any number in a result, with `at_least`, `at_most`, `over` and `under`. |
| `sort_by`, `sort_order` | Order by any of those numbers. Without `sort_order` the better end comes first. |
| `open_at` | Only kitchens that are also open at this time in India. |

```json
{"with":["dairy","vegetarian"],"without":["rice"],"ranges":{"total_inr":{"over":200,"at_most":500}},"sort_by":"eta_minutes"}
```

Nothing is dropped silently. When the menu has no word for a wish, such as protein, nothing matches, and `nothing_fits` says that the menu doesn't tell.

**Above ₹2,000** the first placement returns `EXTRA_CONFIRMATION_REQUIRED` with `challenge_id`, total and expiry. Ask the user to acknowledge the amount again. Send the same `confirmation_id`, the issued `challenge_id` and the exact numeric `acknowledged_total_inr`. A lower profile budget still applies. Expired or changed terms require a new preview.

## Verify

`npm test` includes strict TypeScript checks, developer tests, an isolated test database and loopback SDK calls with a fixed test clock. It runs at any hour. It does not require an already running HTTP server.

The [audit](AUDIT.md) checks what an answer says, and not only that it arrives. Its [right answers](../scripts/audit-answers.ts) are worked out from the database with code of their own. A small part of it runs with the normal tests. These run the rest. The ones with `groq` use the real model and spend its daily requests. `live-requests.ts` goes on from where it stopped.

```sh
node scripts/audit-answers.ts        # about 34,000 answers in two to three minutes
node scripts/labels.ts               # dishes whose label doesn't match their name
node scripts/live-requests.ts        # the 339 requests of the audit with the stand-in for the model
node scripts/live-requests.ts groq   # the same with the real model, until the day's limit
node scripts/live-requests.ts groq fresh   # 327 more, worded in three other ways
node scripts/model-eval.ts --groq    # 64 older messages, and 16 more with --fresh
node scripts/boxes.ts                # each box on the Ask Genie slip, on 20 dishes, against the database
node scripts/slip.ts                 # the slip in Chrome, on a laptop and a phone. Run `npm run build` first
```

With `npm start` running, use a second terminal for the live-clock checks below. They create fresh local accounts and simulated orders, then cancel the orders. Run them between 10:00 and 23:00 IST while the Bengaluru kitchens are open, allowing time to complete checkout before closing.

```sh
npm run smoke
npm install --prefix .local/inspector --ignore-scripts --no-fund --no-audit @modelcontextprotocol/inspector@2.13.0
node scripts/inspector.ts
```

The optional [Inspector CLI](https://modelcontextprotocol.io/docs/tools/inspector) check uses an isolated install and a private, temporary config. Regenerate tool schemas with `npm run schema`. A developer test checks for drift. Independent QA and the official intent evaluation are separate from these developer checks.
