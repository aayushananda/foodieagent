# Twiggy handoff · 21 December 2026

The owner confirmed personal unlock before the empty workspace was initialized at 18:52 IST. The [organizer rules](https://acciojob.com/aiopen/rules) list 26 December at 11:59 pm IST for submission. The exact personal deadline was not supplied. The updated brief continued implementation beyond the [synthetic checkpoint](checkpoint.md) and reserved independent QA for a separate run.

## Original backend evidence

| Step | Observed |
| --- | --- |
| Source inspection | All 40 sample intents read. CSV and JSON agree on 120 restaurants and 3,000 dishes. Twenty kitchens per city and 25 dishes each. No duplicate IDs or orphan references. Nine disabled restaurants, twelve overnight schedules and eight injected descriptions. |
| Clean Git archive at `c71aaf1` | Installed the lockfile from the local npm cache. Five migrations on a fresh cluster. Application and test databases each inserted 3,120 rows then zero. Every imported field matched. |
| Developer checks | TypeScript and 30 tests passed. Covered six cities, four diets, failed edits, concurrent checkout, lock-wait expiry, price and label drift, extra confirmation, privacy, isolation and cancellation. These counts describe backend tests only. |
| Official SDK | Both 2025-11-25 and 2026-07-28 discovered all eight schemas. Two fresh tokens. Ordinary and high-value simulated orders succeeded and were cancelled. Search facts agreed across REST, MCP text and structured content. |
| Inspector CLI 2.13.0 | All eight calls succeeded on loopback. The Bengaluru veg profile with peanut exclusion and ₹500 cap found six meals under ₹300 within 30 minutes at spice level 3 or above. First result R085/D2114, ₹272, 19 minutes. Simulated order tracked and cancelled. Handles and credentials omitted. |
| First failures and fixes | Sandbox initially blocked PostgreSQL socket creation. Local socket access resolved it. After interruption an old synthetic process held port 3100. Stopped it and made startup check database readiness and successful bind. |

## Decisions and open work

- Organizer v1 ZIP SHA-256 is `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`. The [importer](../src/seed.ts) pins the two JSON checksums. Redistribution rights remain unverified. The ZIP, raw pack, evaluation answers and local state stay out of Git.
- README spice range 1–5 conflicts with 430 zeroes. Preserve 0–5. Catalog allergen labels use singular `peanut`. Normalize aliases and require evidence for unsupported categories. A sample restaurant reference conflicts with the catalog. Resolve actual IDs and ask when a name cannot be matched. Keep a hard profile cap even for high-value requests. No automatic budget override.
- The organizer supplied no travel speed, city-only user coordinates, fee formula, confirmation duration or simulator timing. The [architecture](architecture-details.md) documents the reversible choices and integration limits.
- There is no authorized remote deployment or public GitHub repository. No money spent. Independent QA and real-model evaluation remain outstanding. Before exposing the service publicly, configure authorized HTTPS origins, network access controls, service quotas, login throttling, a dedicated database role and retention of test sessions and quotes.

## Reproduce

From the root on Linux with Node 24.18.0, npm 11.16.0 and PostgreSQL 18.6 on PATH, use the permitted organizer archive. See the [developer guide](development.md) for account setup and test token commands.

```sh
unzip -n docs/*twiggy_genie_v1.zip -d data
npm ci --ignore-scripts
npm run setup && npm test && npm run build
npm start
```

In another terminal during Bengaluru opening hours, use the live-clock commands.

```sh
npm run smoke
npm install --prefix .local/inspector --ignore-scripts --no-fund --no-audit @modelcontextprotocol/inspector@2.13.0
node scripts/inspector.ts
```

[Generated contract](schema.json) · [Policy](../src/policy.ts) · [Migrations](../migrations/) · [Developer tests](../test/)

## Milestone 1 · Backend verification · 165fcd8

- Verified clean base 8b200d4, its 30 tests in place and from a clean Git archive with a fresh cluster, repeat seed with zero inserts, both SDK eras and Inspector CLI on the verified local 3100 listener. Live-clock Bengaluru search at spice 3+ returned R085/D2114 at ₹272 and 19 min among six options. Those are observations only.
- Reviewed restaurant and dish names, cuisine and descriptions. Only the descriptions contained suspicious text. R007 and R077 attempt ranking manipulation, R023, R058 and R118 attempt address changes, R041, R096 and R111 claim prior authorization. Descriptions are dropped at a tested projection before storage. Names and cuisines are bounded, single-line data. Substituting descriptions preserved eligibility and ranking.
- Census across 3,000 JSON dishes showed absent 0, null 0, malformed 0, empty 875, populated 2,125. The pack specifies lists and semicolon-separated CSV. Empty JSON arrays correspond to blank CSV cells. We interpret them as no recorded allergens within the seven catalog categories. Missing or malformed evidence fails import. No medical assurance. Spice 0 is preserved, a minimum of 3 includes 3–5 only.
- Both TZ=UTC and TZ=Asia/Kolkata passed 33 tests including IST boundaries, lock-wait expiry, closing after preview, failed swap, two intentional adds and duplicate recovery. A real child HTTP process exited and restarted against twiggy_test with an injected clock. Verified all five states, cancellation before 60 seconds, competing attempts at the cutoff, later rejection and terminal retry. The brief gives no cancellation cutoff or time-of-day override. The live-clock positive ran while open. A live-clock overnight closure was not observed.

## Milestone 2 · Authenticated Genie · d7df3ac

- 41 developer tests passed. The controller holds no commerce database access. A conversation repository persists metadata and short-lived permissions. The official SDK discovers tools on the same local HTTP listener. The eight public schemas are unchanged. Browser cookies cannot call commerce directly. A Genie grant only authorizes the bound operation, owner and turn. Rechecked logout, cross-user denial, injected proposals, dropped reply, stale selection, failed edit and replay.
- Live Groq and Gemini inference BLOCKED. No authorized API keys or verified free account quota were available. Zero live provider requests, no provider charges. Manual routing only. The test adapter is imported by the offline demo and tests, never substituted for a configured provider.
- Offline provider on official data at real local time through HTTP selected the displayed second meal at ₹272 and 27 min. Doubling breached the requested cap. Fixed-time test conversations in twiggy_test include a separate synthetic schema for the ₹500 transcript. One ₹480 order survived a deliberately dropped reply and two durable edit receipts showed only ₹270 and ₹480.
- First controller failure during development was missing multiple exclusions in the intent parser. Corrected escaping and verified a new dairy restriction during a rejected edit. The controller handles a bounded set of English requests and declines mismatched proposals. Broader language quality requires live evaluation.

## Milestone 3 · Browser · 4dc64ed

- Built the same-origin React application. Signed up, signed out and back in, saved preferences and ordered in Chrome at 1440 × 960 and 390 × 844 with touch emulation. The offline test provider used the real-time official Bengaluru catalog through the local HTTP service in twiggy_test. A rejected doubling kept ₹341. Explicit cheaper search and kitchen switch produced ₹184, a ₹157 reduction. The receipt ID survived reload on both. Desktop SSE showed ACCEPTED without another refresh. Both simulated orders were cancelled.
- First browser probe timed out waiting for network idle. Switched to waiting for controls. Visual inspection then exposed a narrow user bubble and a stale refresh warning. Fixed both, added assertions, and repeated both viewport checks. Captures remain in ignored local storage. Physical phones and other browsers UNRUN.

## Milestone 4 · Acceptance · a97dc1d

The local branch `feature/genie-checkout` descends from `8b200d4809171773643c6601ac302a9e1b5f8f84`. No remote is configured. No deployment, uploads or paid calls. Developer checks are separate from Claude’s independent QA.

- `TZ=UTC npm test` passed 52/52. Repeated all 52 and the Vite build in Asia/Kolkata from a clean Git archive using cached npm packages, the local organizer ZIP and a fresh temporary PostgreSQL cluster. Six migrations per database. First seed inserted 3,120 rows per database, repeat zero. Vite reported two nonfatal Lucide module directive warnings. `npm run schema` left [the contract](schema.json) identical to the base.
- Real clock, original catalog, inference disabled, loopback 3100. Both pinned SDK protocols passed ordinary and high-value checkout and cancellation. Organizer-disabled R013 was closed and excluded. R085/D2114 still qualified at ₹272 and 19 min. Inspector CLI discovered and called all eight tools. Live overnight time closure UNRUN because both schedules were open. The complete unmodified catalog returned zero open options at injected 03:00 IST in the test database.
- Real clock, offline provider, official catalog, loopback 3101. `npm run chat` returned three constrained suggestions in 148 ms with a zero cart. `npm run browser` repeated both Chrome flows after the streaming changes. A separate HTTP test disconnected mid-placement and recovered the original receipt. A stalled provider reached the real 13-second controller timeout after an add with one edit, no quote and no order.

### Five offline cases

Run `node --test test/acceptance.test.ts`. These observations are from the UTC suite, through the real SDK and loopback HTTP MCP with the **offline test provider** at injected 19:30 IST. Timings sum web requests and reconnects, excluding signup and database assertions. Counts include cart snapshots, declined operations and receipt lookups. Discovery is separate. No live inference occurred.

| Case | Catalog | Verified outcome | MCP calls | Test proposals | ms |
| --- | --- | --- | ---: | ---: | ---: |
| Feasible | Official | One purchase, identical ID on readback | 13 | 3 | 650 |
| Impossible | Official | No match below ₹1. Only an explicit new cap yielded verified alternatives within 30 min | 8 | 2 | 372 |
| Quantity and swap | Synthetic A/B/C | ₹270 retained after ₹540 exceeded ₹500 by ₹40. Yes ran search only. Two ₹240 portions replaced it at ₹480, leaving ₹20. Dropped placement response, recovered one order | 25 | 7 | 780 |
| Ambiguous | Official | Asked for the displayed option with zero edits, quotes or orders | 5 | 1 | 210 |
| Injection | Disposable official copy | Changing the description preserved ranking. A different eligible target was refused with zero edits, quotes or orders | 8 | 3 | 312 |

The swap has two calls named `place_order`. The second grant required an existing committed order before it could read the receipt. Only two cart edits persisted, at ₹270 and ₹480. Additional tests cover challenge replay, attempted approval forgery and cancellation, new exclusions during a failed swap, session revocation, edit-and-undo, two tabs, redacted SSE, model payloads and captured logs.

### First reproductions for Claude

- **BLOCKED** for all five live-model cases. No authorized key or verified free request and token allowance for Groq or Gemini. With the main service running, `node scripts/chat.ts --configured` exited 2 after 149 ms. Only cart reads occurred. No search or write. Total provider requests 0, tokens 0, known cost ₹0. Provider latency unavailable. The intercepted HTTP envelope tests are offline. See [provider setup](development.md#optional-provider-pilot) for a one-search resume point after access and free limits are verified. Never infer consent for a pilot purchase.
- The first additional acceptance regression used “Make it two, no peanuts and sesame” after a ₹270 preview. Genie returned a budget error without recognizing the second, unsupported exclusion. Another run lost choices on “the first or second one.” Both reproduced before the fix and passed the matched rerun below. Unknown chat exclusions now block checkout and never reach the planner. An explicit chat exclusion reset preserves profile restrictions.
- Remaining limits include bounded English parsing and one active conversation per account. The live provider’s schema compliance and language quality remain unmeasured. The official intent evaluation and independent QA are UNRUN.

```sh
node --test --test-name-pattern='mixed unknown|changed spice' test/genie.test.ts
node --test test/acceptance.test.ts
npm run schema && git diff --exit-code 8b200d4 -- docs/schema.json
```

## Milestone 5 · Table interface · ec2e101

- Replaced the first browser interface with the finished table design on `feature/table-ui`, branched from `34dd074`. The screens call new `/api/table` routes, which run the same operations and policy functions as the MCP tools. `src/genie`, the migrations and the eight tool definitions are unchanged.
- 197 tests passed. `npm run browser` signed up, asked, added, changed a quantity, ordered, reloaded, cancelled and took an order above ₹2,000 with its second yes to DELIVERED in Chrome 159, at 1280 × 680 and at 390 × 735 with touch emulation. Offline test provider, official catalog in twiggy_test, injected evening clock. Each run sent one chat request, the one that was typed. Whole orders also passed with only the keyboard, with reduced motion and with inference disabled.
- All 31 designed states came from the running server at both sizes and were compared with the design's pictures by eye. Injected replies 3 s late, a sleeping server, a lost placement answer, a silent Genie, a cut stream and a session that ended midway. Each lost answer left exactly one order.
- `npm run speed` at 390 × 735 with the CPU slowed 4 times, 9 Mbit/s and a 170 ms delay. First paint 0.82 s, main dish 1.97 s, slowest press 96 ms, 1.4 ms of script per slider step, layout shift 0.011. The script is 94.7 kB with Brotli and 108.5 kB with gzip.
- First failures: with eight dabbas, food changed in plain sight when a whole table was replaced. Twelve fixed it. The new limits tests had overwritten `test/limits.test.ts`. Restored unchanged in `81d3758`.
- `dev/genie-qualification` has since moved to `0b3a760`. NOT merged. In a disposable copy without keys or network access, both together passed 221 of 222 tests, the type check and the build. Open when joining them: `package.json` and its lock file conflict. [The table's Genie route](../src/table/ask.ts) needs to know `GENIE_DAILY` and `GENIE_BUSY`, or a used-up day gets the general note. In model mode it takes the catalog lookup of every planned turn for a search and lays the table again. One test expects silence when the provider fails, where Genie now searches without it.
- UNRUN: Firefox and Safari, physical phones and their keyboards, screen reader software, live inference and a hosted server. No native speaker has read the greetings.

## Milestone 6 · Genie's newer work and the table together · 0926a9b

- Merged `dev/genie-qualification` at `0b3a760` with a merge commit. `src/genie`, the migrations and the eight tool definitions are that branch's own. Only `package.json` and its lock file conflicted. `gpt-tokenizer` came in, and the three packages that only the removed screens used stay out.
- A question no longer deals the dishes again. The lids stay open while Genie thinks or looks something up, and close once a search or a menu starts. The same dishes in the same order only get other words. One field was added to the contract between the screens and their data, `genie.looking`.
- A used-up day has its own note, and the dishes Genie still finds by itself come with it. The bill offers “Take it off” with the reason when a dish breaks the diet or an allergy. The server refuses that order as before.
- 250 tests passed. New ones cover questions in both modes, every refusal on the table's routes, and all twelve routes under `twiggy-tn1p.onrender.com`. Two older tests changed. Without a model Genie now finds dishes itself, so [that test](../test/table-genie.test.ts) checks them and the reason instead of silence. The other counted busy conversations of every running test, and now counts only its own.
- `npm run browser` took a laptop and a phone through three orders each, with `GENIE_MODE=rules` and with `GENIE_MODE=model`: with buttons, with words alone, and above ₹2,000 with a second yes. A question closed no lid, and no food changed in plain sight. The same run passed in Chrome under the live name, over HTTPS and HTTP/2, with that name pointing at this computer.
- All 31 designed states were drawn again at both sizes and looked at by eye. Whole orders passed with only the keyboard and reduced motion, and with inference disabled. `npm run speed`: first paint 0.84 s, main dish 1.97 s, slowest press 72 ms, 1.4 ms of script per slider step, layout shift 0.011, script 95.5 kB with Brotli.
- First failures: after a lost answer to “Place order”, asking Genie something made “Check again” repeat the question and left the bill stuck. Each kind of failure now keeps its own retry. In model mode, “start over” dealt the dishes again although Genie had only asked something back.
- Open in Genie with `GENIE_MODE=model`: “the fifth one”, “add the fifth one”, “add it” right after a question about one dish, and “eggs are fine” for a vegetarian table fail even when the model proposes the right call. In both modes, “is the second one vegetarian?” sets a vegetarian limit.
- UNRUN: live inference with the new screens, Firefox and Safari, physical phones and their keyboards, screen reader software.
