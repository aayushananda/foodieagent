# Architecture in detail

For developers. The short version is [ARCHITECTURE.md](../ARCHITECTURE.md).

## Request path

Express defaults to `127.0.0.1:3100`. With `PORT` it listens on all IPv4 interfaces. The configured Render HTTPS address and loopback are allowed. Only the database-free `GET /healthz` bypasses the host check. [HTTP middleware](../src/app.ts) validates Host and any supplied Origin, authenticates direct clients by bearer and browser sessions by cookie, and sets private no-store responses. The [official MCP v2 handler](../src/mcp.ts) creates a fresh server per request. It receives the authenticated owner ID from middleware. There is no client-supplied owner parameter or shared in-memory cart. Both [protocol eras](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28) use this endpoint.

Both adapters call [Commerce.execute](../src/commerce.ts). The [Zod registry](../src/contract.ts) supplies validation, discovery and the [public contract](schema.json). The service acquires the owner's row lock, evaluates the operation and validates returned facts before commit. A domain error rolls back the transaction except for the explicit challenge response, which commits the challenge alone. The adapters expose that response as an HTTP 409 or an MCP tool error. SQL errors and private state stay out of responses.

[Identity](../src/identity.ts) stores SHA-256 digests of random 32-byte tokens. Account passwords use asynchronous scrypt with a unique 16-byte salt, N = 32768, r = 8 and p = 3. The service caps concurrent password derivations at three and compares equal-length digests with a timing-safe check. See the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Logout removes the caller's session. Profile updates lock the same owner row as checkout and increment the profile revision.

## Catalog and policy

- [Importer](../src/seed.ts) verifies v1 JSON checksums and strict input fields. It preserves organizer IDs, drops restaurant descriptions before persistence and checks every row after insert. CSV is a second representation. The application never reads the supplied intents. Keep the archive and extracted files local.
- [City centers](../src/catalog.ts) are fixed arithmetic means of the twenty restaurant coordinate pairs in each city, rounded to six decimals. A supplied location takes precedence. Text addresses are stored privately without geocoding. Distance is the haversine distance using a 6,371 km Earth radius. At 20 km/h, ETA in minutes is `ceil(max(prep_minutes) + distance_km * 3)`. One basket travels once. There are no invented fees.
- A restaurant must have its organizer flag set and be inside its Asia/Kolkata interval, opening inclusive and closing exclusive. Overnight intervals wrap across midnight. The menu exposes the effective open status. During the daily gap from 02:00 to 10:00 IST all restaurants are closed. Neither search nor mutations override the clock.
- [Policy](../src/policy.ts) checks the current profile at search, menu, edit, preview and placement. Vegetarian excludes egg and meat. Jain also requires an explicit Jain-friendly flag. Eggetarian allows veg and egg. Nonveg accepts all three labels. A requested restriction can only tighten these rules. A supplied empty allergen list is interpreted within the seven-category pack vocabulary. Unsupported restrictions fail closed. The API reports recorded labels, with no independent safety guarantee.
- [Search](../src/browse.ts) returns individual qualifying meals, including multiple dishes from one kitchen. All filters must hold on one dish and the requested portion count. Without `sort_by` it sorts by descending restaurant rating, ascending ETA, total and dish ID. Offset and limit come last. Pages default to 10 and allow 1–50. A search prices its own requested portions independently of the open basket. Preview evaluates the whole actual basket. Neither a search nor a menu view changes it.
- A search can use every field in the database, in both directions. `with`, `with_any` and `without` take plain words, `ranges` bounds any number, and `open_at` names an hour. The [dictionary](../src/wants.ts) decides whether a word is an allergen, a cuisine, a category, a kitchen or part of a dish name, and brings every way of asking into one form. The page uses the same file, so a button and a message mean the same search. [Phrases](../src/phrases.ts) such as "north indian food" and "gluten free" are taken apart first.
- A word that no menu can answer, such as "romantic" or "onion", matches nothing, and [the answer says so](../src/silent.ts). A dish [without a list of allergens](../migrations/008_missing_labels.sql) is free of nothing, so nobody who avoids an allergen can order it. The organizer's data has no such dish.
- When a search finds nothing, `nothing_fits` holds the limit in the way, one sentence, and the smallest change that helps if one change is enough. A [refused edit](../src/refused.ts) says in the same way what is in the way.
- A tighter request cap uses the lower of the profile and request limits. `under_inr` is exclusive. `max_price_inr` and ETA are inclusive. All comparisons use integer paise and whole ETA minutes. An above-budget basket stays blocked even if a user could separately acknowledge a high-value order.

## Mutation and recovery

1. [Cart](../src/cart.ts) locks through the owner, proposes an edit in memory and reads the applicable catalog rows under shared locks in ID order. It checks all lines, kitchen and combined cost before replacing lines and saving an edit receipt. An edit that fails leaves the revision and lines unchanged. A removal may clear an unsafe line even if another line still needs attention. `view_cart` exposes outstanding issues.
2. `operation_id` is owner-scoped. Identical input replays the original edit result. Different input with the same ID fails. Recover an uncertain edit by repeating the same input, then reading the current cart. Without an operation ID, another add is a new add.
3. [Preview](../src/orders.ts) stores a random confirmation ID, owner, cart ID and revision, line IDs, labels, quantities, prices, profile revision, extra constraints, total, ETA and five-minute expiry. The private profile and delivery snapshot stays in PostgreSQL. The response contains neither the address nor the user ID.
4. Placement locks owner and quote, checks for an existing authorized receipt, then reads and locks current catalog rows. The [database wall clock](https://www.postgresql.org/docs/18/functions-datetime.html) is read after lock waits. Expiry includes the exact five-minute boundary. The service rechecks restrictions, availability and term equality. A new address, revision, price or ETA requires a new preview.
5. Above ₹2,000 the initial placement issues a challenge bound to the quote and commits zero orders. Missing responses can be retried to recover the challenge. A successful second request needs the issued challenge and exact numeric amount before expiry. An external client controls how the user is asked. The server cannot prove a human answered an external client.
6. An order row consumes the confirmation through a unique key, with a second unique key on cart ID and revision. Order insertion, basket clearing, cart rotation and revision increment commit together. On a lost response, replay **the same placement arguments**. The existing order ID and original terms are returned with current status even if the basket has changed. Never issue a fresh preview to resolve an uncertain placement.

### Lifecycle

The simulator computes state on read from the stored placement timestamp. It requires no background worker. Cancellation checks the clock after acquiring the order lock. A cancelled order is terminal and repeated cancellation is idempotent.

| Elapsed time | Normal status | Can cancel |
| --- | --- | --- |
| 0 to below 15 seconds | PLACED | Yes |
| 15 to below 60 seconds | ACCEPTED | Yes |
| 60 seconds to below 75% of ETA | PREPARING | No |
| 75% of ETA to below full ETA | OUT_FOR_DELIVERY | No |
| Full ETA onward | DELIVERED | No |

## Independent verification

Use a separately authored client against the HTTP address in the [README](../README.md). Do not import developer check logic into independent QA. The local tests inject a service clock at startup only. No administrative or time-changing HTTP routes exist. A genuine real-clock check must observe the actual opening window. For read-only local observation, run the following from a second terminal without exposing session data.

```sh
PGOPTIONS='-c default_transaction_read_only=on' psql -X -h "$PWD/.local/postgres/socket" -p 5432 -d twiggy \
  -c 'SELECT count(*) AS restaurants, count(*) FILTER (WHERE NOT is_open) AS disabled FROM restaurants' \
  -c 'SELECT count(*) AS dishes, count(DISTINCT restaurant_id) AS kitchens FROM dishes' \
  -c 'SELECT count(*) AS orders, count(cancelled_at) AS cancelled FROM orders'
```

Compare per-run deltas. Developer smoke checks create durable simulated orders in the local application database. `npm test` uses only `twiggy_test`. Synthetic tests use temporary tables or isolated disposable schemas in the test database. Nothing modifies the organizer pack.

## Web interface

The [screens](../web/src/table/TwiggyTable.tsx) only draw what one [reducer](../web/src/twiggy/state.ts) holds. Each job has one file in `web/src/twiggy`, and none of them needs a browser to be tested.

| File | Job |
| --- | --- |
| [api.ts](../web/src/twiggy/api.ts) | One typed function per request. The only place for timeouts, retries, cancelling and caching. The basket, a review and an order are never cached. |
| [convert.ts](../web/src/twiggy/convert.ts) | Turns server data into dishes, bills and orders, once, when it arrives. |
| [state.ts](../web/src/twiggy/state.ts) | The state and every change to it. |
| [actions.ts](../web/src/twiggy/actions.ts) | What each button does, in which order requests go out, and what happens when one fails. |
| [orders.ts](../web/src/twiggy/orders.ts) | One live stream for all orders. It reconnects by itself, and an order never moves backwards. |
| [kept.ts](../web/src/twiggy/kept.ts) | What this browser remembers: the city, and each customer's name and longest wait, which have no place in the account. |

- The buttons call [`/api/table`](../src/table/routes.ts), with the session cookie and the custom browser header. These routes run the same `Commerce.execute` operations and the same policy functions as the MCP tools, so every check applies to a button as well. A refusal is a normal answer with a `refused` code. The browser turns it into words.
- `POST /api/table/cart` takes the final quantity of a dish. `POST /api/table/review` is a preview, and `POST /api/table/place` needs its ID. Repeating a placement with the same ID returns the same order. Above ₹2,000 the first call only returns a challenge. After a lost answer the page reads the orders before anyone can press the button again.
- [Laying the table](../src/table/lay.ts) uses the search rules and sends at most 30 dishes. Every one of them matches the search. When fewer than six fit, others that cost or take a little more fill the table with their lids on. A diet or an allergy is never a near miss, unless nothing fits at all. Then up to six dishes show what stands in the way. A kitchen's menu comes whole, and the page shows what they asked for from it.
- [why.ts](../src/why.ts) says why nothing fits, in one sentence, and names the smallest change that lets a dish in. An allergy or a diet can only be changed by hand. When no single change is enough, it doesn't offer one. `search_restaurants` returns the same as `nothing_fits`, Genie passes it on word for word, and the browser runs the same code for a menu and while a limit is being moved.
- `POST /api/table/ask` puts the limits, dishes and basket from the screen into Genie's conversation, runs the same controller, and streams each step and then one answer. A step says so when Genie only looks something up, such as a label or the opening hours. The lids stay open then and close once a search or a menu starts. The line above the table is [built from the search](../src/wording.ts) that filled it, so the two can't disagree. Asking something new, searching with a button or leaving the page ends the turn before it. A change that Genie has already begun is always finished first.
- `POST /api/table/avoid` tells Genie which allergens are left out in this chat only, after somebody adds or removes one by hand. My limits lists them apart from what is saved in the account, and the route saves nothing there.
- When the bill holds a dish that breaks the diet or an allergy, it offers “Take it off” with the reason instead of “Place order”. The server refuses the review and the order all the same. A dish can always be taken off.
- `GET /api/table/orders/live` reads the orders every three seconds while one is on its way, sends only what has moved, and ends when the session does. The page connects again after 15 minutes.
- The [page server](../src/pages.ts) sends the compressed copies that the build made. Files with a hash in their name and the pictures in `/twiggy/1/` are kept for a year. The page itself is always checked. [Larger JSON answers](../src/pages.ts) are compressed. Streams never are.

## Genie sessions and authority

The web interface uses a 24-hour HttpOnly, SameSite Strict cookie on the same-origin API. The cookie is Secure when the Render URL is configured. The server verifies Host and Origin and requires a custom browser header for interactive requests. Only the read-only `GET /api/genie/progress` takes the cookie alone, because an EventSource can't send that header. Browser credentials cannot authenticate a direct commerce request. The server serves only the bundled UI from `dist`. The `/api/genie` routes below serve the [chat driver](../scripts/chat.ts) and the tests. The screens use `/api/table`, which runs the same controller.

- `GET /api/genie` restores the latest sanitized conversation, cart, valid approval and last receipt. `POST /api/genie/turn` accepts only a unique event ID, conversation version and text. SSE carries tool names and outcomes, committed basket data, grounded reply and final display state. The browser never replays a disconnected POST.
- [One conversation per user](../migrations/006_genie.sql) holds active filters, shown options, cart and profile revisions, one pending question, outstanding write metadata and a short history of safe summaries. A version compare-and-set and unique event ID retire prior consent before planning. A stale turn cannot overwrite a newer one. Pending writes prevent intervening turns.
- The [controller](../src/genie/controller.ts) has no commerce database access. It uses an [SDK client](../src/genie/client.ts) on the bound loopback listener, discovers the public schemas and validates returned structured facts. The [repository](../src/genie/store.ts) manages conversation metadata and issues a 30-second grant for one exact request. No connection is held across provider or HTTP calls.
- Under the owner lock [grant verification](../src/authority.ts) rechecks the parent web session, conversation version, permitted operation, arguments and applicable revisions. A write must match the server's in-flight intent. Logout revokes child grants. Genie previews and ordinary bearer previews have disjoint placement paths. Direct confirmation-ID semantics remain unchanged.
- Reading is open, and changing is guarded. Code answers a message by itself when the words leave no doubt: a button, an exact command, the name of a dish, or a clear question about a label ([exact.ts](../src/genie/exact.ts), [read.ts](../src/genie/read.ts)). Questions about Twiggy itself, such as paying, an address or an offer, have [fixed answers](../src/genie/service.ts) that are true of the code. Everything else goes to the model. Without one, Genie says that it can't chat right now, and guesses nothing.
- The model sorts a message into one of [five tools](../src/genie/plan.ts): `find`, `look`, `change`, `talk`, or `ask` when it could mean two things. It sees the message, the last search, and the names of what is on the table and on the bill, labelled S1 or B1. It never sees an ID, an address or what is saved in My limits. A search comes back whole, in the same plain words that `search_restaurants` takes.
- Code [holds the whole plan](../src/genie/meant.ts) and [every value in it](../src/genie/check.ts) against the words. Where it finds only one meaning, it puts the plan right. A change has to be asked for in their own words ([change.ts](../src/genie/change.ts)), whatever the model has called it. Where it finds two, Genie asks. A part of the message that the model puts aside is named in the answer, unless the answer covers it already.
- A price that is said with food on the order already is for the next dish only. A budget, and every limit set by hand, counts for the whole order ([intent.ts](../src/genie/intent.ts), `ofOrder`). While someone chooses what to swap, the conversation keeps the line that goes and its number of portions. It also keeps the last question until the next message, so "really?" works the answer out again.
- The server adds all internal handles. A `look` changes nothing. Only a new yes to the open question, as it was typed, can place or cancel. A high-value challenge needs another one. A failed edit keeps the new exclusions and retires approval. An allergy that is said in a chat holds for that chat, and only a yes to Genie's own question about it saves it.
- Before an answer leaves, [a last look](../src/genie/verify.ts) compares every dish with the request, and every name, price, time and label in the words with the facts that the tools returned. If something doesn't match, Genie asks instead.
- After an uncertain write the grant authorizes only an existing receipt lookup or status read. Reconciliation reads the actual basket. Refresh can recover a writer abandoned for 60 seconds. An unresolved outcome blocks further mutations. `GET /api/genie/progress` requests `track_order` every five seconds for up to 120 polls per stream. Terminal status or disconnect stops polling. Both SSE endpoints send a comment every 25 seconds without accessing PostgreSQL.
- For a named basket, [combination search](../src/genie/baskets.ts) consumes all matching MCP pages, groups dishes by kitchen and enforces the total cap in paise before ranking complete options. Each line must qualify. Delivery takes the longest individual ETA at that kitchen. A selected option commits in one `add_to_cart` request. When none fits, the answer names the limit in the way and the smallest change that helps. A limit only moves when they press that button or say so.
- The server selects one model and loads its matching key. The [attempt ledger](../src/genie/allowance.ts) counts each dispatch against the daily per-model limit, including failures. The [defaults](../src/genie/settings.json) are 20 requests per UTC day for Gemini and 100 for Groq, which also has limits per minute and for tokens. `GENIE_DAILY_LIMIT` sets the cap for Gemini and can lower the one for Groq. It records status, categorized errors, cooldowns and numeric usage without prompts, credentials or raw responses. One attempt may take 8 seconds at Groq and 40 at Gemini, with at most one retry for 429, 502, 503 or 504. A turn may use three attempts, and all turns together one and a half on average. Longer rate-limit windows are honored across processes. No provider failover occurs.

## How answers are checked

The [audit](AUDIT.md) lists the bugs that were found until 26 December 2026, with cause and fix, and a table of 327 requests by field. The [results with the real model](evaluation/2026-12-25-groq.md) have a page of their own.

- [audit-answers.ts](../scripts/audit-answers.ts) works out the right answer from the database with its own code. It shares no search, ranking or Genie code with the app. It compares every dish, lid, reason, sentence, count and button of 34,350 answers. `npm test` runs 240 of them.
- [requests.ts](../scripts/requests.ts) holds the 327 requests, 327 more that are worded in three other ways, and the right plan for each. `npm test` asks them all: with a stand-in that sends the right plan, with one that sends what [the real model has sent](../test/real-plans.json), with one that [makes a typical mistake](../test/mistakes.test.ts), with one that [always wants a change](../test/unasked.test.ts), and without a model. [wordings.txt](../test/wordings.txt) has 1,046 more ways to say the same. They are asked with the right plan, with a model that always wants a change, and without a model.
- [ways.txt](../test/ways.txt) has about 500 ways to say yes or no to a food and 488 ways to name a limit. [reading.test.ts](../test/reading.test.ts) checks that the code hears every one of them as it is meant.
- [live-requests.ts](../scripts/live-requests.ts) asks the real model the same requests. It stops at the limit of the day and goes on the next time.
