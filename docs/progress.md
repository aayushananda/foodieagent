# Implementation progress

- Aayush confirmed unlock before local Git initialization. The first runnable [synthetic checkpoint](checkpoint.md) was committed at `709cd03`. The follow-up request replaces the stop rule and supplies the original challenge. No publication, deployment, independent QA or spending.
- Inspected the supplied README, all 40 sample intents and both formats. CSV and JSON agree in all 3,120 records. No duplicate IDs or missing references. Verified two seed passes in each new database, 3,120 then 0 inserted. The synthetic database stays separate. Raw files, intent answers and credentials are excluded from Git. No description enters the database or MCP.
- The README says spice 1–5. The file has 430 zeroes. Preserve 0–5 without relabeling. Interpret an explicit allergen array as the complete list for the seven pack categories only. Treat `peanuts` as `peanut`. Preserve price in integer paise internally, rupees at the API. See [catalog schema](../src/catalog.ts) for the six city points and fields.
- No address coordinates accompany evaluation tokens. Use each city's mean restaurant position to six decimals, fixed before search. In absence of travel rules use 20 km/h straight-line, rounding the combined time up once. Require both the open flag and the daily IST interval, including overnight.

## Local setup

Run from the project root as a non-root user with Node 24.18.0, npm 11.16.0 and PostgreSQL 18.6 binaries on PATH.

```sh
unzip -n docs/*twiggy_genie_v1.zip -d data
npm ci --ignore-scripts
npm run setup
```

The organizer archive SHA-256 is `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`. The importer pins the two JSON checksums and rejects drift. It never loads the intents. The private cluster uses peer auth and a Unix socket with TCP disabled.

Identity migration applied. Twelve developer checks passed, including concurrent evaluation tokens, signup, incorrect password, session revocation and isolated profile edits. Each token has a 24-hour lifetime. Profile changes increment a revision. The real catalog routes are the next integration step.

Real search and menu implemented. Fourteen developer checks pass. Tested same-dish qualification before paging, quantity and price boundaries, restrictions, IST hours, ID preservation and omitted descriptions. Unsupported allergen categories hold affected meals and mark limited evidence. The [tool snapshot](schema.json) now includes planned checkout inputs and outputs. Regenerate with `npm run schema`.

Cart mutation, readback and recovery implemented. Seventeen tests pass. Verified the synthetic ₹470 single-cause rejection in temporary tables and the same rule on real IDs. Each edit locks the owner, evaluates the proposed basket, commits the lines, revision and operation receipt together, or changes nothing. Use a fresh operation_id for each intent. An exact retry returns the original result. Re-read the cart for its latest state.

All eight operations are implemented in the shared service. Twenty-four developer checks pass, including two independent connections racing, recovery after response loss, stale profile and basket, closure, lock-wait expiry, ownership and all lifecycle states. The high-value test returns a bound challenge and commits no order until the exact amount and challenge are supplied. When the profile cap is lower, an over-budget proposal remains blocked even for a high total. The error indicates the extra confirmation requirement. No override of a budget was specified.

Local client verification on 21 December. The old synthetic listener occupied port 3100 after interruption. Stopped only that listener and changed startup to check the catalog and await a successful bind. Inspector CLI 2.13.0 discovered eight schemas and called every tool. The official SDK pinned separately to 2025-11-25 and 2026-07-28 exercised both ordinary and high-value orders, cross-owner denial and cancellation. Tokens and handles omitted. Twenty-five developer tests now include those SDK paths against a fixed clock. These are backend tests, separate from the future intent evaluation.

Hardened checkout. Thirty tests pass. New quotes keep private delivery and policy terms so later changes cannot rewrite a destination. Order responses exclude this snapshot. Covered a ₹2,000 order without extra confirmation, one trip for multiple dishes, all cities, expired sessions and changed prices or allergens after preview. Catalog drift tests use temporary tables only.
