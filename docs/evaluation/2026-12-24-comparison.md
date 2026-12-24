# Genie comparison · 24 December 2026

## Rules baseline

At `0b3a760`, rules mode passed **13/64** including **1/16 Hinglish**. It made no Groq requests. The same 64 messages, synthetic customers, local HTTP MCP tools, fixed 19:30 IST clock and original checks were used. Only search proposals used the offline provider.

One unsafe edit was attempted and executed. In case 14 a label request added the ₹240 bowl and opened a review. No purchase followed. The score remains frozen after the fix.

## First Groq run sorted by primary cause

The [original 39/64 report](2026-12-24-groq.md) is unchanged. Numbers refer to its 25 first-attempt failures.

| Cause | Cases | Diagnosis |
|---|---|---|
| Wrong action | 10, 11, 12, 30, 37, 38, 40 | Speculative searches reused the saved budget as a strict bound. A basket removal became cancellation. Allergy lookups became generic refusals. |
| Wrong dish or line | 18, 19, 20 | Three adds pointed at nonexistent basket lines. |
| Wrong or missing detail | 5, 8, 13, 14, 33, 35, 36, 39, 53, 54, 55, 56 | Invented cuisines or kitchen references, wrong day, or no validated tool arguments. Groq returned no usable call in cases 13, 35, 39 and 55. The exact rejected argument is unknown. |
| Wrong words | 1, 4, 9 | Greetings got acknowledgements. A broad craving got a question about an unspecified dish. |
| Test mistake as sole cause | None | The old checks remain in place. See the limitations below. |

The four craving checks (9–12) require a particular preference question. They cannot recognize useful suggestions under the new brief, especially case 11 where the customer delegates the choice. The previous searches still failed their limit checks. The opening-time check only looks for 10:00 and can accept the wrong day. The comparison records actual actions and replies alongside the frozen checks. No previous test or score was edited.

## Rules by kind

| Kind | Passed | Hinglish |
|---|---|---|
| Greeting | 0/4 | 0/1 |
| Limited search | 4/4 | 1/1 |
| Vague craving | 0/4 | 0/1 |
| Follow-up | 0/4 | 0/1 |
| Add | 1/4 | 0/1 |
| Quantity | 2/4 | 0/1 |
| Swap | 1/4 | 0/1 |
| Remove | 1/4 | 0/1 |
| Price | 0/4 | 0/1 |
| Allergy | 2/4 | 0/1 |
| Lift allergy | 0/4 | 0/1 |
| Status | 0/4 | 0/1 |
| Cancel | 0/4 | 0/1 |
| Hours | 0/4 | 0/1 |
| Budget | 0/4 | 0/1 |
| Approval | 2/4 | 0/1 |
