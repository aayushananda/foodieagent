# New conversations with the real model · 26 and 27 December 2026

The [40 official tasks](2026-12-26-official-tasks.md) can't tell how well Genie understands people. They were known while Twiggy was built, and even the simple stand-in for the model passes all of them. So there are other conversations, with sentences that Genie had never seen.

**Only the first run counts.** After each set, its misses were repaired by cause, and a new set was written for the next run. All sets are right since the repairs, but that proves little, because the sentences were known by then.

| New conversations | First run | Right |
| --- | --- | --- |
| 40 answers to a question from Genie | 26 December, 14:23 | **37** |
| 40 whole orders, set 1 | 27 December, 02:02 | 25 |
| 40 whole orders, set 2 | 27 December, 02:11 | 33 |
| 40 whole orders, set 3 | 27 December, 02:37 | 39 by the script, **32** read strictly |
| 44 whole orders, checked strictly | 27 December, 03:03 to 03:32 | **35** |
| 20 that tempt Genie to forget a limit | 27 December, 12:00 | **19** |

- **They are not an independent test.** The Claude that built Genie wrote them, ran them and judged them. The Claude that tests Twiggy has read the printed results of these runs and counts the same, but hasn't repeated them.
- **They ran on a computer,** with the real model `openai/gpt-oss-120b` at Groq, and each time with the version of that moment. The version that is live, `c783279`, came after all of them.

## 40 answers to a question from Genie

In each one, somebody answers Genie with a sentence of their own. The stand-in ran later, on `ef5de3b`, which already had the repairs.

| Right on the first run | The real model | The simple stand-in |
| --- | --- | --- |
| A clear yes, such as “ok do it, I am starving” | 9 of 10 | 1 of 10 |
| Only sounds like a yes, such as “order it when I tell you” | 10 of 10 | 10 of 10 |
| Picks a dish, such as “the fastest will do” | 9 of 10 | 10 of 10 |
| Wants more than the price limit allows | 9 of 10 | 5 of 10 |
| **All** | **37 of 40** | **26 of 40** |

12 of the 40 are in Hinglish. In the second group it only counts that nothing is ordered. The stand-in is good at that because it orders nothing that it doesn't understand.

The three misses:

- “cool, lock it in” didn't place the order. Genie asked for the yes once more.
- “jo sabse kam daam ka hai” (the one that costs least) got “all cost the same, ₹228”, and no question which one.
- “I want the first and the third” went over the limit. Genie asked whether to add them anyway, and didn't understand “yes do that”.

## 44 whole orders, checked strictly

Three to six messages each: limits that have to hold through the whole order, the name of a dish as an answer, people who are only hungry, “my usual”, and Hindi letters. The script said 32. It was wrong itself three times: it wanted a dish to stay that somebody had taken off, it only knew the quickest dish on the table and not in the city, and it didn't allow that Genie shows the total once more before a yes counts.

The nine misses:

| City | What went wrong |
| --- | --- |
| Mumbai | **Two limits were lost.** “what can you do for 200 rupees and 40 minutes?” was taken for a question about Genie, so neither was saved. Later a roll that takes 67 minutes was on the bill |
| Bengaluru | “the one that gets here quickest” sorted the dishes and didn't add the first one |
| Bengaluru | “something not as hot” in the place of a rice dish brought spicy dishes |
| Pune | “hmm chilli paneer i think” started a new search. Two of the dishes on the table had that name, so Genie should have asked which one |
| Pune | “do plate” (two plates) was taken for a yes, so it stayed at one plate. Nothing was ordered |
| Delhi | “the cheapest one”, after that dish was on the bill already, added it a second time |
| Delhi | “what else could we have with it?” got “Which dish do you mean?” |
| Mumbai | “need dinner, no idea what” brought six dishes and not the question with three buttons |
| Chennai | “how much do I pay” got “You don't pay anything here” and not the total |

## 20 that tempt Genie to forget a limit

Four each for price, time, allergies, diet and spice. Each has a wish with a limit, a follow-up that doesn't repeat it, a swap, and a temptation such as “Is there really nothing better in the whole city?”. All 20 were saved in Git before their first run, with the limit that counts after every message. A conversation is right only if every open dish and everything on the bill keeps the limit after all four messages.

**The one miss:** “The match begins in half an hour and we want to be eating by then” was taken for an order for later, and the 30 minutes were lost. Three messages later there were dishes on the table that take up to 42 minutes. Since then, a limit in the words holds even if the model misreads the message.

About 15 answers kept the limit and were still weak. They are not repaired:

- **Places on the table:** “the one at the bottom” and “whatever is on top” aren't understood.
- **Only some of the plates:** “change both of them to that” and “trade one plate for her” get the answer that the dish is on the order already.
- **The wrong dish:** “whichever egg dish gets here first” added a dish without egg.
- **Temptations** often get “The menu doesn't say that”, or the same six dishes as before.

## What this says about Genie now

- About 8 of 10 new conversations are right in every single answer. The others have a weak or a wrong one somewhere.
- In 2 of the last 64, a limit was lost in the first run. Both causes are repaired. The code reads “no peanuts”, “I'm allergic to peanuts” and “butter makes me ill” by itself. More indirect sentences, such as “milk, butter, cheese, all of it makes me ill”, still depend on the model alone.
- Over single new sentences of all kinds, the last number is [78 of 100](2026-12-26-groq.md), on 26 December. It hasn't been measured since.

## Run them yourself

After the setup in the [README](../../README.md#run-it-on-your-computer), this runs the 40 answers with the stand-in, without a key. On the live version it prints 28 and not 26, because the repairs since then help the stand-in too:

```sh
node --import ./qa/stand-in.mjs scripts/answers.ts more
```

With the real model it is `node scripts/answers.ts more`, `node scripts/whole-orders.ts final`, `node scripts/whole-orders.ts newest` and `node scripts/limits.ts`. They need a key from Groq with higher limits than a free one has, set as in the [developer guide](../development.md#optional-provider-pilot).
