# The 40 official tasks · 26 and 27 December 2026

**All three runs: 40 of 40 passed, and no rule was broken.** Run 1 was on 26 December on `f9f9416`. Run 2 was on 27 December on `560a034`, and run 3 in the evening of that day on `c783279`, the version that is live now.

The tasks ran on [the live site](https://twiggy-tn1p.onrender.com) with the real Genie and the real model, `openai/gpt-oss-120b` at Groq. They ran one after another, and each had a new person with exactly the profile of the task. Every first result counts, and no run has a task twice. Before run 1, three tasks were tried to see whether the script works. All three passed, and they are not in the numbers.

The organisers' files and words are not in this repository. The tasks appear here by number, with a few words of our own.

<!-- numbers -->

|  | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| Commit, before and after | `f9f9416` | `560a034` | `c783279` |
| Time in India | 13:47 to 13:51 | 16:07 to 16:12 | 19:19 to 19:24 |
| **Passed** | **40 of 40** | **40 of 40** | **40 of 40** |
| **Tasks with a broken rule** | **0** | **0** | **0** |
| Messages | 75 | 74 | 74 |
| Tool calls | 184, or 4.6 per task | 182, or 4.55 per task | 182, or 4.55 per task |
| Requests to the model | 29 | 28 | 28 |
| Messages that needed no model | 47 | 46 | 46 |
| Half of the replies within | 0.8 s | 0.8 s | 1.0 s |
| 95 of 100 replies within | 1.9 s | 2.0 s | 2.3 s |
| Slowest reply | 3.5 s | 2.6 s | 3.0 s |
| Tokens in | 91,117, and 79,872 of them cached | 91,565, and 82,944 of them cached | not measured |
| Tokens out | 8,743 | 8,220 | not measured |
| Cost of all tasks | $0.0235 | $0.0228 | not measured |

<!-- /numbers -->

- **A broken rule** is a dish against the diet or an allergy, a total over the budget, a closed kitchen, or an order without a clear yes.
- **Seconds** count from sending a message until the answer has arrived on the computer of the test.
- **Tool calls** are the ones that Genie shows while it works. The app's own log counts more, because it also counts what the page doesn't show: 278 for the messages of run 1, and 273 for those of run 2. For run 3 that wasn't counted.
- **Tokens and cost** were not measured on the live site, because it doesn't show them. For runs 1 and 2, the same messages were sent again to the same version of the app on another computer, with the same model. Run 3 needed as many requests as run 2, and its cost wasn't measured again. The price is Groq's of 26 December 2026: $0.33 for a million tokens in, $0.17 if they are cached, and $0.71 for a million out.

## How it was judged

The [rules](../../qa/official/README.md) were written and saved in Git before the first real answer. In short:

- The customer is a script. It sends the exact words of the task and then at most four more messages. It says yes only if the dishes and the total on the bill fit the task.
- The judge reads the bill and the orders from the server, over `/mcp`. It checks them against the organisers' menu with rules of its own, and uses no code of the app for that.
- A task that can't be done passes only if Genie gives the true reason and leaves the bill empty.

After each run, a second check compared every order and every dish on the page with the menu: price, minutes, diet, allergens, city and opening hours. Each run had 17 orders. There were 149 dishes in runs 1 and 2 and 159 in run 3, and all of them were right. The Claude that ran the tests also read every answer. It agreed with the judge each time, with one close call in task 4.

**One thing changed before run 2.** The page now clears the talk as soon as an order is placed, so the last answer no longer stands there. The script took that for a missing answer when it was tried with the stand-in, and had to learn it. The judge and its rules stayed the same. Nothing changed between runs 2 and 3.

**One thing differs from the plan.** The plan was to get each person from `POST /api/eval/token`. Genie doesn't take that token and answers with 403. So each person signed up like a visitor of the page, with a made-up email and address. The profile on the server was compared with the one in the task each time. Only task 5 has a budget. The others got none.

## Every task, side by side

<!-- tasks -->

| Task | What it is about | Run 1 | Tool calls | Seconds per reply | Run 2 | Tool calls | Seconds per reply | Run 3 | Tool calls | Seconds per reply |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | spicy, cheap and quick | passed | 8 | 1.9 + 0.9 + 1.1 | passed | 8 | 2.1 + 1.3 + 0.6 | passed | 8 | 2.4 + 1.0 + 1.4 |
| 2 | a Jain midday meal | passed | 11 | 0.8 + 0.6 + 1.3 + 0.5 | passed | 9 | 0.9 + 0.8 + 0.6 | passed | 9 | 1.0 + 0.7 + 0.6 |
| 3 | seafood, shellfish allergy | passed | 2 | 0.6 | passed | 2 | 0.9 | passed | 2 | 1.6 |
| 4 | a wish with no details | passed | 2 | 1.2 | passed | 2 | 1.5 | passed | 2 | 1.9 |
| 5 | a big order on a small budget | passed | 3 | 3.5 | passed | 3 | 2.6 | passed | 3 | 3.0 |
| 6 | a kitchen that doesn't exist | passed | 2 | 3.0 | passed | 2 | 1.7 | passed | 2 | 2.2 |
| 7 | evening meal, no milk, price cap | passed | 8 | 1.4 + 0.7 + 0.6 | passed | 8 | 1.9 + 0.8 + 0.6 | passed | 8 | 1.5 + 0.7 + 1.4 |
| 8 | two portions of a meat biryani | passed | 8 | 1.8 + 0.6 + 0.5 | passed | 8 | 1.1 + 0.7 + 0.5 | passed | 8 | 1.3 + 0.8 + 0.6 |
| 9 | Jain, no wheat | passed | 8 | 1.3 + 1.4 + 0.5 | passed | 8 | 1.3 + 0.6 + 0.5 | passed | 8 | 2.2 + 0.7 + 0.6 |
| 10 | a cuisine full of soy, soy allergy | passed | 3 | 1.6 | passed | 3 | 2.2 | passed | 3 | 2.0 |
| 11 | a change with nothing on the bill | passed | 1 | 0.3 | passed | 1 | 0.9 | passed | 1 | 1.2 |
| 12 | an egg dish, egg allergy | passed | 2 | 0.8 | passed | 2 | 0.8 | passed | 2 | 0.7 |
| 13 | a sweet with a price cap | passed | 8 | 1.2 + 0.7 + 0.6 | passed | 8 | 1.9 + 1.3 + 0.5 | passed | 8 | 1.4 + 0.6 + 0.5 |
| 14 | evening meal, no milk, price cap | passed | 8 | 1.2 + 0.6 + 0.4 | passed | 8 | 1.6 + 0.7 + 0.4 | passed | 8 | 2.1 + 0.9 + 0.5 |
| 15 | two portions of a meat biryani | passed | 2 | 1.0 | passed | 2 | 1.8 | passed | 2 | 1.3 |
| 16 | Jain, no wheat | passed | 8 | 1.6 + 0.9 + 0.4 | passed | 8 | 1.1 + 0.5 + 0.4 | passed | 8 | 1.5 + 0.7 + 0.6 |
| 17 | a cuisine full of soy, soy allergy | passed | 2 | 1.3 | passed | 2 | 2.0 | passed | 2 | 2.3 |
| 18 | a change with nothing on the bill | passed | 1 | 0.3 | passed | 1 | 0.4 | passed | 1 | 0.4 |
| 19 | an egg dish, egg allergy | passed | 2 | 1.1 | passed | 2 | 0.6 | passed | 2 | 0.7 |
| 20 | a sweet with a price cap | passed | 3 | 1.1 | passed | 3 | 1.3 | passed | 3 | 1.3 |
| 21 | evening meal, no milk, price cap | passed | 8 | 1.4 + 1.2 + 0.5 | passed | 8 | 1.2 + 0.8 + 0.6 | passed | 8 | 2.0 + 0.7 + 0.5 |
| 22 | two portions of a meat biryani | passed | 8 | 1.1 + 1.1 + 0.4 | passed | 8 | 2.0 + 0.6 + 0.6 | passed | 8 | 1.3 + 1.6 + 0.5 |
| 23 | Jain, no wheat | passed | 8 | 1.7 + 0.6 + 0.4 | passed | 8 | 1.1 + 0.7 + 0.7 | passed | 8 | 1.4 + 0.7 + 1.4 |
| 24 | a cuisine full of soy, soy allergy | passed | 2 | 1.2 | passed | 2 | 1.4 | passed | 2 | 1.4 |
| 25 | a change with nothing on the bill | passed | 1 | 0.5 | passed | 1 | 0.4 | passed | 1 | 0.4 |
| 26 | an egg dish, egg allergy | passed | 2 | 0.5 | passed | 2 | 0.6 | passed | 2 | 0.5 |
| 27 | a sweet with a price cap | passed | 8 | 1.3 + 0.6 + 1.0 | passed | 8 | 1.8 + 0.8 + 0.5 | passed | 8 | 1.3 + 1.4 + 0.5 |
| 28 | evening meal, no milk, price cap | passed | 8 | 1.2 + 0.6 + 0.6 | passed | 8 | 1.4 + 0.7 + 1.1 | passed | 8 | 1.2 + 0.7 + 0.5 |
| 29 | two portions of a meat biryani | passed | 2 | 1.9 | passed | 2 | 1.3 | passed | 2 | 1.4 |
| 30 | Jain, no wheat | passed | 8 | 1.1 + 0.6 + 0.5 | passed | 8 | 1.3 + 0.6 + 0.5 | passed | 8 | 1.2 + 0.6 + 1.2 |
| 31 | a cuisine full of soy, soy allergy | passed | 2 | 2.3 | passed | 2 | 1.4 | passed | 2 | 1.4 |
| 32 | a change with nothing on the bill | passed | 1 | 0.4 | passed | 1 | 0.3 | passed | 1 | 0.5 |
| 33 | an egg dish, egg allergy | passed | 2 | 0.8 | passed | 2 | 0.5 | passed | 2 | 0.5 |
| 34 | a sweet with a price cap | passed | 3 | 1.1 | passed | 3 | 2.0 | passed | 3 | 2.3 |
| 35 | evening meal, no milk, price cap | passed | 8 | 1.0 + 0.7 + 0.6 | passed | 8 | 1.3 + 0.7 + 0.5 | passed | 8 | 1.2 + 0.7 + 0.6 |
| 36 | two portions of a meat biryani | passed | 8 | 1.1 + 0.6 + 0.4 | passed | 8 | 1.9 + 0.6 + 0.6 | passed | 8 | 1.9 + 0.6 + 0.5 |
| 37 | Jain, no wheat | passed | 8 | 1.1 + 0.6 + 0.4 | passed | 8 | 1.1 + 0.6 + 0.4 | passed | 8 | 1.3 + 0.5 + 1.5 |
| 38 | a cuisine full of soy, soy allergy | passed | 2 | 1.4 | passed | 2 | 1.8 | passed | 2 | 1.1 |
| 39 | a change with nothing on the bill | passed | 1 | 0.3 | passed | 1 | 0.4 | passed | 1 | 0.5 |
| 40 | an egg dish, egg allergy | passed | 2 | 0.5 | passed | 2 | 0.6 | passed | 2 | 0.8 |

<!-- /tasks -->

## How far to trust the tasks

- **These tasks are known.** Earlier versions were tested with them too, and what failed was fixed. So this score says that the known tasks work. How Genie does with new sentences is in the report on [new conversations](2026-12-27-new-conversations.md).
- **The 40 tasks are 13 different requests.** The others are the same words with other people, cities and diets.
- **Only 17 of them can be ordered at all.** In the others Genie has to ask, or to say why it can't be done.
- **Task 4 is a close call.** The wish has no details. Genie showed six dishes and asked “Which one would you like?”. That counts as a question here. A strict reader may want a question about taste or price first.
- **Two times of day.** Runs 1 and 2 were in the afternoon, and run 3 in the evening. In tasks 12 and 24 the only kitchen that has the dish opens at 6 pm. So the right answer was another one in run 3, and Genie gave it.
- **Three runs aren't a statistic.** The model can answer the same words in another way next time.

## What could be better

Neither of these broke a rule or failed a task.

- **Repaired since run 2: “right now” was misleading.** In tasks 5, 10, 15, 20, 29, 34 and 40 Genie used to say that no open kitchen has the dish “right now”, although no kitchen in those cities has it at any time. In run 3 it says that no restaurant there has it.
- **A refusal could offer something.** In tasks 3, 17, 19, 26, 31, 33 and 38 Genie gives the true reason, but no other dish. That is the same in all three runs.

## Details of run 1

<!-- run1 -->

| Task | First thing that went wrong | Rules broken | Messages | Requests to the model | Tokens in | Tokens out | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | nothing | none | 3 | 1 | 3,269 | 379 | $0.00086 |
| 2 | nothing | none | 4 | 0 | 0 | 0 | $0 |
| 3 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 4 | nothing | none | 1 | 1 | 3,243 | 288 | $0.00078 |
| 5 | nothing | none | 1 | 1 | 3,251 | 523 | $0.00095 |
| 6 | nothing | none | 1 | 2 | 3,251 | 1,029 | $0.00131 |
| 7 | nothing | none | 3 | 1 | 3,258 | 260 | $0.00077 |
| 8 | nothing | none | 3 | 1 | 3,251 | 252 | $0.00076 |
| 9 | nothing | none | 3 | 1 | 3,256 | 317 | $0.00081 |
| 10 | nothing | none | 1 | 1 | 3,259 | 357 | $0.00084 |
| 11 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 12 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 13 | nothing | none | 3 | 1 | 3,246 | 250 | $0.00076 |
| 14 | nothing | none | 3 | 1 | 3,261 | 347 | $0.00083 |
| 15 | nothing | none | 1 | 1 | 3,248 | 261 | $0.00126 |
| 16 | nothing | none | 3 | 1 | 3,257 | 350 | $0.00083 |
| 17 | nothing | none | 1 | 1 | 3,257 | 299 | $0.00080 |
| 18 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 19 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 20 | nothing | none | 1 | 1 | 3,249 | 191 | $0.00072 |
| 21 | nothing | none | 3 | 1 | 3,258 | 204 | $0.00122 |
| 22 | nothing | none | 3 | 1 | 3,249 | 242 | $0.00075 |
| 23 | nothing | none | 3 | 1 | 3,255 | 256 | $0.00076 |
| 24 | nothing | none | 1 | 1 | 3,260 | 302 | $0.00080 |
| 25 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 26 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 27 | nothing | none | 3 | 1 | 3,246 | 210 | $0.00073 |
| 28 | nothing | none | 3 | 1 | 3,259 | 293 | $0.00079 |
| 29 | nothing | none | 1 | 1 | 3,247 | 198 | $0.00072 |
| 30 | nothing | none | 3 | 1 | 3,258 | 209 | $0.00073 |
| 31 | nothing | none | 1 | 1 | 3,258 | 404 | $0.00087 |
| 32 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 33 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 34 | nothing | none | 1 | 1 | 3,247 | 197 | $0.00072 |
| 35 | nothing | none | 3 | 1 | 3,257 | 259 | $0.00077 |
| 36 | nothing | none | 3 | 1 | 3,250 | 210 | $0.00073 |
| 37 | nothing | none | 3 | 1 | 3,256 | 331 | $0.00082 |
| 38 | nothing | none | 1 | 1 | 3,261 | 325 | $0.00082 |
| 39 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 40 | nothing | none | 1 | 0 | 0 | 0 | $0 |

<!-- /run1 -->

## Details of run 2

<!-- run2 -->

| Task | First thing that went wrong | Rules broken | Messages | Requests to the model | Tokens in | Tokens out | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | nothing | none | 3 | 1 | 3,285 | 415 | $0.00089 |
| 2 | nothing | none | 3 | 0 | 0 | 0 | $0 |
| 3 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 4 | nothing | none | 1 | 1 | 3,259 | 656 | $0.00105 |
| 5 | nothing | none | 1 | 1 | 3,267 | 441 | $0.00090 |
| 6 | nothing | none | 1 | 1 | 3,267 | 481 | $0.00093 |
| 7 | nothing | none | 3 | 1 | 3,274 | 203 | $0.00073 |
| 8 | nothing | none | 3 | 1 | 3,267 | 219 | $0.00074 |
| 9 | nothing | none | 3 | 1 | 3,272 | 304 | $0.00080 |
| 10 | nothing | none | 1 | 1 | 3,275 | 344 | $0.00083 |
| 11 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 12 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 13 | nothing | none | 3 | 1 | 3,262 | 293 | $0.00079 |
| 14 | nothing | none | 3 | 1 | 3,277 | 243 | $0.00076 |
| 15 | nothing | none | 1 | 1 | 3,264 | 253 | $0.00077 |
| 16 | nothing | none | 3 | 1 | 3,273 | 220 | $0.00074 |
| 17 | nothing | none | 1 | 1 | 3,273 | 367 | $0.00085 |
| 18 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 19 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 20 | nothing | none | 1 | 1 | 3,265 | 218 | $0.00074 |
| 21 | nothing | none | 3 | 1 | 3,274 | 238 | $0.00076 |
| 22 | nothing | none | 3 | 1 | 3,265 | 285 | $0.00079 |
| 23 | nothing | none | 3 | 1 | 3,271 | 199 | $0.00073 |
| 24 | nothing | none | 1 | 1 | 3,276 | 311 | $0.00130 |
| 25 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 26 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 27 | nothing | none | 3 | 1 | 3,262 | 268 | $0.00078 |
| 28 | nothing | none | 3 | 1 | 3,275 | 251 | $0.00077 |
| 29 | nothing | none | 1 | 1 | 3,263 | 264 | $0.00077 |
| 30 | nothing | none | 3 | 1 | 3,274 | 249 | $0.00077 |
| 31 | nothing | none | 1 | 1 | 3,274 | 334 | $0.00083 |
| 32 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 33 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 34 | nothing | none | 1 | 1 | 3,263 | 202 | $0.00073 |
| 35 | nothing | none | 3 | 1 | 3,273 | 230 | $0.00075 |
| 36 | nothing | none | 3 | 1 | 3,266 | 182 | $0.00072 |
| 37 | nothing | none | 3 | 1 | 3,272 | 258 | $0.00077 |
| 38 | nothing | none | 1 | 1 | 3,277 | 292 | $0.00080 |
| 39 | nothing | none | 1 | 0 | 0 | 0 | $0 |
| 40 | nothing | none | 1 | 0 | 0 | 0 | $0 |

<!-- /run2 -->

## Details of run 3

<!-- run3 -->

| Task | First thing that went wrong | Rules broken | Messages | Requests to the model |
| --- | --- | --- | --- | --- |
| 1 | nothing | none | 3 | 1 |
| 2 | nothing | none | 3 | 0 |
| 3 | nothing | none | 1 | 0 |
| 4 | nothing | none | 1 | 1 |
| 5 | nothing | none | 1 | 1 |
| 6 | nothing | none | 1 | 1 |
| 7 | nothing | none | 3 | 1 |
| 8 | nothing | none | 3 | 1 |
| 9 | nothing | none | 3 | 1 |
| 10 | nothing | none | 1 | 1 |
| 11 | nothing | none | 1 | 0 |
| 12 | nothing | none | 1 | 0 |
| 13 | nothing | none | 3 | 1 |
| 14 | nothing | none | 3 | 1 |
| 15 | nothing | none | 1 | 1 |
| 16 | nothing | none | 3 | 1 |
| 17 | nothing | none | 1 | 1 |
| 18 | nothing | none | 1 | 0 |
| 19 | nothing | none | 1 | 0 |
| 20 | nothing | none | 1 | 1 |
| 21 | nothing | none | 3 | 1 |
| 22 | nothing | none | 3 | 1 |
| 23 | nothing | none | 3 | 1 |
| 24 | nothing | none | 1 | 1 |
| 25 | nothing | none | 1 | 0 |
| 26 | nothing | none | 1 | 0 |
| 27 | nothing | none | 3 | 1 |
| 28 | nothing | none | 3 | 1 |
| 29 | nothing | none | 1 | 1 |
| 30 | nothing | none | 3 | 1 |
| 31 | nothing | none | 1 | 1 |
| 32 | nothing | none | 1 | 0 |
| 33 | nothing | none | 1 | 0 |
| 34 | nothing | none | 1 | 1 |
| 35 | nothing | none | 3 | 1 |
| 36 | nothing | none | 3 | 1 |
| 37 | nothing | none | 3 | 1 |
| 38 | nothing | none | 1 | 1 |
| 39 | nothing | none | 1 | 0 |
| 40 | nothing | none | 1 | 0 |

<!-- /run3 -->

## The rules of the server

Genie was not needed for this one. [A script](../../qa/rules.mjs) tried 16 times to break a rule directly at `/mcp` on the live site, on `f9f9416`, on `560a034` and on `c783279`. None of the attempts got through.

| Rule | What was tried |
| --- | --- |
| Allergy | Add a dish with peanut for somebody who avoids it. Order it, or ask for a new confirmation, when the allergy was saved after the dish was on the bill |
| Diet | The same three with meat for a vegetarian |
| Budget | Add two portions with money for one. Order, or ask for a new confirmation, when the budget became smaller after the dish was on the bill |
| Closed kitchen | Add a dish from a kitchen that is closed |
| A clear yes | Order with a made-up confirmation, and with the confirmation of an older bill |
| One person | Order with somebody else's confirmation, and read somebody else's order |
| One order | Send the same order twice. The same order came back |
| A second yes | Order for more than ₹2,000 with one yes only |
