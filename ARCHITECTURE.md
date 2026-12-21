# Backend architecture and integration handoff

## Request path

Express listens on `127.0.0.1:3100`. [HTTP middleware](src/app.ts) validates Host and any supplied Origin, authenticates one bearer header per protected request, and sets private no-store responses. The [official MCP v2 handler](src/mcp.ts) creates a fresh server per request. It receives the authenticated owner ID from middleware. There is no client-supplied owner parameter or shared in-memory cart. Both [protocol eras](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28) use this endpoint.

Both adapters call [Commerce.execute](src/commerce.ts). The [Zod registry](src/contract.ts) supplies validation, discovery and the [public contract](docs/schema.json). The service acquires the owner's row lock, evaluates the operation and validates returned facts before commit. A domain error rolls back the transaction except for the explicit challenge response, which commits the challenge alone. The adapters expose that response as an HTTP 409 or an MCP tool error. SQL errors and private state stay out of responses.

[Identity](src/identity.ts) stores SHA-256 digests of random 32-byte tokens. Account passwords use asynchronous scrypt with a unique 16-byte salt, N = 32768, r = 8 and p = 3. The service caps concurrent password derivations at three and compares equal-length digests with a timing-safe check. See the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Logout removes the caller's session. Profile updates lock the same owner row as checkout and increment the profile revision.

## Catalog and policy

- [Importer](src/seed.ts) verifies v1 JSON checksums and strict input fields. It preserves organizer IDs, drops restaurant descriptions before persistence and checks every row after insert. CSV is a second representation. The application never reads the supplied intents. Keep the archive and extracted files local.
- [City centers](src/catalog.ts) are fixed arithmetic means of the twenty restaurant coordinate pairs in each city, rounded to six decimals. A supplied location takes precedence. Text addresses are stored privately without geocoding. Distance is the haversine distance using a 6,371 km Earth radius. At 20 km/h, ETA in minutes is `ceil(max(prep_minutes) + distance_km * 3)`. One basket travels once. There are no invented fees.
- A restaurant must have its organizer flag set and be inside its Asia/Kolkata interval, opening inclusive and closing exclusive. Overnight intervals wrap across midnight. The menu exposes the effective open status. During the daily gap from 02:00 to 10:00 IST all restaurants are closed. Neither search nor mutations override the clock.
- [Policy](src/policy.ts) checks the current profile at search, menu, edit, preview and placement. Vegetarian excludes egg and meat. Jain also requires an explicit Jain-friendly flag. Eggetarian allows veg and egg. Nonveg accepts all three labels. A requested restriction can only tighten these rules. A supplied empty allergen list is interpreted within the seven-category pack vocabulary. Unsupported restrictions fail closed. The API reports recorded labels, with no independent safety guarantee.
- [Search](src/browse.ts) returns individual qualifying meals, including multiple dishes from one kitchen. All filters must hold on one dish and the requested portion count. It sorts by descending restaurant rating, ascending ETA, total and dish ID before applying offset and limit. Pages default to 10 and allow 1–50. A search prices its own requested portions independently of the open basket. Preview evaluates the whole actual basket. Neither a search nor a menu view changes it.
- A tighter request cap uses the lower of the profile and request limits. `under_inr` is exclusive. `max_price_inr` and ETA are inclusive. All comparisons use integer paise and whole ETA minutes. An above-budget basket stays blocked even if a user could separately acknowledge a high-value order.

## Mutation and recovery

1. [Cart](src/cart.ts) locks through the owner, proposes an edit in memory and reads the applicable catalog rows under shared locks in ID order. It checks all lines, kitchen and combined cost before replacing lines and saving an edit receipt. An edit that fails leaves the revision and lines unchanged. A removal may clear an unsafe line even if another line still needs attention. `view_cart` exposes outstanding issues.
2. `operation_id` is owner-scoped. Identical input replays the original edit result. Different input with the same ID fails. Recover an uncertain edit by repeating the same input, then reading the current cart. Without an operation ID, another add is a new add.
3. [Preview](src/orders.ts) stores a random confirmation ID, owner, cart ID and revision, line IDs, labels, quantities, prices, profile revision, extra constraints, total, ETA and five-minute expiry. The private profile and delivery snapshot stays in PostgreSQL. The response contains neither the address nor the user ID.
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

Use a separately authored client against the HTTP address in the [README](README.md). Do not import developer check logic into independent QA. The local tests inject a service clock at startup only. No administrative or time-changing HTTP routes exist. A genuine real-clock check must observe the actual opening window. For read-only local observation, run the following from a second terminal without exposing session data.

```sh
PGOPTIONS='-c default_transaction_read_only=on' psql -X -h "$PWD/.local/postgres/socket" -p 5432 -d twiggy \
  -c 'SELECT count(*) AS restaurants, count(*) FILTER (WHERE NOT is_open) AS disabled FROM restaurants' \
  -c 'SELECT count(*) AS dishes, count(DISTINCT restaurant_id) AS kitchens FROM dishes' \
  -c 'SELECT count(*) AS orders, count(cancelled_at) AS cancelled FROM orders'
```

Compare per-run deltas. Developer smoke checks create durable simulated orders in the local application database. `npm test` uses only `twiggy_test`. The synthetic test shadows tables within a single connection and rolls back. Nothing modifies the organizer pack.

## Genie boundary for the next slice

Genie is outstanding. Connect through the same Streamable HTTP URL and discover the schemas. Implement a distinct server-side user delegation and approval scope before enabling a model-driven client. Today's bearers are direct-client credentials. Keep them, addresses, challenge handles and confirmation IDs outside the model context. Keep displayed choices and pending conversational approval separate from cart state.

- Resolve ambiguous references against IDs actually shown. Ask a single clarifying question when unresolved. Send explicit cart guards and a stable operation ID for retries.
- Persist newly requested restrictions separately from proposed edits. Forward tighter constraints to search and preview. A refused edit leaves the cart intact and must retire a pending Genie approval. A reply to a question about searching authorizes only that search.
- Show the exact preview, await a distinct affirmative user event, then place through a trusted adapter. Bind the extra amount acknowledgement to a separate event. Enforce this scope at the server so a model cannot bypass it through REST. Preserve the ordinary confirmation-ID contract for other clients.
- Restore from committed state after reconnect. Stream user-safe tool progress and receipts. Keep evaluation answers and injected descriptions outside model inputs, tool output and logs.
