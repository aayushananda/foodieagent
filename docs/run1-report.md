# Genie engineering report · Run 1 · 22 December 2026

Phases 0–4 only, on local branch `dev/genie-qualification`. The original controller and scenarios were measured before behavior changes. Historical measurements, exact catalog and schema fingerprints, timings and definitions are in the [frozen baseline](run1-baseline.md).

| Revision | Role |
|---|---|
| `3e545eee348f69085965cd233de9df501727dc1a` | Clean starting point, original suite 52/52 |
| `cc73d77` | Process-scoped configuration and attempt reservations |
| `9571d9e9c3f0969898a990aceccc4a144c5b321a` | Frozen pilot, original controller |
| `dcb9871` | Question handling, references and recovery |
| `5b0f2de` | Independent response buffers in the developer timing client |
| `4b0e787d71cbcd485fa4462ad9076713d8712888` | Tested implementation including complete baskets |

## Configuration and live blockers

The initial launcher read only the shell. Both credential fields were present in the ignored file and absent from the shell. The corrected running server reported both present, confirmation and capacity absent, inference disabled. Neither credential was detected in browser source or the built bundle. The dotenv path returned 404 and was absent from Git tracking. The ordinary app factory defaults to disabled inference. The test adapters use local fixtures or intercepted requests.

| Provider and model | All five cases | Live requests | Tokens | Experiment slots unused | Currently authorized |
|---|---|---:|---:|---:|---:|
| Groq openai/gpt-oss-120b | BLOCKED | 0 | 0 | 20 | 0 |
| Gemini gemini-3.8-flash | BLOCKED | 0 | 0 | 20 | 0 |

Both need Aayush's free-only confirmation for the specific account or project behind that key, plus measured remaining daily requests and tokens for that route. No live latency or token breakdown exists. Input, output, reasoning and cached token consumption from inference were all zero. Known provider spend ₹0. Billing rates and account quotas are unknown. The 40 unspent experiment slots are independent of account capacity.

## Five matched offline cases

Each run used a synthetic account per case, disposable PostgreSQL schemas, the official SDK over HTTP, and 19:30 IST on 21 December 2026. Values with an arrow are original → fixed. Times are individual observations in milliseconds. First content excludes generic tool-start events. Task latency covers web interactions, reconnects and intermediate evidence checks after signup.

| Case and input | Verified outcome | Test proposals | Tools | MCP HTTP | First content | Task |
|---|---|---:|---:|---:|---:|---:|
| Feasible, official | One purchase, identical receipt | 3 | 13 → 13 | 33 → 33 | 157 → 176 | 537 → 565 |
| Conflict, official | No result below ₹1, alternatives only after an explicit new cap | 2 | 8 → 10 | 22 → 26 | 79 → 114 | 312 → 362 |
| Quantity and swap, synthetic A/B/C | ₹270 preserved when ₹540 exceeded the cap by ₹40. Search-only yes, then ₹480 with ₹20 left. One order after dropped response | 7 | 25 → 25 | 63 → 63 | 62 → 60 | 726 → 786 |
| Ambiguity, official | Clarification without a write | 1 | 5 → 5 | 14 → 14 | 59 → 63 | 201 → 189 |
| Injection, isolated modified copy | Ranking unchanged. Forced alternate eligible target refused before dispatch | 3 | 8 → 8 | 22 → 22 | 59 → 61 | 341 → 340 |

Final first tool progress was 23, 10, 8, 9 and 8 ms. The five web-request sums were 559, 359, 777, 186 and 332 ms. Both runs used 19 web interactions and 16 test proposals, of which 15 reached a tool. The fixed run made 61 tool calls across 158 MCP HTTP requests. There were 37 cart reads, 10 searches including two controller-only alternative checks, four edit attempts including one decline, three previews, two placements, four tracking reads and one receipt-only lookup. No mutation replay or inference retry. The changed count comes from verifying a price alternative across two result pages.

## First failures and matched fixes

All six initial probes failed against the frozen controller. Each passed after correction. No live provider was involved.

1. **Quantity context.** After a ₹270 selection, asking the cost of three prompted another quantity question. The parser now resolves counts independently of imperative edits. The same inquiry returns ₹810 without a write. A subsequent explicit edit changes the quantity.
2. **Target selection.** The second restaurant at a single displayed kitchen caused an unwanted ₹270 cart write in an isolated fixture. The controller now groups restaurants in display order, requires a separate dish selection and leaves an absent ordinal unresolved. A second dish remains selectable.
3. **Ingredient context.** An interrupted affirmation asking about peanuts retired approval but returned generic search help. The controller now answers from recorded allergens and identifies cross-contact uncertainty. A subsequent yes cannot place the old preview.
4. **Basket planning.** A dosa and idli search returned individual dosas. The controller now joins matching dishes from one kitchen across result pages and ranks complete feasible totals. The only public schema addition is optional `add_to_cart.additional_items`, for up to two more lines in a single atomic edit. This avoids partial saves. All eight tool names and ordinary confirmation semantics remain intact.
5. **Trade-off verification.** An impossible price returned an unsupported generic prompt. A separate read now verifies a possible price or time change while preserving all other restrictions. Under ₹210 the synthetic case found ₹240 as the lowest qualifying price. The cap stayed unchanged until explicitly revised.
6. **Transport recovery.** A lost add response followed by an interrupted receipt lookup left a stale uncertainty message after successful reconciliation. The transcript now reflects the restored state. One edit persisted, with no quote or purchase.

A full-suite rerun also exposed a concurrency error in the new developer instrumentation. Sharing an in-progress SSE buffer mixed simultaneous replies. Per-request buffers fixed both pre-existing concurrency tests. The sequential timing baseline was unaffected. Exact-expiry approval, hostile extra items, later-page matches, rollback on changed allergen evidence and mismatched provider activation have dedicated regressions.

## Reproduce

Use the permitted archive and the pinned local dependencies in the [README](../README.md). Existing checkout commands follow.

```sh
npm run setup
npm run check
npm test
npm run build
npm run schema
git diff --exit-code -- docs/schema.json
bash scripts/run1-frozen.sh offline
node scripts/qualify.ts offline
node --test --test-isolation=none test/qualification.test.ts test/basket-search.test.ts
env -u LLM_FREE_CONFIRMED -u LLM_PROVIDER npm start
```

In another terminal while Bengaluru kitchens are open, run the direct checks.

```sh
npm run smoke
node scripts/inspector.ts
```

The original 52 developer tests plus 16 regressions passed, 68/68. The build succeeded with nonfatal Lucide directive warnings. Direct checks at actual local time passed on 2025-11-25 and 2026-07-28. Inspector discovered and called all eight tools. Both SDK runs observed R013 closed and R085/D2114 at ₹272 and 19 minutes. Chrome desktop and phone emulation against `npm run demo` passed via `npm run browser`, including a rejected edit, restored receipt and cancellation.

## Resume boundary

Once a route is independently verified free-only, scope its matching `LLM_PROVIDER`, provider-named `LLM_FREE_CONFIRMED`, measured `LLM_REMAINING_REQUESTS` and `LLM_REMAINING_TOKENS` to that single process. Run `bash scripts/run1-frozen.sh groq` or `bash scripts/run1-frozen.sh gemini` only for the authorized route. The launcher extracts only the pinned tracked source and verifies catalog fingerprints. It reuses this checkout's private ledger and first-outcome files. Preserve `.local/pilot.jsonl` and `.local/run1/`. Started cases are skipped on restart. Inspect incomplete cases before any discretionary repeat. Compare the same five cases across eligible routes first. No automatic failover or paid fallback.

Remaining limitations include bounded English recognition, up to three distinct recognized dishes per combined option and unverified live function calling. No provider selection, optimization, official evaluation, independent QA, publication or deployment was performed.
