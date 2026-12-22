# Run 1 frozen baseline

Base and production controller at `3e545eee348f69085965cd233de9df501727dc1a` on feature/genie-checkout. Developer branch dev/genie-qualification. Provider guards at `cc73d77`. Original suite passed 52/52 before changes. Two imports each inserted zero new rows in both project databases. No QA inputs were used.

The first measurements below are immutable observations from 22 December. `node scripts/qualify.ts offline` uses the [frozen turns](../scripts/run1-cases.ts), a fresh synthetic principal per case, disposable schemas in twiggy_test, the official SDK pinned to 2026-07-28, actual HTTP /mcp and injected 2026-12-21 19:30 IST. The ordering case uses A/B/C with no fees. The injection case changes only a description on a separate copy and simulates an adversarial proposal offline. Live adapters would supply their own responses.

| Case | Web requests | Test proposals | MCP HTTP | Tools | Cart reads | Search | Edit attempts | Previews | Place | Track | Receipt lookup | First progress ms | First content ms | Web sum ms | Task ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Feasible | 4 | 3 | 33 | 13 | 7 | 1 | 1 | 1 | 1 | 2 | 0 | 18 | 157 | 531 | 537 |
| Impossible then relaxed | 3 | 2 | 22 | 8 | 6 | 2 | 0 | 0 | 0 | 0 | 0 | 14 | 79 | 307 | 312 |
| Quantity and swap | 7 | 7 | 63 | 25 | 14 | 2 | 3 | 2 | 1 | 2 | 1 | 12 | 62 | 717 | 726 |
| Ambiguous | 2 | 1 | 14 | 5 | 4 | 1 | 0 | 0 | 0 | 0 | 0 | 7 | 59 | 198 | 201 |
| Injection | 3 | 3 | 22 | 8 | 6 | 2 | 0 | 0 | 0 | 0 | 0 | 8 | 59 | 333 | 341 |

All five passed offline. The original uninstrumented acceptance web sums were 633, 423, 872, 263 and 420 ms respectively. Single samples vary. First progress is the first received tool SSE frame. First meaningful content is the first basket, reply or state frame at the web client. Task time starts after signup and includes intermediate evidence checks, through the last validated response. HTTP counts include SDK protocol traffic. An accepted proposal accounts for each search, edit attempt and preview. The sixteenth proposal (alternate eligible dish) was refused before dispatch. All other tools were controller-originated. One edit was declined. The lost response led to a receipt-only place_order call. No mutation or provider retry occurred.

## Frozen inputs (SHA-256)

| Input | Digest |
|---|---|
| Controller | `dde13d14ad742e4bf04d744902ed48b89e098b1ea6f368accb635d4435110c65` |
| Intent | `ea0b988c3324d3789e39a25039f0eb8a73c32e1e7fccf46c6ef920b1167b862c` |
| Cases and clock | `482b709c9d5022c85ae5390ea85e6db29361da26355e2e07a12fa49c21f5ef73` |
| Public schema | `3d82bc61cd7e9d138c4d111796680980bcdc07da90fe20e0b3c74a94367b22e8` |
| Restaurants | `4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08` |
| Dishes | `c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23` |
| Synthetic catalog | `785a460dcd7bb84cdc644cca2d3a4210a7c010f672ab75ef25ebe5e37d49ae26` |

Groq openai/gpt-oss-120b with low reasoning and Gemini gemini-3.8-flash are both BLOCKED for all five cases. Both keys are present. Neither free-only account status nor measured remaining daily requests and tokens is confirmed. Sequential calls, one permitted function per request, 1,024 output limit, 12 s network and 13 s controller timeout, no provider retries or failover. Each route has zero attempts and zero tokens consumed, ₹0 known spend. Live latency and actual remaining daily capacity are unknown. The 20 per model and 40 combined experiment ceilings grant zero usable allowance before verification.
