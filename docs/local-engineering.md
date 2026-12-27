# Local engineering report · 22 December 2026

**Result.** All 85 developer tests passed. Both MCP protocol versions and Inspector exercised the eight original tools. Chrome completed desktop and mobile orders using the offline test provider. No unintended purchase occurred. These results cover local behavior. Independent QA, external inference and hosted behavior were outside this run.

## Provenance and reproduction

The initial clean checkout on `dev/genie-qualification` matched `8561ab057ead7064a34028624d07656057115ea1`. No history was rewritten. The earlier Run 1 measurements remain unchanged. Commits in order follow.

| Commit | Change |
|---|---|
| `aa3ac74f99dc76ae1a980f65c8c61d20e1a8487d` | First runnable fix, token input, migration 007 and password retry advice |
| `0160abf1bdd0ba4e8c327891188d7d31a8bca30c` | Offline proposal intervention over local HTTP MCP |
| `023c6325ec2dba47d4eba8b0fafdfacdef73692f` | Clarification, conditional edits and consent pairs |
| `85433b1b41d1c037954454ae646cca46e10625ab` | Scoped allergen evidence |
| `4c140009e538545c6c64eaacba655da8daaf3745` | Kitchen resolution, dish matching and dessert pages |
| `5025a459f0085eee10d25fb16f057ec0d8df5a09` | SSE shutdown, pool recovery and idle probe |
| `f308a79d92fbaab688ea78608848417df7d4ceda` | Refresh after edits, preserve portions and rank complete pages |
| `b13431459bb1b3cac77db6d9cdcaaa6dcd2b35df` | Cross-run isolation, browser admission and paced retry evidence |

Node 24.18.0, npm 11.16.0 and PostgreSQL 18.6 matched the project pins. The default conversation clock was 21 December 2026 at 19:30 IST. Dessert tests also exercised 10:00 and 23:00 IST. Main, Chrome and Inspector used the actual local clock. Prices are INR at the API and integer paise in storage. ETA uses the longest preparation plus travel at 20 km/h, rounded up to minutes.

| Local organizer file | SHA-256 |
|---|---|
| v1 ZIP | `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f` |
| restaurants.json | `4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08` |
| dishes.json | `c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23` |

Both existing databases verified 120 restaurants and 3,000 dishes. Both import passes inserted zero rows. Migrations 001–007 replayed without changes. Developer probes use disposable schemas in `twiggy_test`, real loopback sockets and the installed SDK. The standard smoke, Inspector and browser scripts create durable simulated records in their respective local databases.

For a fresh checkout, supply the permitted ZIP in `docs/` and install the pinned dependencies with `unzip -n docs/*twiggy_genie_v1.zip -d data` and `npm ci --ignore-scripts`. This run reused installed dependencies and the existing pack. From the repository root run

```sh
unset LLM_PROVIDER
npm run setup
npm run check
node scripts/entry-probe.ts
node scripts/idle-probe.ts
node --test --test-isolation=none test/{entry,influence,consent,allergy,discovery,progress}.test.ts
npm test
npm run build
npm run schema
git diff --exit-code -- docs/schema.json
```

The idle probe takes 75 seconds. It disconnects only its own tagged idle test backend after observation. Run the real-clock checks during Bengaluru service hours. Start `env -u LLM_PROVIDER node src/main.ts` in one terminal and `node scripts/demo.ts` in another. From a third terminal run

```sh
npm run smoke
node scripts/inspector.ts
npm run browser
```

The [Inspector CLI setup](development.md#verify) requires the isolated local install. Chrome must be available for Playwright. Stop both listeners with Ctrl+C and use `npm run db:stop` when the private cluster is no longer needed.

## Entry contract and admission

The participant brief at line 35 includes `"budget": 500` in its example. Line 41 asks for a profile with “a default budget” for account signup. The build contract at line 21 also gives a ₹500 example. The pack README at line 11 describes a “profile (diet, allergens, city)”. The archive provides no separate evaluator validation schema or rupee default for an absent field. The baseline app-generated [schema](schema.json) required budget. Of the 40 public profile objects, 39 actually omit it.

**Decision for the owner.** Accept omission only on the evaluator route. Store SQL NULL as absence of a profile cap. This interpretation reconciles the supplied profiles and examples but no organizer line explicitly defines uncapped semantics. If a mandatory default is specified later, revise this single input policy and handle existing NULL rows explicitly. Never infer ₹500 from an example. An omitted profile cap permits otherwise eligible orders above ₹500, subject to request constraints and high-value confirmation.

Minimal body for `POST /api/eval/token`

```json
{"diet":"veg","allergens":["peanuts"],"city":"Bengaluru"}
```

| Input or replay | Before | After |
|---|---|---|
| Omission | 400 INVALID_PROFILE on request 1 | 200, fresh token only |
| Explicit zero or 500 | 200 | 200, exact cap retained |
| Null, negative, numeric string or too many decimals | 400 | 400 INVALID_PROFILE |
| Unmodified public profiles | 1/40 issued | 40/40 distinct empty carts |
| Comparison with ₹500 added only where absent | 40/40 | 40/40 distinct empty carts, no overlap with raw run |
| Sequential browser signup and one authenticated read per adapted profile | 40/40 in 10.495 s | 40/40, 40 distinct carts in 14.208 s during concurrent tests |

The probe selects only the profile fields and generates independent account details. No evaluation answers or raw prompts enter the application. Signup still requires budget. The [entry test](../test/entry.test.ts) shows that strict under ₹270 keeps B at ₹240 and removes A at ₹270. Peanut-bearing C fails by ID. A ₹2,160 quote requires additional approval even without a profile cap. The eight MCP schemas are unchanged.

* **Signup and login.** Request 4 in a burst of four to `POST /api/auth/signup` returned 429 BUSY. The other three returned 201. [Password hashing](../src/identity.ts#L18) shares three concurrent scrypt slots across the process. Each settles and releases its slot. There is no time window or IP counter. The baseline retry worked after the burst settled. The new [Retry-After header](../src/app.ts#L118) advises one second. Waiting that long and retrying just the rejected signup returned 201. Use one outstanding signup at a time for a simple 40-account replay, with no fixed delay between successful requests.
* **Proxy and authentication.** Only direct loopback exists here. Express proxy trust is disabled. Host and supplied Origin are checked at [app.ts lines 27–39](../src/app.ts#L27). Spoofed forwarded IP and protocol values on the fourth request did not change admission. No trusted public hop or production IP policy is configured.
* **Evaluator and chat.** Issuance skips password work and creates a new principal every time. No application request-count quota was found for issuance or chat. Chat needs a browser session. A valid evaluator bearer on `POST /api/genie/turn` returned 403 in both runs. Chat uses version and event checks. The 40 browser turns each executed only `view_cart`, with the provider disabled.
* **Inference.** [Reservations](../src/genie/allowance.ts#L36) count dispatches including failures against 20 per model. The [adapter](../src/genie/provider.ts#L60) records usage and rate-limit cooldowns, with at most one bounded transient retry. This is separate from admission. No provider requests, new quota conditions or billing changes were made.

## What the model controls

**The model can allow a turn to proceed by agreeing, or stop it through disagreement or failure. It cannot choose a different executed commerce field.** The server has already determined the action, search terms, quantity, limits, kitchen and intended edit. No mismatched field is silently overwritten. The planner never receives an approval function. This is an architectural limitation if the judging criterion requires model-led selection.

1. [Turn admission and SSE](../src/genie/routes.ts#L20) validate an event. [Controller.turn](../src/genie/controller.ts#L121) reads the conversation, calls [parseIntent](../src/genie/intent.ts#L76) and persists retirement of prior consent with [Conversations.begin](../src/genie/store.ts#L36). [view_cart](../src/genie/controller.ts#L198) gets current facts. A named kitchen is [resolved by exact label over MCP](../src/genie/baskets.ts#L8) before sending its public ID to the planner.
2. [find](../src/genie/controller.ts#L176), [review](../src/genie/controller.ts#L166) and the [edit path](../src/genie/controller.ts#L391) construct arguments. [proposal](../src/genie/provider.ts#L136) translates them to normalized task requirements and supplies one discovered function. [editParameters](../src/genie/provider.ts#L124) exposes only the authorized edit fields. [configuredProvider](../src/genie/provider.ts#L33) formats one provider envelope and [decodes one call](../src/genie/provider.ts#L111). This adapter was inspected and tested offline. The intervention replaced only its `propose` method.
3. [Validation](../src/genie/provider.ts#L163) checks action, record shape and deep equality against the JSON-normalized expected arguments. Only an exact answer passes through. The controller adds server-owned handles, cart revision and event identity. [Consent and cancellation](../src/genie/controller.ts#L266) use the active server-side question and quote. [Mutation recovery](../src/genie/controller.ts#L143) may retrieve a receipt without initiating a second write.
4. [Gateway.call](../src/genie/client.ts#L29) parses Zod input, obtains a [scoped grant](../src/genie/store.ts#L54), performs SDK discovery and calls HTTP MCP. [Commerce.execute](../src/commerce.ts#L20) checks the [grant under lock](../src/authority.ts#L17). The gateway parses successful structured facts and revokes the grant. [Display projection](../src/genie/controller.ts#L34), [snapshot](../src/genie/controller.ts#L68) and [reply](../src/genie/controller.ts#L435) render verified facts and server-written text. No model prose reaches the browser.

The [causal test](../test/influence.test.ts) recreated the same empty revision-zero basket, fixed clock, menu and profile in independent schemas. “Find a meal” specifies no number of results. Both read limits are legal within 1–50. Both passed direct SDK calls and returned the two eligible meals. The three broad interventions received identical normalized requirements. The fourth named a kitchen and had a second eligible synthetic kitchen verified independently.

| Planner proposal | Chat calls observed, excluding the common cart reads | Cause |
|---|---|---|
| `search_restaurants {"limit":3}` | `search_restaurants {"limit":3}` | Exact agreement, two displayed choices |
| `search_restaurants {"limit":2}` | None | UNWANTED_ACTION, controller fixed three |
| `add_to_cart {"dish_id":"B","quantity":1}` | None | UNWANTED_ACTION, unauthorized write on a read turn |
| `search_restaurants {"restaurant_id":"other","limit":3}` for Kitchen | Only server lookup `{"query":"kitchen","limit":50,"offset":0}` | UNWANTED_ACTION, resolved ID was `unit` |

Each turn started with `view_cart {}` and the final snapshot also read the cart. All four ended at revision zero with zero edits, quotes and orders. The table excludes direct test setup and contains only synthetic identifiers. Before the kitchen fix the parser could itself lose a name even when proposal equality worked.

**Smallest design experiment, left unimplemented.** For an unconstrained first-page read only, let the planner choose one to three results. Keep action and all other fields exactly equal, and check the count against schema and server bounds. Use a fixture with at least three eligible items, prove two different counts reach MCP and render different lists, and reject changed filters, kitchen, offsets, writes, omitted required values and invalid counts. Rerun stale-event and approval tests. This would give a narrow presentation choice. It would still leave tool selection with the controller.

## User-visible behavior and committed effects

* **Allergy evidence.** On a disposable menu, selecting dairy-labelled A while excluding milk used to say only “That contains an excluded allergen.” [Policy](../src/policy.ts#L54) intersects normalized exclusions and recorded labels. [Cart validation](../src/cart.ts#L61) now attaches `{"code":"ALLERGEN_CONFLICT","conflicting_allergens":["dairy"]}` to a scoped refusal, shown here as a projection. [MCP](../src/mcp.ts#L26) returns matching structured and text errors. [Gateway](../src/genie/client.ts#L51) preserves the details. The [renderer](../src/genie/controller.ts#L415) validates the label vocabulary and names dairy. The basket and revision stayed unchanged with zero edits, quotes and orders. Dairy and peanut restrictions survived. [Search](../src/browse.ts#L34) explains a specific miss only when the candidate met the other filters. Direct searches retain the empty success response. Unsupported sesame gives incomplete evidence, with no safety guarantee. Ingredient answers explicitly limit claims to recorded labels.
* **Referents.** “Make it two” initially reported a changed basket on turn one. An empty basket without a referent now asks “What dish should I look for?” A real intervening profile revision requires review, and a stale event still yields STALE_TURN.
* **Menus.** Singular and plural dessert requests originally returned zero options in the three tested cities. A rasmalai request at Dosa Junction 7 returned dosa from Chaat Hub 1. A disabled Delhi restaurant silently yielded other kitchens. [Intent parsing](../src/genie/intent.ts#L69) now separates kitchen labels from dishes and maps the dessert category to `Desserts`. Exact restaurant resolution and the dish-only guard keep the target binding across pages and changed limits. Missing, closed or ambiguous names require clarification. A different restaurant requires an explicit new choice or a new search. A dish word in a kitchen name cannot qualify a meal.
* **Coverage.** The [discovery tests](../test/discovery.test.ts) verified two pages of three eligible dishes each in Bengaluru, Pune and Delhi at 10:00 IST, offset 3 on the second page, explicit two-portion totals below ₹500, specific names, peanut exclusion and zero matches at 23:00. The category contains rasmalai, fruit custard, peanut chikki, gulab jamun and chocolate brownie variants. The clock and enabled flag both apply. The parser remains bounded English. It does not resolve arbitrary aliases or guarantee availability in other cities.
* **Regressions during implementation.** An initial allergy explanation hid the ₹240 alternative on a broad price search. Scope was narrowed. The first full suite also exposed two swap failures after a retired result page. A question now preserves a page, and asking for more after an edit runs a fresh constrained read. Complete combinations are paged after ranking. Existing test expectations were preserved.

| Consent pair or journey | Observed database effects |
|---|---|
| Question, conditional approval, negated approval, conditional edit and negated edit | No placement dispatch, no change to the existing item, approval retired. A subsequent bare yes also did nothing. Before the fix a conditional edit doubled ₹240 to ₹480. |
| “Yes, but make it two” followed by explicit placement | Edit and fresh ₹480 preview only on the first turn. The next unambiguous approval committed one order. |
| ₹270 A, attempted ₹540, cheaper-search yes, replacement and lost reply | ₹540 rejected with ₹40 overage and original revision intact. Yes ran only cart read and search. Two B yielded a new ₹480 quote. Two edits, two quotes and one recovered order with the original receipt ID. |
| ₹2,000 | One approval, one order and an empty basket. |
| ₹2,000.01 | First approval committed a challenge and zero orders. The separate confirmation with the bound total committed one order. |

## Deployment review and final verification

The [idle probe](../scripts/idle-probe.ts) instrumented only the dedicated application's PostgreSQL clients while other work continued. It counted calls without logging SQL values. Startup issued one readiness query, the static GET returned 200 with zero SQL, and the 75.003-second idle interval issued zero recurring queries. The only pooled connection was released. A separate one-off diagnostic opened and tagged its own backend, terminated it from an observer and saw one idle-pool error. The next readiness query succeeded on a fresh connection. Three connections opened over all phases. The [shared pool](../src/db.ts#L6) now handles idle errors for both main and demo, without logging connection details.

[Progress SSE](../src/genie/routes.ts#L35) makes one sequential tracking read every five seconds, capped at 120 polls per connection. Active or reconnected tracking generates SQL. Closing the reader produced no extra tracking call after 5.3 seconds and left zero grants. Closing a turn during placement recovered one receipt. The [restart test](../test/progress.test.ts#L51) stopped one process with an active stream and started another on the same isolated schema. It resumed the same order at ACCEPTED after 16 simulated seconds. A separate account saw no order. A second login to the original account cancelled it after confirmation. The first client received CANCELLED and the stream ended. The database held one order.

Initially the tracking process took 8,025 ms to exit. Ending active streams removed the polling delay, leaving 3,015 ms of idle HTTP socket time. Disabling socket reuse after the last tracking frame reduced exit time to 14 ms in the focused run and 22 ms in the final suite. SSE remains open while tracking. Browser timers refresh busy turns after 1.5 seconds and reconnect active tracking. The one-second quote countdown updates the display locally. Both were part of the first interface, which was replaced on 24 December 2026. No periodic health query, cleanup scheduler or background order transition worker was found. Expired records may accumulate.

**Hosted readiness remains open.**

* The [listener](../src/main.ts#L11) binds only 127.0.0.1 on port 3100. The origin allowlist expects local HTTP. There is no public TLS endpoint or deployed ingress configuration. Hosting requires a defined public origin and listener, secure cookie policy, explicitly trusted proxy path if applicable, and a streaming proxy that preserves Authorization, disables buffering and allows long-lived SSE. No forwarded header was trusted to create a special admission path.
* Startup checks catalog counts, the order table and migration 007 before listening. It has signal handlers but no dedicated readiness or liveness route. [Migrations](../src/migrate.ts#L5) are explicit, transaction-locked and checksummed per database. The local command targets both project databases. The socket-only database configuration and dual local migration target require an explicit hosting decision. Public health probes, real proxy streaming, Neon suspension, reconnection after managed sleep and public cold-start latency remain unverified.
* The application history through `b134314` contained 30 commits and 241 unique blobs. The review checked tracked and historical paths, credential patterns, exact configured key matches in memory and whole-file digests for the private ZIP and five catalog or sample files. All match counts were zero. No values were printed. This check covers the application ancestry only and cannot exclude transformed fragments or unrelated secrets. No independent QA checkout was accessed.

| Local check | Final result |
|---|---|
| TypeScript, schema regeneration and build | Passed. Clean schema regeneration. Vite warned about module directives in lucide-react. |
| Developer suite | 85 passed, zero failed or skipped, 74.345 s |
| SDK smoke | 2025-11-25 and 2026-07-28 each discovered eight tools, six qualifying matches, ordinary and high-value simulation cancelled |
| Local Inspector | All eight tools passed, text and structure agreed. R085 / D2114, ₹272 and 19 minutes. Simulated order cancelled. |
| Chrome desktop and mobile | Rejected edit preserved ₹341. Revised basket ₹184. Receipt survived refresh and cancellation worked. Desktop reached ACCEPTED through SSE without reloading. |
| Remote and independent checks | Unrun. No external inference, spend, hosting, deployment, push or independent QA execution. |
