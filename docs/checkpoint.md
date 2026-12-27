> Historical synthetic checkpoint at `709cd03`, from the first day. It is out of date, and stays only because [a test](../test/commerce.test.ts) reads the checksum in it. How Twiggy works now is in [ARCHITECTURE.md](../ARCHITECTURE.md).

# Local interface for independent QA

This workspace was empty, with no Git repository, before the owner confirmed personal unlock on 21 December 2026. Local Git initialization followed at 18:52 IST. The exact dashboard unlock time and personal deadline were not supplied. The [organizer rules](https://acciojob.com/aiopen/rules) list 26 December, 11:59 pm IST for submission. The first commit starts this implementation. The current request assigns implementation and developer tests to this session, overriding the agent assignment in the planning notes. Independent acceptance remains separate.

No original participant brief, starter schemas, catalog or official examples were available at setup. Real IDs, restrictions, hours, city names and units remain unverified. The [schema snapshot](schema.json) is provisional. Regenerate with `npm run schema`. Recheck against organizer sources before importing real data. Keep the raw pack and evaluation material outside this repository.

## Reproduce locally

Use Node 24.18.0, npm 11.16.0 and PostgreSQL 18.6 server and client binaries on PATH on Linux as a non-root user. From the project root run `npm ci --ignore-scripts && npm run setup && npm start`. In another terminal run `npm test && npm run smoke`. The smoke command is a developer check. Independent QA can use the HTTP address below without importing application or test code.

- POST `http://127.0.0.1:3100/api/eval/token` with JSON `{"diet":"veg","allergens":["peanuts"],"city":"Test City","budget":500}`. Only the token is returned. Create a new token for each principal.
- Use Streamable HTTP at `http://127.0.0.1:3100/mcp`. Send the bearer on every request. Discover with the 2025 handshake or pinned 2026-07-28 discovery.
- Call `search_restaurants` with `{"under_inr":300,"max_eta_minutes":30}`. REST uses the same input on authenticated POST `/api/search_restaurants`. Seven other tool definitions are provisional and return explicit errors.
- Synthetic source [catalog.json](../fixtures/synthetic/catalog.json) has SHA-256 `785a460dcd7bb84cdc644cca2d3a4210a7c010f672ab75ef25ebe5e37d49ae26` over the exact bytes. Verify with `sha256sum fixtures/synthetic/catalog.json`.

## Reversible choices

| Missing detail | Local behavior and impact |
| --- | --- |
| Pack and pricing rules | Test City, kitchen-1 and meals A/B/C are synthetic. Indian cuisine and rating 4.5 exercise filters. One portion per result, zero fees. API amounts are INR, stored in integer paise. Profile budget and maximum price are inclusive. Under is strict. |
| Restriction vocabulary | Compare trimmed labels case-insensitively. A restricted allergen needs an explicit free_from entry. Conflicting and missing evidence cannot qualify. Veg excludes egg, eggetarian allows egg and veg, Jain needs affirmative Jain and veg evidence. Nonveg permits all unless further restricted. |
| Clock and travel | PostgreSQL statement time in Asia/Kolkata. Inclusive open, exclusive close, overnight permitted. The fixture is always open. Distance in km at 20 km/h. Round up once after adding prep minutes. |
| Scope | Search examines every available dish in open kitchens in the profile city. A different requested city cannot move the delivery location. No pagination or inference. Results are single meals. Unknown evidence is flagged separately from exhausted eligible results. |

## First developer verification

On 21 December 2026 the local setup applied migration 001 and inserted four rows on the first seed. The second inserted zero and verified the same kitchen and three dishes. A repeated setup skipped the applied migration and inserted zero on both passes. The initial sandbox blocked PostgreSQL socket creation. Running the local setup and HTTP checks with permission to use local sockets resolved it. The cluster in `.local/postgres` uses peer authentication, a private Unix socket and no TCP listener. Stop the HTTP process with Ctrl+C and the database with `npm run db:stop`.

The two SDK paths negotiated 2025-11-25 and 2026-07-28 with separate fresh bearers. Both advertised eight tools matching the snapshot. Search was read-only and agreed across REST, MCP text and structured content. The other seven tools returned `isError: true` and `NOT_IMPLEMENTED` for valid inputs. The first missing capability is menu retrieval. Cart storage and the denied-edit revision check are pending. Revalidate eligibility by ID inside the future cart transaction before writing any lines or revision. There is no model, remote deployment or independent QA result in this checkpoint.
